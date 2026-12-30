import { shuffle } from "@cards/core";
import { type BaseState, type Card, type Play, type Rules, type Suit, type TrickState, after, alone, drop, finish, following, gone, heightOf, isCard, least, makeGame, most, noTricks, noteVoid, pack, suitOf, trickPause, trickView, winnerOf } from "@cards/kit";

export interface Options {
  /** The game ends when someone has this many points. */
  target: 50 | 100;
}
export type Action = { type: "pass" | "play"; card: Card };

export interface State extends BaseState<Options>, TrickState {
  phase: "passing" | "playing" | "handOver" | "gameOver";
  /** Cards each seat has chosen to pass on. */
  given: Card[][];
  /** Hearts may be led. */
  broken: boolean;
  /** Points taken in this hand, by seat. */
  taken: number[];
}

export interface View {
  trick: Play[];
  lastTrick: Play[] | null;
  tricksWon: number[];
  /** The seat that gets this player's three cards, or null in a hand without passing. */
  passTo: number | null;
  /** What this player has passed on. */
  given: Card[];
  /** What this player got, until the first trick is over. */
  received: Card[];
  broken: boolean;
  taken: number[];
}

export const QUEEN: Card = "QS";
export const pointsOf = (card: Card) => (card === QUEEN ? 13 : suitOf(card) === "H" ? 1 : 0);
export const pointsIn = (cards: readonly Card[]) => cards.reduce((sum, c) => sum + pointsOf(c), 0);
const TRICKS = 13;
/** Right, left, across, and then a hand without passing. */
const STEPS = [1, 3, 2, 0];
export const stepOf = (deal: number) => STEPS[(deal - 1) % 4]!;

/** RULES-KOUPES.md section 4. */
export function playable(hand: readonly Card[], trick: readonly Play[], first: boolean, broken: boolean): Card[] {
  if (trick.length === 0) {
    if (first) return ["2C"];
    const others = hand.filter((c) => suitOf(c) !== "H");
    return broken || others.length === 0 ? [...hand] : others;
  }
  const cards = following(hand, trick, null, false);
  const harmless = cards.filter((c) => pointsOf(c) === 0);
  return first && harmless.length > 0 ? harmless : cards;
}

function start(state: State) {
  state.phase = "playing";
  state.turn = state.hands.findIndex((h) => h.includes("2C"));
}

const danger = (hand: readonly Card[]) => (card: Card) => {
  const suit = suitOf(card);
  const count = hand.filter((c) => suitOf(c) === suit).length;
  const height = heightOf(card);
  if (suit === "S") return count >= 5 ? 0 : card === QUEEN ? 40 : height > 10 ? 34 : height / 4;
  return height * 2 - count * 2 + (suit === "H" ? 4 : 0) - (height < 4 ? 6 : 0);
};

const rules: Rules<State, Action, View, Options> = {
  id: "koupes",
  seats: [4],
  teamOf: alone,
  lowWins: true,
  options: { target: [50, 100] },
  parse: ({ type, card }) => ((type === "pass" || type === "play") && isCard(card) ? { type, card } : null),

  deal(base, random) {
    const deck = shuffle(pack(), random);
    const state: State = {
      ...base, ...noTricks(4), version: 0, phase: "passing", turn: after(base.dealer, 4),
      hands: Array.from({ length: 4 }, () => deck.splice(0, TRICKS)),
      given: [[], [], [], []], broken: false, taken: [0, 0, 0, 0],
    };
    if (stepOf(base.deal) === 0) start(state);
    return state;
  },

  legal(state) {
    const hand = state.hands[state.turn]!;
    if (state.phase === "passing") return hand.map((card) => ({ type: "pass", card }));
    return playable(hand, state.trick, state.tricks.length === 0, state.broken).map((card) => ({ type: "play", card }));
  },

  perform(state, { type, card }) {
    const seat = state.turn;
    drop(state.hands[seat]!, card);
    if (type === "pass") {
      state.given[seat]!.push(card);
      if (state.given[seat]!.length < 3) return;
      state.turn = after(seat, 4);
      if (state.given.some((g) => g.length < 3)) return;
      state.given.forEach((cards, from) => state.hands[after(from, 4, stepOf(state.deal))]!.push(...cards));
      return start(state);
    }
    noteVoid(state.voids[seat]!, state.trick, card, null, false);
    state.trick.push({ seat, card });
    if (suitOf(card) === "H") state.broken = true;
    state.turn = after(seat, 4);
    if (state.trick.length < 4) return;
    const winner = winnerOf(state.trick, null).seat;
    state.taken[winner]! += pointsIn(state.trick.map((p) => p.card));
    state.won[winner]!++;
    state.tricks.push(state.trick);
    state.trick = [];
    state.turn = winner;
    if (state.tricks.length < TRICKS) return;
    const moon = state.taken.indexOf(26);
    const gains = moon === -1 ? state.taken : state.taken.map((_, s) => (s === moon ? 0 : 26));
    finish(state, { gains, rows: [{ key: "taken", values: state.taken }], note: moon === -1 ? null : { key: "moon", side: moon } }, (scores) => {
      const best = Math.min(...scores);
      return Math.max(...scores) >= state.options.target && scores.filter((s) => s === best).length === 1;
    });
  },

  hidden: (state, seat) => {
    const step = stepOf(state.deal);
    return state.hands.flatMap((cards, s) => {
      if (s === seat) return [];
      const mine = state.phase !== "passing" && step > 0 && s === after(seat, 4, step) ? state.given[seat]!.filter((c) => cards.includes(c)) : [];
      // What others passed on is theirs to know.
      return [{ cards, known: mine, no: state.voids[s]! }];
    }).concat(state.phase === "passing" ? state.given.flatMap((cards, s) => (s === seat ? [] : [{ cards, known: [], no: [] }])) : []);
  },

  view(state, seat) {
    const step = stepOf(state.deal);
    return {
      ...trickView(state),
      passTo: step === 0 ? null : after(seat, 4, step),
      given: state.given[seat]!,
      received: state.phase === "playing" && step > 0 && state.tricks.length === 0 ? state.given[after(seat, 4, 4 - step)]! : [],
      broken: state.broken,
      taken: state.taken,
    };
  },

  simple(state) {
    const hand = state.hands[state.turn]!;
    if (state.phase === "passing") return { type: "pass", card: most(hand, danger(hand)) };
    const cards = playable(hand, state.trick, state.tricks.length === 0, state.broken);
    return { type: "play", card: careful(cards, hand, state) };
  },

  candidates(state) {
    if (state.phase === "playing") return rules.legal(state);
    // Only the cards that look most dangerous are worth trying.
    const hand = state.hands[state.turn]!;
    return [...hand].sort((a, b) => danger(hand)(b) - danger(hand)(a)).slice(0, 5).map((card) => ({ type: "pass", card }));
  },

  why(state, { type, card }) {
    if (type === "pass") return { key: card === QUEEN || ["KS", "AS"].includes(card) ? "passSpade" : heightOf(card) >= 9 ? "passHigh" : "passSuit", card };
    const { trick } = state;
    if (trick.length === 0) return { key: heightOf(card) <= 5 ? "leadLow" : "lead", card };
    const wins = winnerOf([...trick, { seat: state.turn, card }], null).seat === state.turn;
    if (!wins && card === QUEEN) return { key: "giveQueen" };
    if (!wins && pointsOf(card) > 0 && suitOf(card) !== suitOf(trick[0]!.card)) return { key: "giveHeart", card };
    if (!wins && suitOf(card) === suitOf(trick[0]!.card)) return { key: "duck", card };
    if (!wins) return { key: "shed", card };
    if (trick.length === 3 && pointsIn(trick.map((p) => p.card)) === 0) return { key: "free", card };
    return { key: "average" };
  },
  step: (state) => (state.phase === "passing" ? 1 + state.given.filter((g) => g.length === 3).length : 10 + state.tricks.length * 4 + state.trick.length),
  pause: (state) => (state.phase === "passing" ? 700 : trickPause(state)),
  deals: 24,
};

function careful(cards: readonly Card[], hand: readonly Card[], state: State): Card {
  const { trick } = state;
  const queenOut = !gone(state).includes(QUEEN) && !hand.includes(QUEEN);
  const length = (suit: Suit) => hand.filter((c) => suitOf(c) === suit).length;
  if (trick.length === 0) return least(cards, (c) => heightOf(c) * 3 + length(suitOf(c)) + (suitOf(c) === "S" && (heightOf(c) >= 10 || c === QUEEN) ? 25 : 0) - (suitOf(c) === "S" && queenOut && heightOf(c) < 10 ? 8 : 0));
  const led = suitOf(trick[0]!.card);
  if (suitOf(cards[0]!) !== led) {
    if (cards.includes(QUEEN)) return QUEEN;
    return most(cards, (c) => (suitOf(c) === "H" ? 14 : 0) + heightOf(c) + (queenOut && suitOf(c) === "S" && heightOf(c) > 10 ? 22 : 0) - length(suitOf(c)) / 2);
  }
  const best = heightOf(winnerOf(trick, null).card);
  const under = cards.filter((c) => heightOf(c) < best);
  const last = trick.length === 3;
  if (under.includes(QUEEN)) return QUEEN;
  if (last && pointsIn(trick.map((p) => p.card)) === 0) return most(cards, (c) => (c === QUEEN ? -1 : heightOf(c)));
  if (under.length > 0) return most(under, heightOf);
  const rest = cards.filter((c) => c !== QUEEN);
  if (rest.length === 0) return cards[0]!;
  return last ? most(rest, heightOf) : least(rest, heightOf);
}

export const koupes = makeGame(rules);
