import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { engineFor, playUntil } from "~/components/watch/fixtures.test-helpers";
import { GameEngineContext } from "~/engine";
import type { State } from "~/engine/state";

import { Buzzes } from "./buzz";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(state: State, buzzes?: Map<string, number>) {
  act(() =>
    root.render(
      <GameEngineContext.Provider value={engineFor(state)}>
        <Buzzes buzzes={buzzes} />
      </GameEngineContext.Provider>,
    ),
  );
  return container.querySelector('[data-testid="buzz-order"]');
}

describe("Buzzes (feature 29)", () => {
  it("keeps the order secret until the game decided who answers", () => {
    const reading = playUntil("openFirst");
    // Even this device's own (optimistic) buzz isn't ranked yet.
    const order = render(reading, new Map([["u2", 120]]));
    expect(order?.children).toHaveLength(0);
  });

  it("shows it once someone answers", () => {
    const order = render(playUntil("buzzFirst"));
    expect(order?.children.length).toBeGreaterThan(0);
  });

  it("never forces a scrollbar", () => {
    const order = render(playUntil("buzzFirst"));
    expect(order?.className).toContain("overflow-x-auto");
    expect(order?.className).not.toContain("overflow-x-scroll");
  });
});

describe("Buzzes: the winner first (feature 30)", () => {
  it("puts the buzz winner first even when a tie made someone else faster", () => {
    const state = playUntil("buzzFirst");
    const engine = engineFor(state);
    // Bob was 50 ms faster but lost the tie (within the 200 ms window).
    const buzzes = new Map([
      ["u2", 50],
      ["u1", 100],
    ]);
    act(() =>
      root.render(
        <GameEngineContext.Provider value={{ ...engine, winningBuzzer: "u1" }}>
          <Buzzes buzzes={buzzes} />
        </GameEngineContext.Provider>,
      ),
    );
    const icons = container.querySelectorAll('[data-testid="buzz-order"] > *');
    expect(icons[0]?.textContent).toContain("A");
  });
});
