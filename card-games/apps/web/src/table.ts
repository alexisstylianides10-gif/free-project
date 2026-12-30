import type { BotLevel, Clock, Outcome, Portrait, Reaction } from "@cards/core";
import type { Shown } from "@cards/rating";

export type Player = { kind: "free" } | { kind: "bot" } | { kind: "person"; name: string; host: boolean; here: boolean; asleep: boolean; username?: string; face?: Portrait; rating?: Shown };

/** Why a game at a ranked table does not count. */
export type Off = "often" | "early" | "paused" | "busy" | "notFull" | "notHere" | "accountsDown";

export interface Ranked {
  /** Null while the game counts. */
  off: Off | null;
  /** Everyone on the other side has left. */
  walkover: boolean;
  /** By seat, a moment after a ranked game has ended. */
  changes: ({ name: string; before: number; after: number; provisional: boolean })[] | null;
}

/** What a table shows one player. `V` is the game's own view. */
export interface Screen<V> {
  game: string;
  seat: number;
  /** Grows with every change at the table. */
  revision: number;
  /** A table people join with a link, rather than one person against bots. */
  friends: boolean;
  /** How many games have started here. */
  round: number;
  level: BotLevel;
  options: Record<string, unknown>;
  players: Player[];
  /** The side each seat is on. Partners share a number. */
  teams: number[];
  /** Seconds each move may take while others wait. 0 for no limit. */
  moveClock: Clock;
  /** Milliseconds the player to move has left, and had. Null while no clock runs. */
  clock: { left: number; of: number } | null;
  /** Set when the game is over. */
  outcome: Outcome | null;
  /** How many games each person here has won at this table. Set when a game is over. */
  wins: { name: string; wins: number }[] | null;
  /** Null at a table where games never count. */
  ranked?: Ranked | null;
  /** Null until the first game starts. */
  view: V | null;
}

export type Link = "live" | "lost" | "elsewhere" | "gone";

export interface NewTable {
  game: string;
  bots: BotLevel;
  options: Record<string, unknown>;
  /** Seconds to make a move at a table for friends. */
  clock?: Clock;
  /** How many play. The game's usual number if left out. */
  seats?: number;
  /** Counts for the rating. Only among friends with accounts. The server chooses the settings. */
  ranked?: boolean;
}

export interface Invite {
  game: string;
  names: string[];
  started: boolean;
  full: boolean;
  ranked?: boolean;
}

/** A seat at a table, wherever the table is kept. */
export interface Seat<V, A, Hint = unknown, Review = unknown> {
  /** Tells tables apart on this device. */
  readonly id: string;
  /** The link that brings friends to this table. Null when playing alone. */
  readonly invite: string | null;
  watch(onScreen: (screen: Screen<V>) => void, onLink: (link: Link) => void, onReaction: (seat: number, reaction: Reaction) => void): () => void;
  /** Resolves to an error code, or null once the move has been accepted. */
  send(version: number, action: A): Promise<string | null>;
  /** Moves to another seat before the game. */
  sit(seat: number): Promise<string | null>;
  /** Starts the first game, or the next one when a game is over. */
  start(): Promise<string | null>;
  /** Takes someone out of the lobby. Only the host can. */
  remove(seat: number): Promise<string | null>;
  /** Moves for yourself again, after a bot did it for you. */
  back(): Promise<string | null>;
  /** Shows everyone at the table a reaction. */
  react(reaction: Reaction): void;
  /** A suggested move for this version of the table. Null if the table has moved on. */
  hint(version: number): Promise<Hint | null>;
  /** Mistakes in a finished hand. Rounds count from 1, hands from 0. */
  review(round: number, hand: number): Promise<Review>;
  /** Gives up the seat. */
  leave(): void;
}

/** A seat when it does not matter which game is played. */
export type AnySeat = Seat<unknown, unknown>;

/** Where each seat is drawn, starting with your own and going round. */
export const SIDES: Record<number, readonly ("me" | "right" | "top" | "left")[]> = {
  2: ["me", "top"],
  3: ["me", "right", "left"],
  4: ["me", "right", "top", "left"],
};

/** Why a table could not be opened or joined. */
export class Refused extends Error {
  /** `minutes` is how long someone who left ranked games still has to wait. */
  constructor(readonly code: string, readonly minutes = 0) {
    super(code);
  }
}

export interface Tables {
  /** Friends in a preview are pretend. */
  readonly pretend: boolean;
  /** Plays against bots, or, with a name, opens a table for friends. */
  open(table: NewTable, name?: string): Promise<AnySeat>;
  /** The table whose link was opened, if any. */
  invited(): string | null;
  look(table: string): Promise<Invite>;
  join(table: string, name: string): Promise<AnySeat>;
  /** The seat this device already has: at this table, or else the latest one. */
  resume(table?: string): AnySeat | null;
  /** Makes the address in the browser fit the screen, so that a refresh comes back to it. */
  address(seat: AnySeat | null): void;
}
