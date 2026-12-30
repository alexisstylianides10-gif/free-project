import { type GameModule, type RandomInt, type Result, shuffle } from "@cards/core";
import { decide } from "./bot/decide.ts";
import { type Hint, explain } from "./bot/explain.ts";
import { type Card, DECK, type Rank, type Suit, isCard, isSuit, rankOf, suitOf } from "./cards.ts";
import { HAND, PER_SEVEN, type Spot, TARGET, fits, isSpecial, worth } from "./rules.ts";

export type Options = Record<never, never>;

export type Action =
  /** An ace always names the suit that comes next. */
  | { type: "play"; card: Card; suit?: Suit }
  | { type: "draw" }
  | { type: "pass" }
  | { type: "nextHand" };
export type ErrorCode = "notYourTurn" | "wrongPhase" | "cardNotInHand" | "doesNotFit" | "mustAnswer" | "alreadyDrew" | "nothingToDraw" | "drawFirst";
export type Phase = "playing" | "handOver" | "gameOver";

/** The last thing that happened. Everyone at the table saw it. */
export type Deed =
  | { type: "play"; seat: number; card: Card }
  /** `forced` if it was for a 7. `shuffled` if the pile became a new pack. */
  | { type: "draw"; seat: number; count: number; forced: boolean; shuffled: boolean }
  | { type: "pass"; seat: number };

export interface HandResult {
  /** Who finished. Null if nobody could move any more. */
  out: number | null;
  /** The cards left in each hand, and what they cost. */
  hands: Card[][];
  points: number[];
}

/** A player passed, so nothing in their hand fitted these. */
export interface Lack {
  suit: Suit;
  rank: Rank;
  /** Cards drawn since then, which could be anything. */
  since: number;
}

/** Secret: holds every hand. Send players `viewFor` instead. */
export interface State {
  version: number;
  options: Options;
  phase: Phase;
  dealer: number;
  /** Counts rounds from 1. */
  deal: number;
  turn: number;
  /** Counts turns in this round. Playing again after an 8 or 9 is a new turn. */
  turns: number;
  hands: Card[][];
  deck: Card[];
  /** The last one is on top. */
  pile: Card[];
  /** The suit to follow. */
  suit: Suit;
  due: number;
  /** Whether the player to move has drawn their card for this turn. */
  drew: boolean;
  /** What the player to move has drawn in this turn, for 7s as well. */
  drawn: Card[];
  /** Players in a row who had to pass because nothing was left to draw. */
  stuck: number;
  lacks: (Lack | null)[];
  /** Counts everything done in this round. */
  moves: number;
  last: Deed | null;
  results: HandResult[];
  scores: number[];
  /** The seat with the fewest points at the end of the game. */
  winner: number | null;
}

export interface Legal {
  cards: Card[];
  /** How many cards drawing would bring. Null if drawing is not allowed. */
  draw: number | null;
  pass: boolean;
}

export interface View {
  version: number;
  phase: Phase;
  seat: number;
  dealer: number;
  deal: number;
  turn: number;
  moves: number;
  hand: Card[];
  handSizes: number[];
  deckLeft: number;
  top: Card;
  /** The card under the top one. */
  below: Card | null;
  pileSize: number;
  suit: Suit;
  due: number;
  /** What I have drawn in this turn. Nobody else is told. */
  drawn: Card[];
  last: Deed | null;
  /** What I may do. Null if it is not my turn. */
  legal: Legal | null;
  result: HandResult | null;
  sheet: HandResult[];
  scores: number[];
  winner: number | null;
}

const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
const fail = <C extends string>(code: C): Result<never, C> => ({ ok: false, code });

function dealRound(dealer: number, deal: number, seats: number, random: RandomInt) {
  const deck = shuffle(DECK, random);
  const hands = Array.from({ length: seats }, () => deck.splice(0, HAND));
  // A special card goes back into the pack. The pack is random, so skipping it is the same.
  const [first] = deck.splice(deck.findIndex((c) => !isSpecial(c)), 1) as [Card];
  return {
    phase: "playing" as Phase,
    dealer,
    deal,
    turn: (dealer + 1) % seats,
    turns: 0,
    hands,
    deck,
    pile: [first],
    suit: suitOf(first),
    due: 0,
    drew: false,
    drawn: [] as Card[],
    stuck: 0,
    lacks: hands.map(() => null) as (Lack | null)[],
    moves: 0,
    last: null,
  };
}

const spotOf = (state: State): Spot => ({ top: state.pile.at(-1)!, suit: state.suit, due: state.due });
/** The pack, and the pile under its top card. */
const drawable = ({ deck, pile }: State) => deck.length + pile.length - 1;

function legalFor(state: State): Legal {
  const hand = state.hands[state.turn]!;
  const cards = hand.filter((c) => fits(c, spotOf(state), hand.length));
  const left = drawable(state);
  if (state.due > 0) return { cards, draw: Math.min(state.due, left), pass: false };
  const draw = !state.drew && left > 0;
  return { cards, draw: draw ? 1 : null, pass: !draw };
}

function finishRound(state: State, out: number | null) {
  const points = state.hands.map(worth);
  state.results.push({ out, hands: state.hands, points });
  state.scores = state.scores.map((s, seat) => s + points[seat]!);
  const best = Math.min(...state.scores);
  // Two with the fewest points mean another round.
  if (Math.max(...state.scores) >= TARGET && state.scores.filter((s) => s === best).length === 1) {
    state.winner = state.scores.indexOf(best);
    state.phase = "gameOver";
  } else state.phase = "handOver";
}

function nextTurn(state: State, steps: number) {
  state.turn = (state.turn + steps) % state.hands.length;
  state.turns++;
  state.drew = false;
  state.drawn = [];
}

/** Changes `state`, which `apply` has already copied. */
function perform(state: State, seat: number, action: Action, random: RandomInt): ErrorCode | null {
  const seats = state.hands.length;
  if (action.type === "nextHand") {
    if (state.phase !== "handOver") return "wrongPhase";
    Object.assign(state, dealRound((state.dealer + 1) % seats, state.deal + 1, seats, random));
    return null;
  }
  if (state.phase !== "playing") return "wrongPhase";
  if (state.turn !== seat) return "notYourTurn";
  const hand = state.hands[seat]!;
  const spot = spotOf(state);

  if (action.type === "play") {
    const { card } = action;
    if (!hand.includes(card)) return "cardNotInHand";
    if (!fits(card, spot, hand.length)) return "doesNotFit";
    hand.splice(hand.indexOf(card), 1);
    state.pile.push(card);
    state.suit = action.suit ?? suitOf(card);
    state.stuck = 0;
    state.moves++;
    state.last = { type: "play", seat, card };
    if (hand.length === 0) {
      finishRound(state, seat);
      return null;
    }
    const rank = rankOf(card);
    if (rank === "7") state.due += PER_SEVEN;
    nextTurn(state, rank === "8" ? 0 : rank === "9" ? 2 : 1);
    return null;
  }

  const left = drawable(state);
  if (action.type === "draw") {
    const forced = state.due > 0;
    if (!forced && state.drew) return "alreadyDrew";
    if (!forced && left === 0) return "nothingToDraw";
    const count = Math.min(forced ? state.due : 1, left);
    let shuffled = false;
    for (let i = 0; i < count; i++) {
      if (state.deck.length === 0) {
        state.deck = shuffle(state.pile.splice(0, state.pile.length - 1), random);
        shuffled = true;
      }
      const card = state.deck.pop()!;
      hand.push(card);
      state.drawn.push(card);
    }
    if (forced) state.due = 0;
    else state.drew = true;
    const lack = state.lacks[seat];
    if (lack) lack.since += count;
    state.moves++;
    state.last = { type: "draw", seat, count, forced, shuffled };
    return null;
  }

  if (state.due > 0) return "mustAnswer";
  if (!state.drew && left > 0) return "drawFirst";
  state.stuck = state.drew ? 0 : state.stuck + 1;
  state.lacks[seat] = { suit: spot.suit, rank: rankOf(spot.top), since: 0 };
  state.moves++;
  state.last = { type: "pass", seat };
  if (state.stuck >= seats) finishRound(state, null);
  else nextTurn(state, 1);
  return null;
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

export const agonia: GameModule<State, Action, View, Options, Hint, never> = {
  id: "agonia",
  seats: [4, 2, 3],
  teamOf: (seat) => seat,

  parseOptions: (input) => (input === undefined || (isRecord(input) && Object.keys(input).length === 0) ? ok({}) : fail("badOptions")),

  // Builds a new object each time, so that unexpected fields are never stored.
  parseAction(input) {
    if (!isRecord(input)) return fail("badAction");
    const { type, card, suit } = input;
    if (type === "nextHand" || type === "draw" || type === "pass") return ok({ type });
    if (type !== "play" || !isCard(card)) return fail("badAction");
    if (rankOf(card) !== "A") return ok({ type, card });
    return isSuit(suit) ? ok({ type, card, suit }) : fail("badAction");
  },

  create: (options, random, seats) => ({
    version: 0, options, ...dealRound(random(seats), 1, seats, random), results: [], scores: Array.from({ length: seats }, () => 0), winner: null,
  }),

  apply(state, seat, action, random) {
    // Finished rounds never change, so they are shared instead of copied.
    const next = { ...structuredClone({ ...state, results: [] }), results: [...state.results] };
    const error = perform(next, seat, action, random);
    if (error) return fail(error);
    next.version++;
    return ok(next);
  },

  // Lists every field by hand. Do not spread `state` here: a field added to it
  // later would reach every player.
  viewFor(state, seat) {
    const playing = state.phase === "playing";
    const mine = playing && state.turn === seat;
    return structuredClone({
      version: state.version,
      phase: state.phase,
      seat,
      dealer: state.dealer,
      deal: state.deal,
      turn: state.turn,
      moves: state.moves,
      hand: state.hands[seat]!,
      handSizes: state.hands.map((h) => h.length),
      deckLeft: state.deck.length,
      top: state.pile.at(-1)!,
      below: state.pile.at(-2) ?? null,
      pileSize: state.pile.length,
      suit: state.suit,
      due: state.due,
      drawn: mine ? state.drawn : [],
      last: state.last,
      legal: mine ? legalFor(state) : null,
      result: playing ? null : state.results.at(-1)!,
      sheet: state.results,
      scores: state.scores,
      winner: state.winner,
    });
  },

  outcome: ({ winner, scores }) => (winner === null ? null : { places: scores.map((s) => 1 + scores.filter((other) => other < s).length), scores }),

  toAct: (state) => (state.phase === "playing" ? state.turn : null),

  turnId: ({ deal, turns }) => deal * 10_000 + turns,

  // Special cards need a moment to be read.
  pause: ({ last }) => (last === null ? 1600 : last.type === "pass" ? 600 : last.type === "draw" ? (last.forced ? 1300 : 800) : isSpecial(last.card) ? 1500 : 1000),

  botAction: (state, seat, level, random) => decide(botInput(state, seat), level, random),

  hint: (state, seat, random) => explain(botInput(state, seat), random),

  // Going through a finished round comes with the learning phase.
  review: () => null,
};

/** The only place where secret state is turned into something a bot can read. It adds what a player with a good memory knows. */
export const botInput = (state: State, seat: number) => structuredClone({ view: agonia.viewFor(state, seat), pile: state.pile, lacks: state.lacks });
export type BotInput = ReturnType<typeof botInput>;
