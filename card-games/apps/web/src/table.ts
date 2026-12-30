import type { BotLevel } from "@cards/core";

/** What a table shows one player. `V` is the game's own view. */
export interface Screen<V> {
  seat: number;
  seated: number;
  bots: (BotLevel | null)[];
  view: V | null;
}

export type Link = "live" | "lost" | "elsewhere" | "gone";

export interface NewTable {
  game: string;
  bots: BotLevel;
  options: Record<string, unknown>;
}

/** A seat at a table, wherever the table is kept. */
export interface Seat<V, A> {
  watch(onScreen: (screen: Screen<V>) => void, onLink: (link: Link) => void): () => void;
  /** Resolves to an error code, or null once the move has been accepted. */
  send(version: number, action: A): Promise<string | null>;
  leave(): void;
}

export interface Tables<V, A> {
  open(table: NewTable): Promise<Seat<V, A>>;
  /** The game this device was in the middle of, if any. */
  resume(): Seat<V, A> | null;
}
