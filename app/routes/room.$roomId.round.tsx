import { data } from "react-router";
import { z } from "zod";

import { authorizeRoomActor } from "~/admin/room-actor.server";
import { ActionType } from "~/engine";
import { GameState } from "~/engine/state";
import { createT, getRequestLocale } from "~/i18n";
import { getValidAuthSession } from "~/models/auth";
import { createRoomEventAsServer } from "~/models/room-event.server";
import { getRoomState } from "~/models/room-state.server";
import { getRoom } from "~/models/room.server";
import { parseFormData } from "~/utils/http.server";

import type { Route } from "./+types/room.$roomId.round";

const formSchema = z.object({
  userId: z.string().min(1),
  round: z.coerce.number().int().min(0),
});

/** Pick the round to play next (feature 30): in a round's preview the host
 * or the admin (without a host: a player) may switch to any round, e.g. to
 * start a game from round 3. The engine checks the same rules. */
export async function action({ request, params }: Route.ActionArgs) {
  const t = createT(getRequestLocale(request));
  const roomId = params.roomId ? parseInt(params.roomId) : undefined;
  if (!roomId) {
    throw new Response(t("room.error.noRoomInUrl"), { status: 404 });
  }
  const formData = await request.formData();
  const { userId, round } = parseFormData(formData, formSchema);
  if (roomId === -1) {
    return {
      type: ActionType.JumpRound,
      payload: { userId, round },
      ts: Date.now(),
    };
  }

  const authSession = await getValidAuthSession(request);
  const actor = await authorizeRoomActor(
    request,
    formData,
    userId,
    authSession,
    t,
    roomId,
  );
  const room = await getRoom(roomId, authSession?.accessToken);
  if (!room) {
    throw new Response(t("room.error.roomNotFound"), { status: 404 });
  }
  const { game, state } = await getRoomState(room, authSession, t);
  if (!actor.admin) {
    if (state.host ? !actor.host : !state.players.has(userId)) {
      throw new Response(t("room.error.hostRunsGame"), { status: 403 });
    }
  }
  if (state.type !== GameState.PreviewRound || !game.boards[round]) {
    return data({ error: t("room.error.roundBetweenRounds") }, { status: 409 });
  }
  if (round === state.round) return null;
  await createRoomEventAsServer(room.id, ActionType.JumpRound, {
    userId,
    round,
    ...actor,
  });
  return null;
}
