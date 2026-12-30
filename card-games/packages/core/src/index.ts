/** Returns an integer from 0 up to, but not including, `max`. */
export type RandomInt = (max: number) => number;

export type Result<T, Code extends string = string> = { ok: true; value: T } | { ok: false; code: Code };

export const BOT_LEVELS = ["easy", "medium", "hard"] as const;
export type BotLevel = (typeof BOT_LEVELS)[number];

/** Ready-made things to say to friends. There is no free text, so there is nothing to moderate. */
export const REACTIONS = ["bravo", "hurry", "ouch", "lucky", "haha", "goodGame"] as const;
export type Reaction = (typeof REACTIONS)[number];

/** Seconds to make a move while others are waiting. 0 means no limit. */
export const CLOCKS = [0, 30, 60, 120] as const;
export type Clock = (typeof CLOCKS)[number];

/** How a finished game ended, by seat. */
export interface Outcome {
  /** 1 is the winner. Partners share a place, and so do players who tie. */
  places: number[];
  /** The final score. Partners have the same one. */
  scores: number[];
}

/**
 * What every game must provide. The server only talks to this interface, so a
 * new game is a new module and not a change to the server.
 *
 * State is plain JSON and is secret: it holds every hand. Only `viewFor` output
 * may leave the server.
 */
export interface GameModule<State extends { version: number }, Action, View, Options, Hint = unknown, Review = unknown> {
  readonly id: string;
  /** How many can play. The first is the usual number. */
  readonly seats: readonly number[];
  /** Which side a seat is on. Players on the same side are partners. */
  teamOf(seat: number, seats: number): number;
  /** Fills in defaults. Rejects anything that is not a valid setting. */
  parseOptions(input: unknown): Result<Options>;
  /** Turns untrusted input into an action, or rejects it. Does not check legality. */
  parseAction(input: unknown): Result<Action>;
  create(options: Options, random: RandomInt, seats: number): State;
  /** Never changes the state it is given. An illegal action returns a code. */
  apply(state: State, seat: number, action: Action, random: RandomInt): Result<State>;
  /** Everything the player in `seat` is allowed to know, and nothing else. */
  viewFor(state: State, seat: number): View;
  /** Whose move the game is waiting for. Null if it waits for anyone, or is over. */
  toAct(state: State): number | null;
  /** Different for every turn. The clock runs for a whole turn, however many moves it takes. */
  turnId(state: State): number;
  /** Null until the whole game is over. */
  outcome(state: State): Outcome | null;
  /** Milliseconds people need to take in the last move before the next one. */
  pause(state: State): number;
  /** Chooses a move for `seat` from only what a player there would know. */
  botAction(state: State, seat: number, level: BotLevel, random: RandomInt): Action | null;
  /** Suggests a move and says why, from only what this player knows. Null if it is not their turn. */
  hint(state: State, seat: number, random: RandomInt): Hint | null;
  /** Looks back at how `seat` played a finished hand. Null if there is no such hand. */
  review(state: State, seat: number, hand: number): Review | null;
}

/** Fisher-Yates. Returns a new array. */
export function shuffle<T>(items: readonly T[], random: RandomInt): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Unpredictable numbers for real games. */
export const cryptoRandom: RandomInt = (max) => {
  const limit = Math.floor(2 ** 32 / max) * max;
  const buffer = new Uint32Array(1);
  do crypto.getRandomValues(buffer);
  while (buffer[0]! >= limit);
  return buffer[0]! % max;
};

/** Repeatable numbers for tests and replays. Never use this for real games. */
export function seededRandom(seed: number): RandomInt {
  let a = seed >>> 0;
  return (max) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * max);
  };
}
export * from "./faces.ts";
