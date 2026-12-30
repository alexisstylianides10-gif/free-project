import type { BotLevel, Reaction } from "@cards/core";

export type Player = { kind: "free" } | { kind: "bot" } | { kind: "person"; name: string; host: boolean; here: boolean };

/** What a table shows one player. `V` is the game's own view. */
export interface Screen<V> {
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
  /** Null until the first game starts. */
  view: V | null;
}

export type Link = "live" | "lost" | "elsewhere" | "gone";

export interface NewTable {
  game: string;
  bots: BotLevel;
  options: Record<string, unknown>;
}

export interface Invite {
  names: string[];
  started: boolean;
  full: boolean;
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
  /** Shows everyone at the table a reaction. */
  react(reaction: Reaction): void;
  /** A suggested move for this version of the table. Null if the table has moved on. */
  hint(version: number): Promise<Hint | null>;
  /** Mistakes in a finished hand. Rounds count from 1, hands from 0. */
  review(round: number, hand: number): Promise<Review>;
  /** Gives up the seat. */
  leave(): void;
}

/** Why a table could not be opened or joined. */
export class Refused extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export interface Tables<V, A, Hint = unknown, Review = unknown> {
  /** Friends in a preview are pretend. */
  readonly pretend: boolean;
  /** Plays against bots, or, with a name, opens a table for friends. */
  open(table: NewTable, name?: string): Promise<Seat<V, A, Hint, Review>>;
  /** The table whose link was opened, if any. */
  invited(): string | null;
  look(table: string): Promise<Invite>;
  join(table: string, name: string): Promise<Seat<V, A, Hint, Review>>;
  /** The seat this device already has: at this table, or else the latest one. */
  resume(table?: string): Seat<V, A, Hint, Review> | null;
  /** Makes the address in the browser fit the screen, so that a refresh comes back to it. */
  address(seat: Seat<V, A, Hint, Review> | null): void;
}
