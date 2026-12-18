import * as React from "react";

import { playbackSrc } from "~/utils/media";

import { useEngineContext } from "~/engine";

/* Keeping a question's audio/video playing across prompt phases (feature 30).
 *
 * The prompt is a different component per game state (reading, answering,
 * the answer shown), so a question's player would unmount — and its clip
 * stop — as soon as someone buzzes in. The pool owns the <audio>/<video>
 * elements of the open question instead: a player that unmounts hands its
 * element back and the next phase's player picks up the same element, still
 * playing, at the same position. An element nobody picked up again in the
 * same commit is paused (the clip was replaced, e.g. by the answer's media,
 * or the question closed). */

interface PoolEntry {
  el: HTMLMediaElement;
  /** The clip's scope (the open question) when it was created. */
  scope: string;
}

export interface PooledElement {
  el: HTMLMediaElement;
  /** True the first time the element is handed out: only then may it start
   * playing by itself (no restart when the next phase picks it up). */
  fresh: boolean;
  /** Hand the element back when its player unmounts. */
  release: () => void;
}

export class MediaElementPool {
  private entries = new Map<string, PoolEntry>();

  acquire(
    scope: string,
    key: string,
    kind: "audio" | "video",
    src: string,
  ): PooledElement {
    const id = `${scope}|${kind}|${key}`;
    const existing = this.entries.get(id);
    if (existing && existing.el.getAttribute("src") === playbackSrc(src)) {
      return {
        el: existing.el,
        fresh: false,
        release: () => detach(existing.el),
      };
    }
    if (existing) stop(existing.el);
    const el = createMediaElement(kind, src);
    this.entries.set(id, { el, scope });
    return { el, fresh: true, release: () => detach(el) };
  }

  /** retain drops (and stops) the clips of other questions. */
  retain(scope: string) {
    for (const [id, entry] of this.entries) {
      if (entry.scope !== scope) {
        stop(entry.el);
        this.entries.delete(id);
      }
    }
  }

  clear() {
    for (const entry of this.entries.values()) stop(entry.el);
    this.entries.clear();
  }
}

function createMediaElement(kind: "audio" | "video", src: string) {
  const el = document.createElement(kind);
  // Through this site's media cache when there is one.
  el.setAttribute("src", playbackSrc(src));
  return el;
}

function safePause(el: HTMLMediaElement) {
  try {
    el.pause();
  } catch {
    // Some environments (and detached elements) don't implement pause.
  }
}

function stop(el: HTMLMediaElement) {
  safePause(el);
  el.remove();
}

/** detach takes a pooled element out of its player. If no other player put
 * it back on the page by the end of the commit, it is paused. */
function detach(el: HTMLMediaElement) {
  el.remove();
  queueMicrotask(() => {
    if (!el.isConnected) safePause(el);
  });
}

const MediaPoolContext = React.createContext<{
  pool: MediaElementPool;
  scope: string;
} | null>(null);

/** MediaPoolProvider keeps the open question's audio/video elements alive
 * while the prompt is open. Put it around everything that renders the
 * question's media for one screen. */
export function MediaPoolProvider({ children }: { children: React.ReactNode }) {
  const { activeClue, round } = useEngineContext();
  const scope = activeClue ? `${round}:${activeClue.join(",")}` : "";
  const [pool] = React.useState(() => new MediaElementPool());

  // Runs after the players of the new question took their elements.
  React.useLayoutEffect(() => {
    pool.retain(scope);
  }, [pool, scope]);
  React.useEffect(() => () => pool.clear(), [pool]);

  const value = React.useMemo(() => ({ pool, scope }), [pool, scope]);
  return (
    <MediaPoolContext.Provider value={value}>
      {children}
    </MediaPoolContext.Provider>
  );
}

/** useMediaElement puts an <audio>/<video> element for `src` into `slot`:
 * the pool's element (kept across phases) inside a MediaPoolProvider, else
 * a new one that stops when the player unmounts. `onAttach` runs whenever
 * the element is put in place, with `fresh` true for a new element. */
export function useMediaElement({
  kind,
  src,
  poolKey,
  slot,
  onAttach,
}: {
  kind: "audio" | "video";
  src: string;
  poolKey: string;
  slot: React.RefObject<HTMLElement | null>;
  onAttach: (el: HTMLMediaElement, fresh: boolean) => void;
}) {
  const context = React.useContext(MediaPoolContext);
  const [el, setEl] = React.useState<HTMLMediaElement | null>(null);
  const onAttachRef = React.useRef(onAttach);
  onAttachRef.current = onAttach;
  const pool = context?.pool;
  const scope = context?.scope;

  React.useLayoutEffect(() => {
    const parent = slot.current;
    if (!parent) return;
    let element: PooledElement;
    if (pool && scope !== undefined) {
      element = pool.acquire(scope, poolKey, kind, src);
    } else {
      const own = createMediaElement(kind, src);
      element = {
        el: own,
        fresh: true,
        release: () => {
          safePause(own);
          own.remove();
        },
      };
    }
    parent.appendChild(element.el);
    setEl(element.el);
    onAttachRef.current(element.el, element.fresh);
    return () => element.release();
  }, [pool, scope, poolKey, kind, src, slot]);

  return el;
}
