import clsx from "clsx";
import * as React from "react";

import { Pause, Play, SadFile } from "~/components/icons";
import { useTranslation } from "~/i18n";
import type { MediaBlock } from "~/utils/media";
import { parseYouTubeUrl, playbackSrc, youTubeEmbedUrl } from "~/utils/media";
import { useSoundSettings } from "~/utils/user-settings";

import { useMediaElement } from "./media-pool";

/** MediaSize is how much of the screen a picture or video gets:
 * - "screen": the player's prompt. 40dvh keeps the clue text and the
 *   buzzer/answer controls below on screen on desktops; phones (with the
 *   big BUZZ bar) get 32dvh, so multiple choice options still fit.
 * - "choices": the player's prompt of a multiple choice question: on
 *   phones the options need the room, so pictures are smaller there.
 * - "host": the host's question, which shares the screen with the answer
 *   and the judge buttons.
 * - "answer": the pictures in the host's answer box.
 * - "tv" / "tvLarge": the TV (presenter) screen, which has no controls;
 *   "tvLarge" when the question has little text.
 * - "fill": the picture or video takes all the room the prompt has left (the
 *   TV): no text is drawn over it and small files scale up to the screen.
 * - "fillScreen": "fill" on desktops; phones (with the big BUZZ bar) keep
 *   "screen"'s fixed height, which leaves room for the buzzer. */
export type MediaSize =
  | "fill"
  | "fillScreen"
  | "screen"
  | "choices"
  | "host"
  | "answer"
  | "tv"
  | "tvLarge";

/** MEDIA_HEIGHT gives pictures and videos a definite height, not just a
 * maximum: small files (SIGame packs often have 300 px pictures and 240p
 * videos) scale up to fill it and big ones shrink to fit. `max-w-full` with
 * `object-contain` keeps the aspect ratio on narrow screens. */
const MEDIA_HEIGHT: Record<MediaSize, string> = {
  fill: "h-full",
  fillScreen: "h-full buzzbar:h-[32dvh]",
  screen: "h-[40dvh] buzzbar:h-[32dvh]",
  choices: "h-[40dvh] buzzbar:h-[20dvh]",
  host: "h-[30dvh]",
  answer: "h-[22dvh]",
  tv: "h-[50dvh]",
  tvLarge: "h-[60dvh]",
};

/** YOUTUBE_WIDTH sizes YouTube embeds (which size by width) to the same
 * height as other videos. */
const YOUTUBE_WIDTH: Record<MediaSize, string> = {
  fill: "h-full max-w-full",
  fillScreen:
    "h-full max-w-full buzzbar:h-auto buzzbar:w-[min(100%,calc(32dvh*16/9))]",
  screen:
    "w-[min(100%,calc(40dvh*16/9))] buzzbar:w-[min(100%,calc(32dvh*16/9))]",
  choices:
    "w-[min(100%,calc(40dvh*16/9))] buzzbar:w-[min(100%,calc(20dvh*16/9))]",
  host: "w-[min(100%,calc(30dvh*16/9))]",
  answer: "w-[min(100%,calc(22dvh*16/9))]",
  tv: "w-[min(100%,calc(50dvh*16/9))]",
  tvLarge: "w-[min(100%,calc(60dvh*16/9))]",
};

function isTvSize(size: MediaSize) {
  return size === "tv" || size === "tvLarge" || size === "fill";
}

/** mediaClass sizes a picture or video element (object-contain keeps its
 * aspect ratio; small files scale up). */
function mediaClass(size: MediaSize) {
  if (size === "fill") return "h-full w-full object-contain";
  if (size === "fillScreen") {
    return "h-full w-full object-contain buzzbar:h-[32dvh] buzzbar:w-auto buzzbar:max-w-full";
  }
  return `${MEDIA_HEIGHT[size]} w-auto max-w-full object-contain`;
}

/** mediaBoxClass: in the fill sizes a picture's or video's box takes the
 * prompt's remaining height. */
function mediaBoxClass(size: MediaSize) {
  if (size === "fill") return "min-h-0 w-full flex-1";
  if (size === "fillScreen") return "min-h-0 w-full flex-1 buzzbar:flex-none";
  return "min-h-0";
}

function MediaError({ block }: { block: MediaBlock }) {
  return (
    <div className="flex items-center justify-center border border-white p-4 text-white">
      <SadFile className="h-10 w-10" title={block.src} />
    </div>
  );
}

/** mediaDataAttrs tags each block so tests (and debugging) can find it
 * regardless of whether the file actually loaded. */
function mediaDataAttrs(block: MediaBlock) {
  return {
    "data-testid": "clue-media",
    "data-media-type": block.type,
    "data-src": block.src,
  };
}

/** tryPlay starts playback; onBlocked is called when the browser refuses
 * (phones often do without a user gesture). */
function tryPlay(el: HTMLMediaElement, onBlocked: () => void) {
  try {
    const result = el.play();
    if (result) result.catch(() => onBlocked());
  } catch {
    onBlocked();
  }
}

/** usePlayerElement puts the clip's <audio>/<video> element in `slot` (see
 * media-pool.tsx: inside a prompt the same element is kept across the
 * question's phases). It tries to start playback once, when the element is
 * new — never again on re-render, nor when the next phase picks the element
 * up (feature 30). Browsers (especially on phones) may refuse playback
 * without a user gesture; onBlocked is then called so we can show a
 * tap-to-play control. Outside a prompt, playback stops on unmount. */
function usePlayerElement({
  kind,
  block,
  poolKey,
  autoPlay,
  slot,
  setup,
  onBlocked,
}: {
  kind: "audio" | "video";
  block: MediaBlock;
  poolKey: string | undefined;
  autoPlay: boolean;
  slot: React.RefObject<HTMLElement | null>;
  setup: (el: HTMLMediaElement) => void;
  onBlocked: () => void;
}) {
  const { mute } = useSoundSettings();
  // Capture the decision at mount so later setting/prop changes never
  // re-trigger playback.
  const shouldPlay = React.useRef(autoPlay && !mute);
  const ref = React.useRef<HTMLMediaElement | null>(null);
  const el = useMediaElement({
    kind,
    src: block.src,
    poolKey: poolKey ?? `${kind}-${block.src}`,
    slot,
    onAttach: (el, fresh) => {
      ref.current = el;
      setup(el);
      if (fresh && shouldPlay.current) tryPlay(el, onBlocked);
    },
  });
  return { el, ref };
}

/** MediaState is what a player shows about its element. */
interface MediaState {
  playing: boolean;
  current: number;
  duration: number;
  error: boolean;
}

/** useMediaState follows the element's playback, and calls onEnded once the
 * clip is over: when it ends, or — on a device that doesn't play it (muted,
 * autoplay blocked, the sound is on the TV) — after the clip's length. */
function useMediaState(
  el: HTMLMediaElement | null,
  onEnded: (() => void) | undefined,
): MediaState {
  const [state, setState] = React.useState<MediaState>({
    playing: false,
    current: 0,
    duration: 0,
    error: false,
  });
  const onEndedRef = React.useRef(onEnded);
  onEndedRef.current = onEnded;

  React.useEffect(() => {
    if (!el) return;
    const sync = () =>
      setState({
        playing: !el.paused && !el.ended,
        current: el.currentTime || 0,
        duration: Number.isFinite(el.duration) ? el.duration : 0,
        error: el.error !== null && el.error !== undefined,
      });
    let over = false;
    const ended = () => {
      if (over) return;
      over = true;
      onEndedRef.current?.();
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      if (timer || over) return;
      const duration = el.duration;
      if (!Number.isFinite(duration) || duration <= 0) return;
      const leftMs = Math.max(0, (duration - (el.currentTime || 0)) * 1000);
      timer = setTimeout(() => {
        // A clip that plays here reports its own end.
        if (el.paused) ended();
      }, leftMs);
    };
    const onMeta = () => {
      sync();
      arm();
    };
    const onEnd = () => {
      sync();
      ended();
    };
    const events = ["play", "pause", "timeupdate", "durationchange", "error"];
    for (const e of events) el.addEventListener(e, sync);
    el.addEventListener("loadedmetadata", onMeta);
    el.addEventListener("ended", onEnd);
    sync();
    if (el.ended) ended();
    else if (el.readyState >= 1) arm();
    return () => {
      for (const e of events) el.removeEventListener(e, sync);
      el.removeEventListener("loadedmetadata", onMeta);
      el.removeEventListener("ended", onEnd);
      if (timer) clearTimeout(timer);
    };
  }, [el]);

  return state;
}

/** useReplay restarts the clip from the start each time `replayNonce` goes
 * up after the player mounted (the host's replay, feature 23). The value
 * at mount never replays, so a prompt that remounts doesn't restart media. */
function useReplay(
  ref: React.RefObject<HTMLMediaElement | null>,
  replayNonce: number,
  onBlocked: () => void,
) {
  const { mute } = useSoundSettings();
  const seen = React.useRef(replayNonce);
  const onBlockedRef = React.useRef(onBlocked);
  onBlockedRef.current = onBlocked;

  React.useEffect(() => {
    if (replayNonce <= seen.current) return;
    seen.current = replayNonce;
    const el = ref.current;
    if (!el) return;
    try {
      el.currentTime = 0;
      if (mute) return;
      const result = el.play();
      if (result) result.catch(() => onBlockedRef.current());
    } catch {
      onBlockedRef.current();
    }
  }, [ref, replayNonce, mute]);
}

/** useMediaVolume applies the user's volume setting to a media element. */
function useMediaVolume(el: HTMLMediaElement | null) {
  const { volume } = useSoundSettings();
  React.useEffect(() => {
    if (el) el.volume = volume;
  }, [el, volume]);
}

export function ClueImage({
  block,
  size = "screen",
  cell = false,
}: {
  block: MediaBlock;
  size?: MediaSize;
  /** In a MediaGrid cell: the picture fills its cell (object-contain). */
  cell?: boolean;
}) {
  const { t } = useTranslation();
  const [error, setError] = React.useState(false);
  const ref = React.useRef<HTMLImageElement>(null);

  // Detect broken images that fail without firing onError (e.g. CSP blocks in
  // Safari).
  React.useEffect(() => {
    const img = ref.current;
    if (img && img.complete && img.naturalWidth === 0 && img.currentSrc) {
      setError(true);
    }
  }, [block.src]);

  return (
    <span
      {...mediaDataAttrs(block)}
      className={clsx(
        "flex justify-center",
        cell
          ? "h-full min-h-0 w-full min-w-0 items-center"
          : mediaBoxClass(size),
      )}
    >
      {error ? (
        <MediaError block={block} />
      ) : (
        <img
          ref={ref}
          src={playbackSrc(block.src)}
          alt={block.alt ?? t("play.media.clueImage")}
          className={cell ? "h-full w-full object-contain" : mediaClass(size)}
          onError={() => setError(true)}
        />
      )}
    </span>
  );
}

/** imageGridColumns is the number of columns of the picture grid (feature
 * 30): pictures go side by side, not in a column. Phones get at most two
 * per row. */
export function imageGridColumns(count: number): {
  wide: number;
  phone: number;
} {
  if (count <= 1) return { wide: 1, phone: 1 };
  if (count === 2) return { wide: 2, phone: 2 };
  if (count === 3) return { wide: 3, phone: 2 };
  if (count === 4) return { wide: 2, phone: 2 };
  if (count <= 6) return { wide: 3, phone: 2 };
  return { wide: 4, phone: 2 };
}

// Whole class names, so Tailwind finds them.
const GRID_COLS: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-2",
  3: "grid-cols-3",
  4: "grid-cols-4",
};
const PHONE_GRID_COLS: Record<number, string> = {
  1: "buzzbar:grid-cols-1",
  2: "buzzbar:grid-cols-2",
};

/** mediaGridClass sizes the picture grid: in the fill sizes it takes the
 * room left (its rows share the height), elsewhere the size's fixed height.
 * Phones (not the TV, whatever its pointer) get two per row. */
export function mediaGridClass(size: MediaSize, count: number) {
  const { wide, phone } = imageGridColumns(count);
  return clsx(
    "grid w-full auto-rows-fr gap-2",
    GRID_COLS[wide],
    !isTvSize(size) && PHONE_GRID_COLS[phone],
    size === "fill"
      ? "min-h-0 flex-1"
      : size === "fillScreen"
        ? count <= 2
          ? "min-h-0 flex-1 buzzbar:h-[32dvh] buzzbar:flex-none"
          : // Phones: rows of a readable height; the prompt scrolls.
            "min-h-0 flex-1 buzzbar:h-auto buzzbar:flex-none buzzbar:auto-rows-[20dvh]"
        : clsx("shrink-0", MEDIA_HEIGHT[size]),
  );
}

/** MediaGrid lays out pictures by their number (feature 30): one as big as
 * possible, two side by side, three in a row (two on top and one below on
 * phones), four and more in an even grid. Each picture keeps its aspect
 * ratio inside its cell (object-contain). */
export function MediaGrid({
  blocks,
  size = "screen",
}: {
  blocks: MediaBlock[];
  size?: MediaSize;
}) {
  if (blocks.length === 0) return null;
  const count = blocks.length;
  return (
    <div
      className={mediaGridClass(size, count)}
      data-testid="media-grid"
      data-count={count}
    >
      {blocks.map((block, i) => (
        <div
          key={`${i}-${block.src}`}
          className={clsx(
            "flex min-h-0 min-w-0 items-center justify-center",
            // Three on a phone: two on top, one centered below.
            count === 3 && i === 2 && !isTvSize(size) && "buzzbar:col-span-2",
          )}
        >
          <ClueImage block={block} size={size} cell />
        </div>
      ))}
    </div>
  );
}

function formatTime(sec: number) {
  if (!Number.isFinite(sec)) return "0:00";
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, "0")}`;
}

export function AudioPlayer({
  block,
  autoPlay,
  replayNonce = 0,
  poolKey,
  onEnded,
}: {
  block: MediaBlock;
  autoPlay: boolean;
  /** Goes up when the host replays the clip (feature 23). */
  replayNonce?: number;
  /** Identifies the clip in the prompt's media pool (feature 30). */
  poolKey?: string;
  /** Called once the clip is over (see useMediaState). */
  onEnded?: () => void;
}) {
  const { t } = useTranslation();
  const slot = React.useRef<HTMLSpanElement>(null);
  const [blocked, setBlocked] = React.useState(false);
  const label = block.alt ?? t("play.media.clueAudio");
  const { el, ref } = usePlayerElement({
    kind: "audio",
    block,
    poolKey,
    autoPlay,
    slot,
    // No native controls: the big button below is easier to hit on phones.
    setup: (el) => {
      el.preload = "auto";
      el.setAttribute("aria-label", label);
    },
    onBlocked: () => setBlocked(true),
  });
  const { playing, current, duration, error } = useMediaState(el, onEnded);

  useMediaVolume(el);
  useReplay(ref, replayNonce, () => setBlocked(true));

  function toggle() {
    const audio = ref.current;
    if (!audio) return;
    if (audio.paused) {
      setBlocked(false);
      audio.play()?.catch(() => setBlocked(true));
    } else {
      audio.pause();
    }
  }

  const buttonLabel = playing
    ? t("play.media.pauseAudio")
    : t("play.media.playAudio");
  const progress = duration > 0 ? Math.min(100, (100 * current) / duration) : 0;

  return (
    <div
      {...mediaDataAttrs(block)}
      className="flex w-full max-w-md flex-col items-center gap-2"
    >
      {/* The <audio> element goes here (it may come from the media pool). */}
      <span ref={slot} className="hidden" />
      {error ? (
        <MediaError block={block} />
      ) : (
        <>
          <button
            type="button"
            onClick={toggle}
            // Enter is the buzz key; don't let it toggle playback when the
            // button happens to have focus.
            onKeyDown={(e) => {
              if (e.key === "Enter") e.preventDefault();
            }}
            aria-label={buttonLabel}
            title={buttonLabel}
            className="flex h-20 w-20 items-center justify-center rounded-full bg-white text-blue-bright shadow-lg transition-transform hover:scale-105 focus-visible:ring-4 focus-visible:ring-yellow-300 focus-visible:outline-none active:scale-95"
          >
            {playing ? (
              <Pause className="h-10 w-10" />
            ) : (
              <Play className="ml-1 h-10 w-10" />
            )}
          </button>
          {blocked && !playing ? (
            <p className="text-sm font-bold text-white">
              {t("play.media.tapToPlayAudio")}
            </p>
          ) : null}
          <div className="flex w-full items-center gap-2 text-xs text-slate-200">
            <span className="w-10 text-right tabular-nums">
              {formatTime(current)}
            </span>
            <div className="h-1.5 grow overflow-hidden rounded-full bg-white/30">
              <div
                className="h-full bg-white"
                style={{ width: `${progress}%` }}
              />
            </div>
            <span className="w-10 tabular-nums">{formatTime(duration)}</span>
          </div>
        </>
      )}
    </div>
  );
}

export function VideoPlayer({
  block,
  autoPlay,
  replayNonce = 0,
  size = "screen",
  poolKey,
  onEnded,
}: {
  block: MediaBlock;
  autoPlay: boolean;
  /** Goes up when the host replays the clip (feature 23). */
  replayNonce?: number;
  size?: MediaSize;
  /** Identifies the clip in the prompt's media pool (feature 30). */
  poolKey?: string;
  /** Called once the clip is over (see useMediaState). */
  onEnded?: () => void;
}) {
  const { t } = useTranslation();
  const slot = React.useRef<HTMLDivElement>(null);
  const [blocked, setBlocked] = React.useState(false);
  const label = block.alt ?? t("play.media.clueVideo");
  const className = clsx(mediaClass(size), "bg-black");
  const { el, ref } = usePlayerElement({
    kind: "video",
    block,
    poolKey,
    autoPlay,
    slot,
    setup: (el) => {
      el.setAttribute("controls", "");
      el.setAttribute("playsinline", "");
      el.preload = "metadata";
      el.className = className;
      el.setAttribute("aria-label", label);
    },
    onBlocked: () => setBlocked(true),
  });
  const { playing, error } = useMediaState(el, onEnded);

  // React doesn't render the element (it may come from the media pool).
  React.useLayoutEffect(() => {
    if (!el) return;
    el.className = className;
    el.setAttribute("aria-label", label);
  }, [el, className, label]);

  useMediaVolume(el);
  useReplay(ref, replayNonce, () => setBlocked(true));

  return (
    <div
      {...mediaDataAttrs(block)}
      className={clsx(
        "flex w-full flex-col items-center gap-1",
        mediaBoxClass(size),
      )}
    >
      {/* The <video> element goes here (it may come from the media pool). */}
      <div
        ref={slot}
        className={clsx(
          "flex min-h-0 w-full flex-1 justify-center",
          error && "hidden",
        )}
      />
      {error ? <MediaError block={block} /> : null}
      {blocked && !playing && !error ? (
        <p className="text-sm font-bold text-white">
          {t("play.media.tapPlayToStart")}
        </p>
      ) : null}
    </div>
  );
}

export function YouTubePlayer({
  block,
  autoPlay,
  size = "screen",
}: {
  block: MediaBlock;
  autoPlay: boolean;
  size?: MediaSize;
}) {
  const { t } = useTranslation();
  const { mute } = useSoundSettings();
  const video = parseYouTubeUrl(block.src);
  // Freeze the URL at mount: changing an iframe's src reloads the player.
  const [src] = React.useState(() =>
    video ? youTubeEmbedUrl(video, { autoPlay: autoPlay && !mute }) : null,
  );

  return (
    <div
      {...mediaDataAttrs(block)}
      className={clsx("flex w-full justify-center", mediaBoxClass(size))}
    >
      {src ? (
        <iframe
          src={src}
          title={block.alt ?? t("play.media.youTubeVideo")}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          className={`aspect-video ${YOUTUBE_WIDTH[size]} border-0`}
        />
      ) : (
        <MediaError block={block} />
      )}
    </div>
  );
}

/** PlayableMedia renders audio and video blocks (not images, which live in
 * the buzz button so tapping a picture still buzzes in). */
export function PlayableMedia({
  blocks,
  autoPlay,
  replayNonce = 0,
  size = "screen",
  poolKey = "clue",
  onEnded,
}: {
  blocks: MediaBlock[];
  autoPlay: boolean;
  /** Goes up when the host replays the question's clip (feature 23): the
   * first clip restarts, like the one that started by itself. */
  replayNonce?: number;
  /** How big videos are (audio players don't change). */
  size?: MediaSize;
  /** Names this list in the prompt's media pool (feature 30): the same clip
   * in the same list keeps playing when the prompt changes phase. */
  poolKey?: string;
  /** Called with the clip's index in `blocks` once it is over. */
  onEnded?: (index: number) => void;
}) {
  // The replay count when this list mounted: a YouTube player is remounted
  // (its iframe can't be told to restart) only for later replays.
  const [mountNonce] = React.useState(replayNonce);
  const playable = blocks
    .map((block, index) => ({ block, index }))
    .filter(({ block }) => block.type !== "image");
  if (playable.length === 0) return null;
  const hasVideo = playable.some(({ block }) => block.type === "video");
  return (
    <div
      className={clsx(
        "flex w-full flex-col items-center gap-3 px-4",
        // Videos fill the room left; an audio player keeps its size.
        hasVideo && mediaBoxClass(size),
        // The TV lets videos use the whole width of a big screen.
        isTvSize(size) ? "max-w-none" : "max-w-screen-lg",
      )}
    >
      {playable.map(({ block, index }, i) => {
        const key = `${i}-${block.type}-${block.src}`;
        // Only the first clip starts by itself; overlapping sound is useless.
        const props = { block, autoPlay: autoPlay && i === 0, size };
        const replay = i === 0 ? replayNonce : 0;
        const clipProps = {
          ...props,
          replayNonce: replay,
          poolKey: `${poolKey}-${key}`,
          onEnded: onEnded ? () => onEnded(index) : undefined,
        };
        if (block.type === "audio") {
          return <AudioPlayer key={key} {...clipProps} />;
        }
        if (parseYouTubeUrl(block.src)) {
          const replayed = replay > mountNonce;
          return (
            <YouTubePlayer
              key={replayed ? `${key}-replay-${replay}` : key}
              {...props}
              autoPlay={props.autoPlay || replayed}
            />
          );
        }
        return <VideoPlayer key={key} {...clipProps} />;
      })}
    </div>
  );
}
