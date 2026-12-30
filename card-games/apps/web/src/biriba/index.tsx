import type { BoardProps, GameUI } from "../games.ts";
import { Game } from "./Game.tsx";
import { Start } from "./Start.tsx";
import { words } from "./words.ts";

/** The table only carries JSON. This is where it becomes Biriba's own types. */
const Board = ({ seat, screen, ...rest }: BoardProps) => {
  const biriba = { seat, screen } as unknown as Pick<Parameters<typeof Game>[0], "seat" | "screen">;
  return <Game {...biriba} {...rest} />;
};

export const biribaUI: GameUI = {
  id: "biriba",
  words: (_, language) => words[language],
  Start,
  Board,
};
