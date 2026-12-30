import { type GameModule, type RandomInt, type Result, shuffle } from "@cards/core";
import { decide } from "./bot/decide.ts";
import { type Hint, explain } from "./bot/explain.ts";
import { type Card, DECK, type Suit, isCard, isSuit } from "./cards.ts";
import { COSTLY, HANDS, type Kind, type Limit, type Play, SEATS, TRICKS, choices, isCostly, trickPoints, winnerOf } from "./rules.ts";

export type Options = Record<never, never>;
export type Action = { type: "trumps"; suit: Suit } | { type: "play"; card: Card } | { type: "nextHand" };
export type ErrorCode = "notYourTurn" | "wrongPhase" | "cardNotInHand" | "cardNotAllowed";
export type Phase = "trumps" | "playing" | "handOver" | "gameOver";

export interface HandResult {
  kind: Kind;
  trump: Suit | null;
  /** By seat. */
  points: number[];
}

/** Secret: holds every hand. Send players `viewFor` instead. */
export interface State {
  version: number;
  options: Options;
  phase: Phase;
  dealer: number;
  /** From 1 to 10. */
  deal: number;
  turn: number;
  hands: Card[][];
  trump: Suit | null;
  trick: Play[];
  /** All finished tricks of this hand. */
  tricks: Play[][];
  /** So far in this hand, by seat. */
  points: number[];
  results: HandResult[];
  scores: number[];
}

export type Legal = { phase: "trumps" } | { phase: "playing"; cards: Card[]; limit: Limit | null };

export interface View {
  version: number;
  phase: Phase;
  seat: number;
  dealer: number;
  deal: number;
  kind: Kind;
  turn: number;
  hand: Card[];
  handSizes: number[];
  trump: Suit | null;
  trick: Play[];
  lastTrick: Play[] | null;
  tricksWon: number[];
  /** Cards that cost points in this hand, by who took them. */
  taken: Card[][];
  points: number[];
  legal: Legal | null;
  sheet: HandResult[];
  /** The hand that has just ended. */
  result: HandResult | null;
  scores: number[];
  /** By seat, once the game is over. 1 is the winner. */
  winner: number[] | null;
}

const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
const fail = <C extends string>(code: C): Result<never, C> => ({ ok: false, code });

export const kindOf = (deal: number) => HANDS[deal - 1]!;
export const nextSeat = (seat: number) => (seat + 1) % SEATS;

function dealHand(dealer: number, deal: number, random: RandomInt) {
  const deck = shuffle(DECK, random);
  return {
    phase: (kindOf(deal) === "trumps" ? "trumps" : "playing") as Phase,
    dealer,
    deal,
    turn: nextSeat(dealer),
    hands: Array.from({ length: SEATS }, () => deck.splice(0, TRICKS)),
    trump: null,
    trick: [],
    tricks: [],
    points: Array<number>(SEATS).fill(0),
  };
}

const placesOf = (scores: readonly number[]) => scores.map((s) => 1 + scores.filter((o) => o > s).length);

function finishTrick(state: State) {
  const kind = kindOf(state.deal);
  const { seat } = winnerOf(state.trick, state.trump);
  state.tricks.push(state.trick);
  state.points[seat]! += trickPoints(state.trick, kind, state.tricks.length);
  state.trick = [];
  state.turn = seat;
  const costly = state.tricks.flat().filter((p) => isCostly(p.card, kind)).length;
  if (state.tricks.length < TRICKS && !(COSTLY[kind] > 0 && costly === COSTLY[kind])) return;
  state.results.push({ kind, trump: state.trump, points: state.points });
  state.scores = state.scores.map((s, seat) => s + state.points[seat]!);
  state.phase = state.deal === HANDS.length ? "gameOver" : "handOver";
}

function legalFor(state: State, seat: number): Legal | null {
  if (state.turn !== seat) return null;
  if (state.phase === "trumps") return { phase: "trumps" };
  if (state.phase !== "playing") return null;
  return { phase: "playing", ...choices(state.hands[seat]!, state.trick, kindOf(state.deal), state.trump) };
}

/** Changes `state`, which `apply` has already copied. */
function perform(state: State, seat: number, action: Action, random: RandomInt): ErrorCode | null {
  if (action.type === "nextHand") {
    if (state.phase !== "handOver") return "wrongPhase";
    Object.assign(state, dealHand(nextSeat(state.dealer), state.deal + 1, random));
    return null;
  }
  if (state.phase !== (action.type === "trumps" ? "trumps" : "playing")) return "wrongPhase";
  if (state.turn !== seat) return "notYourTurn";
  if (action.type === "trumps") {
    state.trump = action.suit;
    state.phase = "playing";
    return null;
  }
  const hand = state.hands[seat]!;
  if (!hand.includes(action.card)) return "cardNotInHand";
  if (!choices(hand, state.trick, kindOf(state.deal), state.trump).cards.includes(action.card)) return "cardNotAllowed";
  hand.splice(hand.indexOf(action.card), 1);
  state.trick.push({ seat, card: action.card });
  state.turn = nextSeat(seat);
  if (state.trick.length === SEATS) finishTrick(state);
  return null;
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

export const king: GameModule<State, Action, View, Options, Hint, never> = {
  id: "king",
  seats: [SEATS],
  teamOf: (seat) => seat,

  parseOptions: (input) => (input === undefined || (isRecord(input) && Object.keys(input).length === 0) ? ok({}) : fail("badOptions")),

  // Builds a new object each time, so that unexpected fields are never stored.
  parseAction(input) {
    if (!isRecord(input)) return fail("badAction");
    if (input.type === "nextHand") return ok({ type: "nextHand" });
    if (input.type === "trumps" && isSuit(input.suit)) return ok({ type: "trumps", suit: input.suit });
    if (input.type === "play" && isCard(input.card)) return ok({ type: "play", card: input.card });
    return fail("badAction");
  },

  create: (options, random) => ({ version: 0, options, ...dealHand(random(SEATS), 1, random), results: [], scores: Array<number>(SEATS).fill(0) }),

  apply(state, seat, action, random) {
    // Finished hands never change, so they are shared instead of copied.
    const next = { ...structuredClone({ ...state, results: [] }), results: [...state.results] };
    const error = perform(next, seat, action, random);
    if (error) return fail(error);
    next.version++;
    return ok(next);
  },

  // Lists every field by hand. Do not spread `state` here: a field added to it
  // later would reach every player.
  viewFor(state, seat) {
    const kind = kindOf(state.deal);
    const over = state.phase === "handOver" || state.phase === "gameOver";
    const won = (s: number) => state.tricks.filter((t) => winnerOf(t, state.trump).seat === s);
    return structuredClone({
      version: state.version,
      phase: state.phase,
      seat,
      dealer: state.dealer,
      deal: state.deal,
      kind,
      turn: state.turn,
      hand: state.hands[seat]!,
      handSizes: state.hands.map((h) => h.length),
      trump: state.trump,
      trick: state.trick,
      lastTrick: state.tricks.at(-1) ?? null,
      tricksWon: state.hands.map((_, s) => won(s).length),
      taken: state.hands.map((_, s) => won(s).flat().map((p) => p.card).filter((c) => isCostly(c, kind))),
      points: state.points,
      legal: legalFor(state, seat),
      sheet: state.results,
      result: over ? state.results.at(-1)! : null,
      scores: state.scores,
      winner: state.phase === "gameOver" ? placesOf(state.scores) : null,
    });
  },

  outcome: ({ phase, scores }) => (phase === "gameOver" ? { places: placesOf(scores), scores } : null),

  toAct: (state) => (state.phase === "handOver" || state.phase === "gameOver" ? null : state.turn),

  // Choosing trumps and leading are one turn.
  turnId: ({ deal, tricks, trick }) => deal * 100 + tricks.length * SEATS + trick.length,

  // A finished trick stays on the table for a moment, and a new hand is announced.
  pause: ({ trick, tricks }) => (trick.length > 0 ? 700 : tricks.length > 0 ? 2100 : 2400),

  botAction: (state, seat, level, random) => decide(botInput(state, seat), level, random),

  hint: (state, seat, random) => explain(botInput(state, seat), random),

  // Going through a finished hand comes with the learning phase.
  review: () => null,
};

/** The only place where secret state is turned into something a bot can read. Finished tricks were seen by all. */
export const botInput = (state: State, seat: number) => ({ view: king.viewFor(state, seat), tricks: structuredClone(state.tricks) });
export type BotInput = ReturnType<typeof botInput>;
