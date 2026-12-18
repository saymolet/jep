import { Link, redirect } from "react-router";
import { z } from "zod";

import { ActiveRoomsList } from "~/components/active-rooms";
import { EmptyBoard } from "~/components/board/layout";
import { ButtonLink } from "~/components/button";
import { GameVisibilityTag } from "~/components/game-visibility-icon";
import { ArrowDownTray, Play, User } from "~/components/icons";
import { createT, useTranslation } from "~/i18n";
import { metaT } from "~/i18n/meta";
import { getRequestLocale } from "~/i18n/resolve";
import type { ActiveRoom } from "~/models/active-rooms";
import { deleteOwnGameWithMedia } from "~/models/admin.server";
import { getValidAuthSession } from "~/models/auth";
import { getGame, updateGameVisibility } from "~/models/game.server";
import type { GameVisibility } from "~/models/game.server";
import { getActiveRooms } from "~/models/room.server";
import { flashFormState } from "~/session.server";
import { parseFormData } from "~/utils/http.server";
import { getPageMetadata } from "~/utils/seo";

import type { Route } from "./+types/game_.$gameId_";

const visibilitySchema = z.object({
  visibility: z.enum(["PUBLIC", "PRIVATE", "UNLISTED"]),
});

export const meta: Route.MetaFunction = ({ loaderData, matches }) => {
  if (!loaderData) return [];

  const description =
    loaderData.game.note ||
    metaT(matches)("game.metaDescription", {
      title: loaderData.game.title,
      author: loaderData.game.author,
    });

  return getPageMetadata(loaderData.game.title, description);
};

export async function action({ request, params }: Route.ActionArgs) {
  const gameId = params.gameId;

  if (!gameId) {
    throw new Response("game ID not found", { status: 404 });
  }

  const authSession = await getValidAuthSession(request);
  const t = createT(getRequestLocale(request));

  if (request.method === "DELETE") {
    // The pack's media goes too (it frees storage on the free plan).
    const game = await deleteOwnGameWithMedia(gameId, authSession?.accessToken);

    const formState = {
      success: true,
      message: t("game.deleted", { title: game?.title ?? "" }),
    };
    const headers = await flashFormState(request, formState);

    throw redirect("/profile", { headers });
  } else if (request.method === "PATCH") {
    const formData = await request.formData();
    const { visibility } = parseFormData(formData, visibilitySchema);

    const game = await updateGameVisibility(
      gameId,
      visibility,
      authSession?.accessToken,
    );

    const formState = {
      success: true,
      message: t("game.visibilityUpdated", {
        title: game.title,
        visibility: t(`common.visibility.${visibility}`),
      }),
    };
    const headers = await flashFormState(request, formState);

    throw redirect("/profile", { headers });
  } else {
    throw new Response("method not allowed", { status: 405 });
  }
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const gameId = params.gameId;

  if (!gameId) {
    throw new Response("game ID not found", { status: 404 });
  }

  const authSession = await getValidAuthSession(request);
  const game = await getGame(gameId, authSession?.userId);

  if (!game) {
    throw new Response(
      createT(getRequestLocale(request))("errors.gameNotFound"),
      { status: 404 },
    );
  }

  const activeRooms = await getActiveRooms(game, authSession?.accessToken);

  const clueCount = game.boards.reduce(
    (total, board) =>
      total +
      board.categories.reduce(
        (boardTotal, category) => boardTotal + category.clues.length,
        0,
      ),
    0,
  );
  const startingBoard = game.boards.at(0);
  const startingGrid = {
    columns: startingBoard?.categories.length ?? 0,
    rows: Math.max(
      0,
      ...(startingBoard?.categories.map((category) => category.clues.length) ??
        []),
    ),
  };

  // A preview must not serialize category names, clues, or answers to the
  // browser. Keep the full game behind the play and JSON routes.
  return {
    game: {
      id: game.id,
      author: game.author,
      title: game.title,
      copyright: game.copyright,
      note: game.note,
      visibility: game.visibility,
      roundCount: game.boards.length,
      clueCount,
      startingGrid,
    },
    activeRooms,
  };
}

type PreviewGame = {
  id: string;
  author: string;
  title: string;
  copyright: string;
  note: string;
  visibility: GameVisibility;
  roundCount: number;
  clueCount: number;
  startingGrid: { columns: number; rows: number };
};

function PlayLinks({
  gameId,
  hasActiveRooms,
}: {
  gameId: string;
  hasActiveRooms: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-3 sm:flex sm:flex-wrap">
      {/* Rooms in progress are listed below, so skip the room chooser. */}
      <ButtonLink
        to={`/game/${gameId}/play${hasActiveRooms ? "?new" : ""}`}
        variant="primary"
      >
        <Play className="h-4 w-4" />
        {t("game.playWithFriends")}
      </ButtonLink>
      <ButtonLink to={`/game/${gameId}/solo`} variant="inverse">
        <User className="h-4 w-4" />
        {t("game.playSolo")}
      </ButtonLink>
    </div>
  );
}

function GameInvitation({
  game,
  activeRooms,
}: {
  game: PreviewGame;
  activeRooms: ActiveRoom[];
}) {
  const { t } = useTranslation();
  return (
    <main className="flex grow flex-col bg-blue-1000 text-white">
      <EmptyBoard {...game.startingGrid} />

      <div className="mx-auto flex w-full max-w-screen-lg flex-col gap-5 p-3 text-slate-100 sm:p-6 md:p-12">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl leading-tight font-semibold tracking-tight text-white sm:text-4xl">
              {game.title}
            </h1>
            <p className="mt-2 text-sm text-slate-300 sm:text-base">
              {t("game.byAuthor", { author: game.author })}
            </p>
          </div>
          {game.visibility !== "PUBLIC" ? (
            <GameVisibilityTag visibility={game.visibility} />
          ) : null}
        </div>

        {game.note ? (
          <p className="max-w-2xl text-sm leading-relaxed text-slate-200 sm:text-base">
            {game.note}
          </p>
        ) : null}

        <div className="flex gap-2 text-sm text-slate-300">
          <span>{t("header.roundCount", { count: game.roundCount })}</span>
          <span aria-hidden="true">&middot;</span>
          <span>{t("game.clueCount", { count: game.clueCount })}</span>
        </div>

        <PlayLinks gameId={game.id} hasActiveRooms={activeRooms.length > 0} />

        <ActiveRoomsList rooms={activeRooms} />

        <div>
          {/* A plain document request so the browser downloads the file. */}
          <Link
            to={`/game/${game.id}/json`}
            reloadDocument
            className="inline-flex min-h-11 items-center gap-1.5 text-sm text-slate-300 underline decoration-slate-500 underline-offset-4 hover:text-white"
          >
            <ArrowDownTray className="h-4 w-4" />
            {t("game.downloadJson")}
          </Link>
          <p className="text-xs text-slate-400">{t("game.downloadJsonHint")}</p>
        </div>

        {game.copyright ? (
          <p className="text-xs text-slate-400">{game.copyright}</p>
        ) : null}
      </div>
    </main>
  );
}

export default function GamePreview({ loaderData }: Route.ComponentProps) {
  const { game, activeRooms } = loaderData;
  return <GameInvitation game={game} activeRooms={activeRooms} />;
}
