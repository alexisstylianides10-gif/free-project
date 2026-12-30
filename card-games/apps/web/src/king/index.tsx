import type { BoardProps, GameUI } from "../games.ts";
import { Game } from "./Game.tsx";
import { Start } from "./Start.tsx";
import { words } from "./words.ts";

/** The table only carries JSON. This is where it becomes King's own types. */
const Board = ({ seat, screen, ...rest }: BoardProps) => {
  const king = { seat, screen } as unknown as Pick<Parameters<typeof Game>[0], "seat" | "screen">;
  return <Game {...king} {...rest} />;
};

export const kingUI: GameUI = {
  id: "king",
  words: (_, language) => words[language],
  Start,
  Board,
};
