import type { BoardProps, GameUI } from "../games.ts";
import { Game } from "./Game.tsx";
import { stopOf } from "./journey.ts";
import { Start } from "./Start.tsx";

/** The table only carries JSON. This is where it becomes Pilotta's own types. */
const Board = ({ seat, screen, ...rest }: BoardProps) => {
  const pilotta = { seat, screen } as unknown as Pick<Parameters<typeof Game>[0], "seat" | "screen">;
  return <Game {...pilotta} {...rest} stop={stopOf(seat.id)} />;
};

export const pilottaUI: GameUI = {
  id: "pilotta",
  words: (t) => ({ title: t.game, share: t.shareText, invitedBy: t.invitedBy }),
  Start,
  Board,
};
