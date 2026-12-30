/** Returns an integer from 0 up to, but not including, `max`. */
export type RandomInt = (max: number) => number;

export type Result<T, Code extends string = string> = { ok: true; value: T } | { ok: false; code: Code };

/**
 * What every game must provide. The server only talks to this interface, so a
 * new game (Biriba, later) is a new module and not a change to the server.
 *
 * State is plain JSON and is secret: it holds every hand. Only `viewFor` output
 * may leave the server.
 */
export interface GameModule<State extends { version: number }, Action, View, Options> {
  readonly id: string;
  readonly seats: number;
  /** Fills in defaults. Rejects anything that is not a valid setting. */
  parseOptions(input: unknown): Result<Options>;
  /** Turns untrusted input into an action, or rejects it. Does not check legality. */
  parseAction(input: unknown): Result<Action>;
  create(options: Options, random: RandomInt): State;
  /** Never changes the state it is given. An illegal action returns a code. */
  apply(state: State, seat: number, action: Action, random: RandomInt): Result<State>;
  /** Everything the player in `seat` is allowed to know, and nothing else. */
  viewFor(state: State, seat: number): View;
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
