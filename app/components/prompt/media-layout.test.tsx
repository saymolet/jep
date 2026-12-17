import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import type { Mock } from "vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ANN,
  STEPS,
  WATCH_GAME,
} from "~/components/watch/fixtures.test-helpers";
import { ViewerPromptContent } from "~/components/watch/viewer-prompt";
import type { Action } from "~/engine";
import { ActionType, GameEngineContext, GameState, gameEngine } from "~/engine";
import { stateFromGame, type State } from "~/engine/state";
import { ConnectionState, stateToGameEngine } from "~/engine/use-game-engine";
import { I18nProvider } from "~/i18n";
import type { Game } from "~/models/convert.server";
import type { MediaBlock } from "~/utils/media";

import { imageGridColumns, MediaGrid, mediaGridClass } from "./clue-media";
import { MediaPoolProvider } from "./media-pool";
import { ClueText, ConnectedPrompt } from "./prompt";

/* Feature 30: the picture grid, pictures that wait for a clip, and clips
 * that keep playing through the answer. */

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const AUDIO: MediaBlock = { type: "audio", src: "https://a.example/s.mp3" };
const VIDEO: MediaBlock = { type: "video", src: "https://a.example/v.mp4" };
const before: MediaBlock = { type: "image", src: "https://a.example/0.png" };
const after: MediaBlock = { type: "image", src: "https://a.example/1.png" };
const answerPic: MediaBlock = { type: "image", src: "https://a.example/a.png" };

function images(n: number): MediaBlock[] {
  return Array.from({ length: n }, (_, i) => ({
    type: "image" as const,
    src: `https://a.example/${i}.png`,
  }));
}

/** WATCH_GAME with media on the first question ("This pet says meow"). */
function mediaGame(media: MediaBlock[], answerMedia?: MediaBlock[]): Game {
  const game = structuredClone(WATCH_GAME);
  const clue = game.boards[0].categories[0].clues[0];
  clue.media = media;
  if (answerMedia) clue.answerMedia = answerMedia;
  return game;
}

type Step = { type: ActionType; payload?: unknown };

function playGame(game: Game, ...steps: Step[][]): State {
  let state = stateFromGame(game);
  let ts = 1;
  for (const step of steps.flat()) {
    const action: Action = { ...step, ts: ts++ };
    state = gameEngine(state, action);
  }
  return state;
}

function engineOf(game: Game, state: State) {
  return stateToGameEngine(game, state, () => null, {
    connectionState: ConnectionState.CONNECTED,
  });
}

const READ = [STEPS.join, STEPS.start, STEPS.chooseFirst];
const ANSWERING = [...READ, STEPS.openFirst, STEPS.buzzFirst];
const REVEALED = [...ANSWERING, STEPS.checkFirst];
const WRONG = [
  {
    type: ActionType.Check,
    payload: { userId: ANN, i: 0, j: 0, correct: false },
  },
];

let container: HTMLDivElement;
let root: Root;
let play: Mock<() => Promise<void>>;
let pause: Mock<() => void>;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  play = vi.fn<() => Promise<void>>(() => Promise.resolve());
  pause = vi.fn<() => void>();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(play);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(pause);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function grid() {
  return container.querySelector<HTMLElement>("[data-testid=media-grid]");
}

/** The pictures shown (not the ones waiting for the clip). */
function shownPictures() {
  return Array.from(
    container.querySelectorAll(
      "[data-testid=clue-media][data-media-type=image]",
    ),
  ).map((el) => el.getAttribute("data-src"));
}

describe("picture grid by count", () => {
  it("puts pictures side by side, not in a column", () => {
    expect(imageGridColumns(1)).toEqual({ wide: 1, phone: 1 });
    expect(imageGridColumns(2)).toEqual({ wide: 2, phone: 2 });
    expect(imageGridColumns(3)).toEqual({ wide: 3, phone: 2 });
    expect(imageGridColumns(4)).toEqual({ wide: 2, phone: 2 });
    expect(imageGridColumns(6)).toEqual({ wide: 3, phone: 2 });
    expect(imageGridColumns(10)).toEqual({ wide: 4, phone: 2 });
  });

  it.each([
    [1, "grid-cols-1"],
    [2, "grid-cols-2"],
    [3, "grid-cols-3"],
    [4, "grid-cols-2"],
    [5, "grid-cols-3"],
    [8, "grid-cols-4"],
  ])("%i pictures: %s, rows share the height", (n, cols) => {
    act(() => root.render(<MediaGrid blocks={images(n)} size="fill" />));
    const el = grid();
    expect(el?.getAttribute("data-count")).toBe(String(n));
    expect(el?.className).toContain("grid ");
    expect(el?.className).toContain(cols);
    expect(el?.className).toContain("auto-rows-fr");
    expect(el?.className).toContain("flex-1");
    // The TV has no phone layout, whatever its pointer.
    expect(el?.className).not.toContain("buzzbar:");
    expect(el?.querySelectorAll("img")).toHaveLength(n);
    for (const img of el?.querySelectorAll("img") ?? []) {
      expect(img.className).toContain("object-contain");
      expect(img.className).toContain("h-full");
    }
  });

  it("two per row on phones; three: two on top, one centered below", () => {
    act(() => root.render(<MediaGrid blocks={images(3)} size="fillScreen" />));
    expect(grid()?.className).toContain("buzzbar:grid-cols-2");
    expect(grid()?.className).toContain("buzzbar:auto-rows-[20dvh]");
    const cells = grid()?.children ?? [];
    expect(cells[2]?.className).toContain("buzzbar:col-span-2");
    expect(cells[0]?.className).not.toContain("col-span");
  });

  it("keeps the fixed heights of the host's and the answer's sizes", () => {
    expect(mediaGridClass("host", 2)).toContain("h-[30dvh]");
    expect(mediaGridClass("answer", 3)).toContain("h-[22dvh]");
    expect(mediaGridClass("choices", 1)).toContain("buzzbar:h-[20dvh]");
    expect(mediaGridClass("host", 2)).toContain("shrink-0");
  });

  it("ClueText shows several pictures in a grid inside the buzz button", () => {
    act(() =>
      root.render(
        <ClueText
          answer="Answer"
          canBuzz
          clue="Who are these?"
          focusOnBuzz={false}
          onBuzz={() => null}
          showAnswer
          media={images(2)}
          variant="tv"
        />,
      ),
    );
    expect(grid()?.className).toContain("grid-cols-2");
    expect(grid()?.closest("[data-testid=clue-buzz-area]")).not.toBeNull();
    // The text is its own zone above the media, not over it.
    const text = container.querySelector("[data-testid=clue-text]");
    expect(text?.className).toContain("shrink-0");
    expect(text?.className).not.toContain("absolute");
    expect(
      text?.compareDocumentPosition(grid()!) ??
        Node.DOCUMENT_POSITION_PRECEDING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(text?.textContent).toContain("Answer");
  });
});

describe("pictures after a clip (SIGame's sound, then picture)", () => {
  const game = mediaGame([before, AUDIO, after]);

  function renderClue(engine: ReturnType<typeof engineOf>) {
    act(() =>
      root.render(
        <GameEngineContext.Provider value={engine}>
          <ClueText
            answer="Cat"
            canBuzz={false}
            clue=""
            focusOnBuzz={false}
            onBuzz={() => null}
            showAnswer={false}
            media={[before, AUDIO, after]}
            variant="tv"
          />
        </GameEngineContext.Provider>,
      ),
    );
  }

  it("hides the pictures after the clip while it plays", () => {
    const engine = engineOf(game, playGame(game, ...READ));
    expect(engine.type).toBe(GameState.ReadClue);
    renderClue(engine);
    expect(shownPictures()).toEqual([before.src]);
    // Loaded, not shown.
    const waiting = container.querySelector("[data-testid=clue-media-waiting]");
    expect(waiting?.hasAttribute("hidden")).toBe(true);
    expect(waiting?.querySelector("img")?.getAttribute("src")).toBe(after.src);
  });

  it("shows them when the clip ends here", () => {
    renderClue(engineOf(game, playGame(game, ...READ)));
    const audio = container.querySelector("audio");
    act(() => {
      audio?.dispatchEvent(new Event("ended"));
    });
    expect(shownPictures()).toEqual([before.src, after.src]);
  });

  it("shows them after the clip's length on a device that doesn't play it", () => {
    vi.useFakeTimers();
    renderClue(engineOf(game, playGame(game, ...READ)));
    const audio = container.querySelector("audio")!;
    Object.defineProperty(audio, "duration", { value: 5, configurable: true });
    act(() => {
      audio.dispatchEvent(new Event("loadedmetadata"));
    });
    act(() => {
      vi.advanceTimersByTime(4900);
    });
    expect(shownPictures()).toEqual([before.src]);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(shownPictures()).toEqual([before.src, after.src]);
  });

  it("shows them once the room's buzzers open", () => {
    const engine = engineOf(game, playGame(game, ...READ));
    renderClue(engine);
    renderClue({ ...engine, buzzersOpen: true });
    expect(shownPictures()).toEqual([before.src, after.src]);
  });

  it("shows them when someone answers or the answer is shown", () => {
    renderClue(engineOf(game, playGame(game, ...ANSWERING)));
    expect(shownPictures()).toEqual([before.src, after.src]);
    renderClue(engineOf(game, playGame(game, ...REVEALED)));
    expect(shownPictures()).toEqual([before.src, after.src]);
  });

  it("shows pictures before (or without) a clip right away", () => {
    const engine = engineOf(game, playGame(game, ...READ));
    act(() =>
      root.render(
        <GameEngineContext.Provider value={engine}>
          <ClueText
            answer=""
            canBuzz={false}
            clue=""
            focusOnBuzz={false}
            onBuzz={() => null}
            showAnswer={false}
            media={[before, after, VIDEO]}
          />
        </GameEngineContext.Provider>,
      ),
    );
    expect(shownPictures()).toEqual([before.src, after.src]);
  });
});

describe("the question's clip plays on through the answer", () => {
  function renderTv(game: Game, state: State, replays = 0) {
    const engine = { ...engineOf(game, state), mediaReplayCount: replays };
    act(() =>
      root.render(
        <I18nProvider locale="en">
          <GameEngineContext.Provider value={engine}>
            <MediaPoolProvider>
              <ViewerPromptContent variant="tv" status={{ kind: "reading" }} />
            </MediaPoolProvider>
          </GameEngineContext.Provider>
        </I18nProvider>,
      ),
    );
  }

  async function flush() {
    await act(async () => {
      await Promise.resolve();
    });
  }

  it.each([
    ["audio", AUDIO],
    ["video", VIDEO],
  ] as const)(
    "keeps the same %s element on the TV from reading to the answer",
    async (tag, block) => {
      const game = mediaGame([block]);
      renderTv(game, playGame(game, ...READ));
      const el = container.querySelector(tag);
      expect(el).not.toBeNull();
      expect(play).toHaveBeenCalledTimes(1);

      renderTv(game, playGame(game, ...ANSWERING));
      await flush();
      expect(container.querySelector(tag)).toBe(el);

      renderTv(game, playGame(game, ...REVEALED));
      await flush();
      expect(container.querySelector(tag)).toBe(el);
      // Never restarted, never stopped (game sounds may pause, not this).
      expect(play).toHaveBeenCalledTimes(1);
      expect(pause.mock.contexts).not.toContain(el);
    },
  );

  it("doesn't restart the clip on a re-read after a wrong answer", async () => {
    const game = mediaGame([AUDIO]);
    renderTv(game, playGame(game, ...READ));
    const audio = container.querySelector("audio");
    const reRead = playGame(game, ...ANSWERING, WRONG);
    expect(reRead.type).toBe(GameState.ReadClue);
    renderTv(game, reRead);
    await flush();
    expect(container.querySelector("audio")).toBe(audio);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("still restarts on the host's replay", async () => {
    const game = mediaGame([AUDIO]);
    renderTv(game, playGame(game, ...READ));
    const audio = container.querySelector("audio")!;
    renderTv(game, playGame(game, ...ANSWERING));
    audio.currentTime = 12;
    renderTv(game, playGame(game, ...ANSWERING), 1);
    expect(play).toHaveBeenCalledTimes(2);
    expect(play.mock.contexts[1]).toBe(audio);
    expect(audio.currentTime).toBe(0);
  });

  it("switches to the answer's own media (and stops the clip)", async () => {
    const game = mediaGame([AUDIO], [answerPic]);
    renderTv(game, playGame(game, ...READ));
    const audio = container.querySelector("audio");
    renderTv(game, playGame(game, ...REVEALED));
    await flush();
    expect(container.querySelector("audio")).toBeNull();
    expect(shownPictures()).toEqual([answerPic.src]);
    expect(pause.mock.contexts).toContain(audio);
  });

  it("keeps the player's clip when their prompt changes phase", async () => {
    const game = mediaGame([AUDIO]);
    // One router for all renders: only the engine state changes.
    const Stub = createRoutesStub([
      {
        path: "/play",
        Component: () => <ConnectedPrompt roomId={7} userId={ANN} />,
      },
      { path: "/room/:roomId/:verb", action: () => null },
    ]);
    function renderPrompt(state: State) {
      act(() =>
        root.render(
          <I18nProvider locale="en">
            <GameEngineContext.Provider value={engineOf(game, state)}>
              <Stub initialEntries={["/play"]} />
            </GameEngineContext.Provider>
          </I18nProvider>,
        ),
      );
    }
    renderPrompt(playGame(game, ...READ));
    const audio = container.querySelector("audio");
    expect(audio).not.toBeNull();
    expect(play).toHaveBeenCalledTimes(1);

    // ReadCluePrompt → RevealAnswerToBuzzerPrompt → RevealAnswerToAllPrompt:
    // different components, the same element, still playing.
    renderPrompt(playGame(game, ...ANSWERING));
    await flush();
    expect(container.querySelector("audio")).toBe(audio);
    renderPrompt(playGame(game, ...REVEALED));
    await flush();
    expect(container.querySelector("audio")).toBe(audio);
    expect(play).toHaveBeenCalledTimes(1);
    expect(pause.mock.contexts).not.toContain(audio);
  });
});
