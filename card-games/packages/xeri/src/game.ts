import { type GameModule, type RandomInt, type Result, shuffle } from "@cards/core";
import { decide } from "./bot/decide.ts";
import { type Hint, explain } from "./bot/explain.ts";
import { type Card, DECK, isCard } from "./cards.ts";
import { HAND, TARGET, type TeamScore, mustRedeal, scoreRound, takes, xeriPoints } from "./rules.ts";

export type Options = Record<never, never>;
export type Team = 0 | 1;
export const teamOf = (seat: number) => (seat % 2) as Team;

export type Action = { type: "play"; card: Card } | { type: "nextHand" };
export type ErrorCode = "notYourTurn" | "wrongPhase" | "cardNotInHand";
export type Phase = "playing" | "handOver" | "gameOver";

export interface Play {
  seat: number;
  card: Card;
}
/** The last card played, and what it did. */
export interface Deed extends Play {
  /** The card it was played on. */
  on: Card | null;
  /** How many cards it took, itself included. 0 if it stayed on the table. */
  took: number;
  /** Extra points for a xeri. */
  xeri: number;
}
export interface HandResult {
  sheet: [TeamScore, TeamScore];
  /** Cards left on the table at the end, and the side that got them. */
  left: { count: number; team: Team } | null;
}

/** Secret: holds every hand. Send players `viewFor` instead. */
export interface State {
  version: number;
  options: Options;
  phase: Phase;
  dealer: number;
  /** Counts rounds from 1. A round goes through the whole pack. */
  deal: number;
  turn: number;
  hands: Card[][];
  deck: Card[];
  opening: Card[];
  /** The last one is on top. */
  pile: Card[];
  /** Every card played in this round. */
  plays: Play[];
  last: Deed | null;
  taken: [Card[], Card[]];
  /** The points of each xeri, by side. */
  xeris: [number[], number[]];
  lastTaker: Team | null;
  results: HandResult[];
  scores: [number, number];
  winner: Team | null;
}

export interface View {
  version: number;
  phase: Phase;
  seat: number;
  dealer: number;
  deal: number;
  /** Which six cards of the round these are, from 1. */
  batch: number;
  turn: number;
  hand: Card[];
  handSizes: number[];
  deckLeft: number;
  /** The first four cards, until somebody plays. After that people must remember them. */
  opening: Card[] | null;
  top: Card | null;
  pileSize: number;
  /** Cards played in this round. */
  played: number;
  last: Deed | null;
  /** How many cards each side has taken. What they are must be remembered. */
  taken: [number, number];
  xeris: [number[], number[]];
  /** What I may play. Null if it is not my turn. */
  legal: Card[] | null;
  result: HandResult | null;
  sheet: HandResult[];
  scores: [number, number];
  winner: Team | null;
}

const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
const fail = <C extends string>(code: C): Result<never, C> => ({ ok: false, code });

function dealRound(dealer: number, deal: number, seats: number, random: RandomInt) {
  let deck: Card[];
  do deck = shuffle(DECK, random);
  while (mustRedeal(deck));
  const opening = deck.splice(0, 4);
  return {
    phase: "playing" as Phase,
    dealer,
    deal,
    turn: (dealer + 1) % seats,
    hands: Array.from({ length: seats }, () => deck.splice(0, HAND)),
    deck,
    opening,
    pile: [...opening],
    plays: [] as Play[],
    last: null,
    taken: [[], []] as [Card[], Card[]],
    xeris: [[], []] as [number[], number[]],
    lastTaker: null,
  };
}

const sum = (numbers: readonly number[]) => numbers.reduce((a, b) => a + b, 0);

function finishRound(state: State) {
  const { lastTaker, pile } = state;
  const left = pile.length > 0 && lastTaker !== null ? { count: pile.length, team: lastTaker } : null;
  if (left) {
    state.taken[left.team].push(...pile);
    state.pile = [];
  }
  const sheet = scoreRound(state.taken, [sum(state.xeris[0]), sum(state.xeris[1])]);
  state.results.push({ sheet, left });
  const scores = state.scores.map((s, team) => s + sheet[team as Team].total) as [number, number];
  state.scores = scores;
  // Equal scores mean another round.
  if (Math.max(...scores) >= TARGET && scores[0] !== scores[1]) {
    state.winner = scores[0] > scores[1] ? 0 : 1;
    state.phase = "gameOver";
  } else state.phase = "handOver";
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
  const { card } = action;
  const hand = state.hands[seat]!;
  if (!hand.includes(card)) return "cardNotInHand";
  hand.splice(hand.indexOf(card), 1);
  state.plays.push({ seat, card });

  const on = state.pile.at(-1) ?? null;
  const xeri = xeriPoints(card, state.pile);
  state.pile.push(card);
  let took = 0;
  if (takes(card, on)) {
    const team = teamOf(seat);
    took = state.pile.length;
    state.taken[team].push(...state.pile);
    if (xeri > 0) state.xeris[team].push(xeri);
    state.pile = [];
    state.lastTaker = team;
  }
  state.last = { seat, card, on, took, xeri };
  state.turn = (seat + 1) % seats;
  if (state.hands.some((h) => h.length > 0)) return null;
  if (state.deck.length > 0) state.hands = state.hands.map(() => state.deck.splice(0, HAND));
  else finishRound(state);
  return null;
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const batchOf = (state: State) => Math.floor(state.plays.length / (state.hands.length * HAND)) + 1;

export const xeri: GameModule<State, Action, View, Options, Hint, never> = {
  id: "xeri",
  seats: [2, 4],
  teamOf,

  parseOptions: (input) => (input === undefined || (isRecord(input) && Object.keys(input).length === 0) ? ok({}) : fail("badOptions")),

  // Builds a new object each time, so that unexpected fields are never stored.
  parseAction(input) {
    if (!isRecord(input)) return fail("badAction");
    if (input.type === "nextHand") return ok({ type: "nextHand" });
    if (input.type === "play" && isCard(input.card)) return ok({ type: "play", card: input.card });
    return fail("badAction");
  },

  create: (options, random, seats) => ({ version: 0, options, ...dealRound(random(seats), 1, seats, random), results: [], scores: [0, 0], winner: null }),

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
    return structuredClone({
      version: state.version,
      phase: state.phase,
      seat,
      dealer: state.dealer,
      deal: state.deal,
      batch: batchOf(state),
      turn: state.turn,
      hand: state.hands[seat]!,
      handSizes: state.hands.map((h) => h.length),
      deckLeft: state.deck.length,
      opening: state.plays.length === 0 ? state.opening : null,
      top: state.pile.at(-1) ?? null,
      pileSize: state.pile.length,
      played: state.plays.length,
      last: state.last,
      taken: [state.taken[0].length, state.taken[1].length] as [number, number],
      xeris: state.xeris,
      legal: playing && state.turn === seat ? state.hands[seat]! : null,
      result: playing ? null : state.results.at(-1)!,
      sheet: state.results,
      scores: state.scores,
      winner: state.winner,
    });
  },

  outcome: ({ winner, scores, hands }) =>
    winner === null ? null : { places: hands.map((_, s) => (teamOf(s) === winner ? 1 : 2)), scores: hands.map((_, s) => scores[teamOf(s)]) },

  toAct: (state) => (state.phase === "playing" ? state.turn : null),

  turnId: ({ deal, plays }) => deal * 100 + plays.length,

  // A pile that was taken stays for a moment, and so do the first four cards.
  pause: ({ last, plays, hands }) => (last === null ? 2600 : last.took > 0 ? 2300 : plays.length % (hands.length * HAND) === 0 ? 1700 : 900),

  botAction: (state, seat, level, random) => decide(botInput(state, seat), level, random),

  hint: (state, seat, random) => explain(botInput(state, seat), random),

  // Going through a finished round comes with the learning phase.
  review: () => null,
};

/** The only place where secret state is turned into something a bot can read. It adds what a player with a good memory knows. */
export const botInput = (state: State, seat: number) => structuredClone({ view: xeri.viewFor(state, seat), opening: state.opening, plays: state.plays });
export type BotInput = ReturnType<typeof botInput>;
