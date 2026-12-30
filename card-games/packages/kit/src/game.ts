import { type BotLevel, type GameModule, type RandomInt, type Result, shuffle } from "@cards/core";
import { type Card, type Suit, UNKNOWN, isCard, suitOf } from "./cards.ts";

/** One line of the score sheet, by side. */
export interface Row {
  key: string;
  values: number[];
}
export interface HandResult {
  /** What the hand changed in the scores, by side. */
  gains: number[];
  rows: Row[];
  /** Something to say about the hand, and the side it is about. */
  note: { key: string; side?: number; n?: number } | null;
}

/** Every state has these. It is secret: it holds every hand. */
export interface BaseState<O> {
  version: number;
  options: O;
  /** "handOver", "gameOver", or a phase of the game itself. */
  phase: string;
  seats: number;
  dealer: number;
  /** From 1. */
  deal: number;
  turn: number;
  hands: Card[][];
  /** By side. */
  scores: number[];
  results: HandResult[];
}
export type Base<O> = Pick<BaseState<O>, "options" | "seats" | "dealer" | "deal" | "scores" | "results">;

/** What every player is sent, next to what a game adds. */
export interface BaseView<A> {
  version: number;
  phase: string;
  seat: number;
  seats: number;
  dealer: number;
  deal: number;
  turn: number;
  hand: Card[];
  handSizes: number[];
  scores: number[];
  sheet: HandResult[];
  /** The hand that has just ended. */
  result: HandResult | null;
  /** Everything this player may do now. Empty when it is not their turn. */
  moves: A[];
  /** By side, once the game is over. 1 is the winner. */
  winner: number[] | null;
}

/** Cards that a player cannot see. */
export interface Slot {
  cards: Card[];
  /** Cards that this player knows to be among them. */
  known?: Card[];
  /** Suits that cannot be among them. */
  no?: readonly Suit[];
  /** A rank that must be among them. */
  needs?: string;
}

export interface Why {
  key: string;
  n?: number;
  card?: Card;
  suit?: string;
}
export interface Hint<A> {
  action: A;
  why: Why;
}

/** The rules of one game. The rest, from checking moves to the bots, is done here once for all. */
export interface Rules<S extends BaseState<O>, A extends { type: string }, V extends object, O> {
  id: string;
  seats: readonly number[];
  teamOf(seat: number, seats: number): number;
  /** Allowed values of each setting. The first is the usual one. */
  options: { [K in keyof O]: readonly O[K][] };
  /** Builds an action out of untrusted input, or returns null. */
  parse(input: Record<string, unknown>): A | null;
  /** Deals a new hand. `before` is the state at the end of the last one. */
  deal(base: Base<O>, random: RandomInt, before?: S): S;
  /** Everything the player to move may do. */
  legal(state: S): A[];
  /** Carries out a move that has been checked. Changes `state`. */
  perform(state: S, action: A, random: RandomInt): void;
  /** What `seat` cannot see, as the very lists in `state`. */
  hidden(state: S, seat: number): Slot[];
  /** What a player sees besides the usual. Must list every field by hand. */
  view(state: S, seat: number): V;
  /** The move of a sensible player. Sees a state in which hidden cards are UNKNOWN, or imagined ones. */
  simple(state: S, random: RandomInt): A;
  /** A quicker move for playing out imagined hands. The simple one if left out. */
  quick?(state: S, random: RandomInt): A;
  /** Moves worth thinking about. All of them if left out. */
  candidates?(state: S): A[];
  /** For games where playing out imagined hands is no use. */
  think?(state: S, level: BotLevel, random: RandomInt): A;
  /** How many deals the hard bot imagines. */
  deals?: number;
  why(state: S, action: A): Why;
  /** The lowest score wins. */
  lowWins?: boolean;
  /** Different for every turn within a hand. */
  step(state: S): number;
  pause?(state: S): number;
}

const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
const fail = <C extends string>(code: C): Result<never, C> => ({ ok: false, code });
const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** For plain JSON, and much quicker than structuredClone. */
function copy<T>(x: T): T {
  if (Array.isArray(x)) return x.map(copy) as T;
  if (typeof x !== "object" || x === null) return x;
  const out: Record<string, unknown> = {};
  for (const key in x) out[key] = copy(x[key]);
  return out as T;
}
/** Finished hands never change, so they are shared instead of copied. */
const copyState = <O, S extends BaseState<O>>(state: S): S => {
  const { results, ...rest } = state;
  return { ...copy(rest), results: [...results] } as unknown as S;
};

export const isOver = ({ phase }: { phase: string }) => phase === "handOver" || phase === "gameOver";
export const sidesOf = (teamOf: (seat: number, seats: number) => number, seats: number) => 1 + Math.max(...Array.from({ length: seats }, (_, s) => teamOf(s, seats)));
export const placesOf = (scores: readonly number[], lowWins = false) => scores.map((s) => 1 + scores.filter((o) => (lowWins ? o < s : o > s)).length);
export const alone = (seat: number) => seat;
export const pairs = (seat: number) => seat % 2;
/** Play runs counter-clockwise, so the next seat is the player on the right. */
export const after = (seat: number, seats: number, steps = 1) => (seat + steps) % seats;

/** Closes a hand. The game goes on unless `over`. */
export function finish<O>(state: BaseState<O>, result: HandResult, over: (scores: number[]) => boolean) {
  state.results.push(result);
  state.scores = state.scores.map((s, i) => s + result.gains[i]!);
  state.phase = over(state.scores) ? "gameOver" : "handOver";
}
/** Someone has reached the target and is ahead of everyone else. */
export const reached = (target: number) => (scores: number[]) => {
  const best = Math.max(...scores);
  return best >= target && scores.filter((s) => s === best).length === 1;
};

/** A state as one player knows it, and the cards that are somewhere out of sight. */
export interface Known<S> {
  state: S;
  pool: Card[];
}

export function hide<S extends BaseState<O>, A extends { type: string }, V extends object, O>(rules: Rules<S, A, V, O>, state: S, seat: number): Known<S> {
  const seen = copyState<O, S>(state);
  const pool: Card[] = [];
  for (const { cards, known = [] } of rules.hidden(seen, seat)) {
    const left = [...known];
    const show = cards.filter((c) => {
      const at = left.indexOf(c);
      if (at !== -1) left.splice(at, 1);
      else pool.push(c);
      return at !== -1;
    });
    cards.splice(0, cards.length, ...show.sort(), ...Array<Card>(cards.length - show.length).fill(UNKNOWN));
  }
  return { state: seen, pool: pool.sort() };
}

/** Puts the unseen cards where they could be. Follows what is known as far as it can. */
export function imagine<S extends BaseState<O>, A extends { type: string }, V extends object, O>(rules: Rules<S, A, V, O>, { state, pool }: Known<S>, seat: number, random: RandomInt): S {
  const out = copyState<O, S>(state);
  const slots = rules.hidden(out, seat).filter((s) => s.cards.includes(UNKNOWN));
  const may = slots.map((s) => new Set((["S", "H", "D", "C"] as Suit[]).filter((x) => !s.no?.includes(x))));
  for (let attempt = 0; ; attempt++) {
    const room = slots.map((s) => s.cards.filter((c) => c === UNKNOWN).length);
    const given: Card[][] = slots.map(() => []);
    const homes = shuffle(pool, random).map((card) => ({ card, to: slots.flatMap((_, i) => (attempt > 12 || card === "XX" || may[i]!.has(suitOf(card)) ? [i] : [])) }));
    if (slots.some((s) => s.no?.length)) homes.sort((a, b) => a.to.length - b.to.length);
    const placed = homes.every(({ card, to }) => {
      let pick = to.reduce((sum, i) => sum + room[i]!, 0);
      if (pick === 0) return false;
      pick = random(pick);
      const home = to.find((i) => (pick -= room[i]!) < 0)!;
      room[home]!--;
      given[home]!.push(card);
      return true;
    });
    if (!placed) continue;
    slots.forEach((slot, i) => {
      if (!slot.needs || slot.cards.some((c) => c[0] === slot.needs) || given[i]!.some((c) => c[0] === slot.needs) || given[i]!.length === 0) return;
      const from = given.find((cards, j) => j !== i && slots[j]!.needs !== slot.needs && cards.some((c) => c[0] === slot.needs));
      if (!from) return;
      const at = from.findIndex((c) => c[0] === slot.needs);
      [from[at], given[i]![0]] = [given[i]![0]!, from[at]!];
    });
    slots.forEach((s, i) => s.cards.forEach((c, j) => c === UNKNOWN && (s.cards[j] = given[i]!.pop()!)));
    return out;
  }
}

/** What each move is worth to the player to move, best first, from playing out the same imagined hands. */
export function weigh<S extends BaseState<O>, A extends { type: string }, V extends object, O>(rules: Rules<S, A, V, O>, known: Known<S>, moves: readonly A[], deals: number, random: RandomInt) {
  const seat = known.state.turn;
  const side = rules.teamOf(seat, known.state.seats);
  const worths = moves.map((): number[] => []);
  for (let d = 0; d < deals; d++) {
    const table = imagine(rules, known, seat, random);
    moves.forEach((move, i) => {
      const state = copyState<O, S>(table);
      const hands = state.results.length;
      rules.perform(state, move, random);
      while (state.results.length === hands && !isOver(state) && state.deal === table.deal) rules.perform(state, (rules.quick ?? rules.simple)(state, random), random);
      // A hand that everybody passed is dealt again, and is worth nothing.
      const gains = state.results[hands]?.gains;
      if (!gains) return void worths[i]!.push(0);
      const others = gains.filter((_, s) => s !== side);
      const ahead = gains[side]! - others.reduce((a, b) => a + b, 0) / others.length;
      worths[i]!.push(rules.lowWins ? -ahead : ahead);
    });
  }
  return moves.map((action, i) => ({ action, worths: worths[i]!, worth: worths[i]!.reduce((a, b) => a + b, 0) / deals })).sort((a, b) => b.worth - a.worth);
}

/**
 * The best move from playing out imagined hands. It gives up the simple move
 * only for one that is better by more than chance would explain.
 */
export function best<S extends BaseState<O>, A extends { type: string }, V extends object, O>(rules: Rules<S, A, V, O>, known: Known<S>, moves: readonly A[], deals: number, random: RandomInt): A {
  const usual = rules.simple(known.state, random);
  const list = moves.some((m) => same(m, usual)) ? moves : [usual, ...moves];
  const found = weigh(rules, known, list, deals, random);
  const plain = found.find((f) => same(f.action, usual))!;
  for (const { action, worths, worth } of found) {
    if (action === plain.action) break;
    const lead = worth - plain.worth;
    const spread = worths.reduce((sum, w, i) => sum + (w - plain.worths[i]! - lead) ** 2, 0);
    if (lead > Math.sqrt(spread) / deals) return action;
  }
  return plain.action;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export type Module<S extends BaseState<O>, A extends { type: string }, V extends object, O> = GameModule<S, A | { type: "nextHand" }, BaseView<A> & V, O, Hint<A>, never> & { rules: Rules<S, A, V, O> };

export function makeGame<S extends BaseState<O>, A extends { type: string }, V extends object, O>(rules: Rules<S, A, V, O>): Module<S, A, V, O> {
  const { teamOf } = rules;
  const DEALS = rules.deals ?? 30;
  const candidates = (state: S) => rules.candidates?.(state) ?? rules.legal(state);
  return {
    rules,
    id: rules.id,
    seats: rules.seats,
    teamOf,

    parseOptions(input) {
      if (input !== undefined && !isRecord(input)) return fail("badOptions");
      const given = input ?? {};
      const out: Record<string, unknown> = {};
      for (const key in rules.options) {
        const values: readonly unknown[] = rules.options[key];
        const value = given[key] === undefined ? values[0] : given[key];
        if (!values.includes(value)) return fail("badOptions");
        out[key] = value;
      }
      return Object.keys(given).every((k) => k in out) ? ok(out as O) : fail("badOptions");
    },

    parseAction(input) {
      if (!isRecord(input)) return fail("badAction");
      if (input.type === "nextHand") return ok({ type: "nextHand" });
      const action = rules.parse(input);
      return action ? ok(action) : fail("badAction");
    },

    create(options, random, seats) {
      const scores = Array<number>(sidesOf(teamOf, seats)).fill(0);
      return rules.deal({ options, seats, dealer: random(seats), deal: 1, scores, results: [] }, random);
    },

    apply(state, seat, action, random) {
      if (action.type === "nextHand") {
        if (state.phase !== "handOver") return fail("wrongPhase");
        const { options, seats, scores, results, deal } = state;
        const next = rules.deal({ options, seats, scores: [...scores], results: [...results], dealer: after(state.dealer, seats), deal: deal + 1 }, random, state);
        return ok({ ...next, version: state.version + 1 });
      }
      if (isOver(state)) return fail("wrongPhase");
      if (state.turn !== seat) return fail("notYourTurn");
      if (!rules.legal(state).some((m) => same(m, action))) return fail("notAllowed");
      const next = copyState<O, S>(state);
      rules.perform(next, action as A, random);
      next.version = state.version + 1;
      return ok(next);
    },

    // Lists every field by hand. Do not spread `state` here: a field added to it
    // later would reach every player.
    viewFor(state, seat) {
      const over = isOver(state);
      return copy({
        version: state.version,
        phase: state.phase,
        seat,
        seats: state.seats,
        dealer: state.dealer,
        deal: state.deal,
        turn: state.turn,
        hand: state.hands[seat]!,
        handSizes: state.hands.map((h) => h.length),
        scores: state.scores,
        sheet: state.results,
        result: over ? state.results.at(-1)! : null,
        moves: !over && state.turn === seat ? rules.legal(state) : [],
        winner: state.phase === "gameOver" ? placesOf(state.scores, rules.lowWins) : null,
        ...rules.view(state, seat),
      });
    },

    outcome(state) {
      if (state.phase !== "gameOver") return null;
      const places = placesOf(state.scores, rules.lowWins);
      const sides = state.hands.map((_, s) => teamOf(s, state.seats));
      return { places: sides.map((s) => places[s]!), scores: sides.map((s) => state.scores[s]!) };
    },

    toAct: (state) => (isOver(state) ? null : state.turn),
    turnId: (state) => state.deal * 10_000 + rules.step(state),
    pause: (state) => rules.pause?.(state) ?? 1100,

    // Bots and hints start from what the player knows, so they cannot use anything else.
    botAction(state, seat, level, random) {
      if (isOver(state) || state.turn !== seat) return null;
      const known = hide(rules, state, seat);
      if (rules.think) return rules.think(known.state, level, random);
      const moves = candidates(known.state);
      if (moves.length === 1) return moves[0]!;
      if (level !== "hard") {
        const usual = rules.simple(known.state, random);
        // A slip is a poor choice of the same kind, not a wild gamble.
        const slips = moves.filter((m) => m.type === usual.type);
        return level === "easy" && slips.length > 0 && random(100) < 35 ? slips[random(slips.length)]! : usual;
      }
      return best(rules, known, moves, DEALS, random);
    },

    hint(state, seat, random) {
      if (isOver(state) || state.turn !== seat) return null;
      const known = hide(rules, state, seat);
      const moves = candidates(known.state);
      if (moves.length === 1) return { action: moves[0]!, why: { key: "only" } };
      const action = rules.think ? rules.think(known.state, "hard", random) : best(rules, known, moves, DEALS * 2, random);
      return { action, why: rules.why(known.state, action) };
    },

    // Going through a finished hand comes with the learning phase.
    review: () => null,
  };
}

/** The cards of an action from untrusted input, sorted, or null. */
export const cardList = (x: unknown): Card[] | null => (Array.isArray(x) && x.length > 0 && x.length <= 14 && x.every(isCard) ? [...(x as Card[])].sort() : null);
