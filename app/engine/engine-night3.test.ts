import { describe, expect, it } from "vitest";

import type { Game } from "~/models/convert.server";
import { MOCK_GAME } from "~/models/mock.server";

import type { Action } from "./engine";
import { ActionType, gameEngine } from "./engine";
import { GameState, type State, stateFromGame } from "./state";

/* Feature 30 (game night 3): start from any round, a cat in the bag's
 * answer time after its clip, questions for everyone. */

type TestAction = Omit<Action, "ts"> & { ts?: number };

const P1 = { userId: "1", name: "Player 1" };
const P2 = { userId: "2", name: "Player 2" };
const HOST = { userId: "h", name: "Host" };

function run(actions: TestAction[], state: State) {
  return actions.reduce(
    (s, action, k) => gameEngine(s, { ts: (k + 1) * 1000, ...action }),
    state,
  );
}
const join = (p: { userId: string; name: string }): TestAction => ({
  type: ActionType.Join,
  payload: p,
});
const claim: TestAction = { type: ActionType.ClaimHost, payload: HOST };
const jump = (round: number, extra: object = { host: true }): TestAction => ({
  type: ActionType.JumpRound,
  payload: { userId: HOST.userId, round, ...extra },
});
const start = (round: number): TestAction => ({
  type: ActionType.StartRound,
  payload: { round, userId: HOST.userId, host: true },
});
const choose = (i: number, j: number): TestAction => ({
  type: ActionType.ChooseClue,
  payload: { userId: HOST.userId, i, j, host: true },
});

/** A one-round game whose first clue is changed by `edit`. */
function gameWith(
  edit: (clue: Game["boards"][0]["categories"][0]["clues"][0]) => void,
): Game {
  const game: Game = structuredClone(MOCK_GAME);
  edit(game.boards[0].categories[0].clues[0]);
  return game;
}

describe("starting from another round", () => {
  it("the host picks round 2 in the first preview", () => {
    const state = run(
      [join(P1), join(P2), claim, jump(1)],
      stateFromGame(MOCK_GAME),
    );
    expect(state.type).toBe(GameState.PreviewRound);
    expect(state.round).toBe(1);
    const started = run([start(1)], state);
    expect(started.type).toBe(GameState.ShowBoard);
    expect(started.round).toBe(1);
  });

  it("is ignored from players in host mode, during play, or out of range", () => {
    const base = run([join(P1), join(P2), claim], stateFromGame(MOCK_GAME));
    expect(
      run(
        [
          {
            type: ActionType.JumpRound,
            payload: { userId: P1.userId, round: 1 },
          },
        ],
        base,
      ).round,
    ).toBe(0);
    expect(run([jump(5)], base).round).toBe(0);
    expect(run([start(0), jump(1)], base).round).toBe(0);
  });

  it("without a host a player may pick the round", () => {
    const state = run(
      [
        join(P1),
        join(P2),
        {
          type: ActionType.JumpRound,
          payload: { userId: P1.userId, round: 1 },
        },
      ],
      stateFromGame(MOCK_GAME),
    );
    expect(state.round).toBe(1);
  });
});

describe("a cat in the bag with a clip", () => {
  const secretVideo = gameWith((clue) => {
    clue.secret = true;
    clue.media = [{ type: "video", src: "https://a.example/v.mp4" }];
  });
  const handedOver = [
    join(P1),
    join(P2),
    claim,
    start(0),
    choose(0, 0),
    {
      type: ActionType.PassClue,
      // The chooser (board control) hands it over.
      payload: { userId: P1.userId, i: 0, j: 0, toUserId: P2.userId },
    },
  ];

  it("starts the receiver's answer time when the clip is over", () => {
    const state = run(handedOver, stateFromGame(secretVideo));
    expect(state.type).toBe(GameState.RevealAnswerToBuzzer);
    expect(state.answerClockPending).toBe(true);
    expect(state.answerStartedAt).toBeNull();
    const after = run(
      [
        {
          type: ActionType.OpenBuzzers,
          payload: { userId: HOST.userId, round: 0, i: 0, j: 0, host: true },
          ts: 99_000,
        },
      ],
      state,
    );
    expect(after.answerClockPending).toBe(false);
    expect(after.answerStartedAt).toBe(99_000);
  });

  it("a cat without a clip starts the time at once, as before", () => {
    const secretText = gameWith((clue) => {
      clue.secret = true;
    });
    const state = run(handedOver, stateFromGame(secretText));
    expect(state.answerClockPending).toBe(false);
    expect(state.answerStartedAt).not.toBeNull();
  });
});

describe("a question for everyone", () => {
  const forAll = gameWith((clue) => {
    clue.forAll = true;
    clue.longForm = true;
    clue.wagerable = false;
  });
  const value = forAll.boards[0].categories[0].clues[0].value;

  it("everyone writes an answer; the host judges each for the question's value", () => {
    let state = run(
      [join(P1), join(P2), claim, start(0), choose(0, 0)],
      stateFromGame(forAll),
    );
    expect(state.type).toBe(GameState.ReadLongFormClue);
    expect(state.numExpectedWagers).toBe(0);
    const control = state.boardControl;
    state = run(
      [
        {
          type: ActionType.Answer,
          payload: { userId: P1.userId, i: 0, j: 0, answer: "a" },
        },
        {
          type: ActionType.Answer,
          payload: { userId: P2.userId, i: 0, j: 0, answer: "b" },
        },
      ],
      state,
    );
    expect(state.type).toBe(GameState.RevealAnswerLongForm);
    state = run(
      [
        {
          type: ActionType.Check,
          payload: { userId: P1.userId, i: 0, j: 0, correct: true, host: true },
        },
        {
          type: ActionType.Check,
          payload: {
            userId: P2.userId,
            i: 0,
            j: 0,
            correct: false,
            host: true,
          },
        },
      ],
      state,
    );
    expect(state.type).toBe(GameState.RevealAnswerToAll);
    expect(state.players.get(P1.userId)?.score).toBe(value);
    expect(state.players.get(P2.userId)?.score).toBe(-value);
    // Board control stays with the chooser.
    expect(state.boardControl).toBe(control);
  });
});
