import { PlayerIcon } from "~/components/player";
import type { Player } from "~/engine";
import { CANT_BUZZ_FLAG, GameState, useEngineContext } from "~/engine";
import { getBuzzWindowMs } from "~/engine/room-timers";

function showBuzz(buzzWindowMs: number, durationMs?: number) {
  switch (true) {
    case durationMs === undefined:
    case durationMs === CANT_BUZZ_FLAG:
    case durationMs && durationMs > buzzWindowMs:
      return false;
    default:
      return true;
  }
}

export function Buzzes({
  buzzes: optimisticBuzzes,
}: {
  buzzes?: Map<string, number>;
}) {
  const {
    activeClue,
    buzzes: serverBuzzes,
    players,
    buzzWindowSec,
    type,
    winningBuzzer,
  } = useEngineContext();
  const buzzWindowMs = getBuzzWindowMs({ buzzWindowSec });

  if (!activeClue) {
    throw new Error("No active clue");
  }

  const buzzes = optimisticBuzzes ?? serverBuzzes;

  // sort buzzes by time
  const sortedBuzzes = Array.from(buzzes.entries())
    .filter(([, b]) => showBuzz(buzzWindowMs, b))
    .sort(([aUserId], [bUserId]) => {
      const aDurationMs = buzzes.get(aUserId);
      const bDurationMs = buzzes.get(bUserId);
      if (aDurationMs === undefined) {
        return 1;
      } else if (bDurationMs === undefined) {
        return -1;
      }
      return aDurationMs - bDurationMs;
    });
  // The order is a secret until the game has decided who answers: a buzz
  // that shows up first may still lose to a faster one that arrives later
  // (feature 29).
  const deciding =
    type === GameState.ReadClue || type === GameState.ReadWagerableClue;
  // The one who answers comes first: buzzes within QUANTIZATION_FACTOR_MS
  // tie and the game breaks the tie, so the fastest time isn't always the
  // winner (feature 30).
  const ordered = winningBuzzer
    ? [
        ...sortedBuzzes.filter(([userId]) => userId === winningBuzzer),
        ...sortedBuzzes.filter(([userId]) => userId !== winningBuzzer),
      ]
    : sortedBuzzes;
  const sortedPlayers = deciding
    ? []
    : ordered
        .map(([userId]) => players.get(userId))
        .filter((p): p is Player => p !== undefined);

  return (
    <div className="relative">
      <div
        className="m-2 flex h-8 w-full [scrollbar-width:none] gap-4 overflow-x-auto"
        data-testid="buzz-order"
      >
        {sortedPlayers.map((player, i) => (
          <PlayerIcon key={i} player={player} />
        ))}
      </div>
    </div>
  );
}
