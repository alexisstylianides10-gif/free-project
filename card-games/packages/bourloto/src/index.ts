import { type RandomInt, shuffle } from "@cards/core";
import { type Base, type BaseState, type Card, type Meld, PACK32, type Play, type Rules, SUITS, type Suit, type TrickState, after, beloteCard, beloteHeight, beloteHope, beloteLegal, belotePoints, beloteWhy, drop, finish, gone, isCard, isSuit, makeGame, meldsIn, most, noTricks, noteVoid, pairs, reached, suitOf, trickPause, trickView, winnerOf } from "@cards/kit";

export interface Options {
  target: 500 | 1000;
}
export type Action = { type: "pass" } | { type: "take"; suit: Suit } | { type: "play"; card: Card };

export interface State extends BaseState<Options>, TrickState {
  phase: "choosing" | "playing" | "handOver" | "gameOver";
  /** In the first round only the suit of the card turned up may be taken. */
  round: 1 | 2;
  passes: number;
  turned: Card;
  deck: Card[];
  trump: Suit | null;
  taker: number | null;
  /** Runs and fours, by seat. Everyone sees them. */
  melds: Meld[][];
  /** Who has the king and queen of trumps. */
  pair: number | null;
  /** Cards that everyone knows a seat to have got. */
  shown: Card[][];
  /** Everybody passed twice in the deal before this one. */
  thrownIn: boolean;
}

export interface View {
  trick: Play[];
  lastTrick: Play[] | null;
  tricksWon: number[];
  round: 1 | 2;
  turned: Card;
  trump: Suit | null;
  taker: number | null;
  melds: Meld[][];
  pair: number | null;
  /** Card points taken so far, by side. */
  points: number[];
  thrownIn: boolean;
}

export const LAST = 10;
/** Instead of the last trick's 10, for a side that wins every trick. */
export const CAPO = 90;
export const meldPoints = ({ kind, cards }: Meld) => (kind === "four" ? 100 : cards.length >= 5 ? 100 : cards.length === 4 ? 50 : 20);

function deal(base: Base<Options>, random: RandomInt, thrownIn = false): State {
  const deck = shuffle(PACK32, random);
  return {
    ...base, ...noTricks(4), version: 0, phase: "choosing", turn: after(base.dealer, 4),
    hands: Array.from({ length: 4 }, () => deck.splice(0, 5)), turned: deck.shift()!, deck,
    round: 1, passes: 0, trump: null, taker: null, melds: [[], [], [], []], pair: null, shown: [[], [], [], []], thrownIn,
  };
}

/** Gives out the other cards once there are trumps, and lays down what counts. */
function begin(state: State) {
  const { hands, dealer, turned, shown } = state;
  const trump = state.trump!;
  const seven = `7${suitOf(turned)}`;
  const holder = hands.findIndex((h) => h.includes(seven));
  let last = turned;
  if (trump === suitOf(turned) && holder !== -1) {
    drop(hands[holder]!, seven);
    hands[holder]!.push(turned);
    shown[holder]!.push(turned);
    last = seven;
  }
  for (let i = 1; i <= 4; i++) hands[after(dealer, 4, i)]!.push(...state.deck.splice(0, i === 4 ? 2 : 3));
  hands[dealer]!.push(last);
  shown[dealer]!.push(last);
  state.melds = hands.map(meldsIn);
  state.melds.forEach((melds, s) => shown[s]!.push(...melds.flatMap((m) => m.cards)));
  const pair = hands.findIndex((h) => h.includes(`K${trump}`) && h.includes(`Q${trump}`));
  if (pair !== -1) {
    state.pair = pair;
    shown[pair]!.push(`K${trump}`, `Q${trump}`);
  }
  state.shown = shown.map((cards) => [...new Set(cards)]);
  state.phase = "playing";
  state.turn = after(dealer, 4);
}

export const cardPoints = (state: Pick<State, "tricks" | "trump">) => {
  const points = [0, 0];
  for (const trick of state.tricks) points[winnerOf(trick, state.trump, beloteHeight).seat % 2]! += trick.reduce((sum, p) => sum + belotePoints(p.card, state.trump), 0);
  return points;
};

function score(state: State) {
  const taken = cardPoints(state);
  const last = winnerOf(state.tricks.at(-1)!, state.trump, beloteHeight).seat % 2;
  const capo = [0, 1].findIndex((side) => state.won[side]! + state.won[side + 2]! === 8);
  const tricks = taken.map((p, side) => p + (side !== last ? 0 : capo === -1 ? LAST : CAPO));
  const melds = [0, 1].map((side) => [...state.melds[side]!, ...state.melds[side + 2]!].reduce((sum, m) => sum + meldPoints(m), 0));
  const pair = [0, 1].map((side) => (state.pair !== null && state.pair % 2 === side ? 20 : 0));
  const total = [0, 1].map((side) => tricks[side]! + melds[side]! + pair[side]!);
  const taker = state.taker! % 2;
  const made = total[taker]! > total[1 - taker]!;
  const gains = made ? total : total.map((_, side) => (side === taker ? 0 : total[0]! + total[1]!));
  finish(state, {
    gains,
    rows: [{ key: "tricks", values: tricks }, { key: "melds", values: melds }, { key: "pair", values: pair }],
    note: made ? { key: capo === -1 ? "made" : "capo", side: capo === -1 ? taker : capo } : { key: "mesa", side: taker },
  }, reached(state.options.target));
}

const rules: Rules<State, Action, View, Options> = {
  id: "bourloto",
  seats: [4],
  teamOf: pairs,
  options: { target: [500, 1000] },
  parse: ({ type, suit, card }) => {
    if (type === "pass") return { type };
    if (type === "take" && isSuit(suit)) return { type, suit };
    return type === "play" && isCard(card) ? { type, card } : null;
  },
  deal: (base, random) => deal(base, random),

  legal(state) {
    if (state.phase === "choosing") return [{ type: "pass" }, ...(state.round === 1 ? [suitOf(state.turned)] : SUITS).map((suit): Action => ({ type: "take", suit }))];
    return beloteLegal(state.hands[state.turn]!, state.trick, state.trump!, "always").map((card) => ({ type: "play", card }));
  },

  perform(state, action, random) {
    const seat = state.turn;
    if (action.type === "take") {
      state.trump = action.suit;
      state.taker = seat;
      return begin(state);
    }
    state.turn = after(seat, 4);
    if (action.type === "pass") {
      if (++state.passes === 4) state.round = 2;
      if (state.passes === 8) {
        const { options, seats, scores, results } = state;
        Object.assign(state, deal({ options, seats, scores, results, dealer: after(state.dealer, 4), deal: state.deal + 1 }, random, true));
      }
      return;
    }
    const { card } = action;
    drop(state.hands[seat]!, card);
    noteVoid(state.voids[seat]!, state.trick, card, state.trump, true);
    state.trick.push({ seat, card });
    if (state.trick.length < 4) return;
    state.turn = winnerOf(state.trick, state.trump, beloteHeight).seat;
    state.won[state.turn]!++;
    state.tricks.push(state.trick);
    state.trick = [];
    if (state.tricks.length === 8) score(state);
  },

  hidden: (state, seat) => [
    ...state.hands.flatMap((cards, s) => (s === seat ? [] : [{ cards, known: state.shown[s]!.filter((c) => cards.includes(c)), no: state.voids[s]! }])),
    { cards: state.deck },
  ],

  view: (state) => ({
    ...trickView(state),
    round: state.round, turned: state.turned, trump: state.trump, taker: state.taker, melds: state.melds, pair: state.pair,
    points: cardPoints(state), thrownIn: state.thrownIn,
  }),

  simple(state) {
    const hand = state.hands[state.turn]!;
    if (state.phase === "choosing") {
      // Three more cards are still to come, and the turned card may come too.
      const hope = (suit: Suit) => beloteHope(hand, suit) + 14;
      const suit = state.round === 1 ? suitOf(state.turned) : most(SUITS, hope);
      return hope(suit) >= (state.round === 1 ? 84 : 80) ? { type: "take", suit } : { type: "pass" };
    }
    const cards = beloteLegal(hand, state.trick, state.trump!, "always");
    return { type: "play", card: beloteCard(cards, state.trick, state.trump!, state.turn, state.taker! % 2 === state.turn % 2, gone(state)) };
  },

  why(state, action) {
    if (action.type === "take") {
      const n = state.hands[state.turn]!.filter((c) => suitOf(c) === action.suit).length;
      return { key: "take", n, suit: action.suit };
    }
    if (action.type === "pass") return { key: "pass" };
    return beloteWhy(state.trick, action.card, state.trump!, state.turn);
  },
  step: (state) => (state.phase === "choosing" ? state.passes : 10 + state.tricks.length * 4 + state.trick.length),
  pause: (state) => (state.phase === "choosing" ? 1300 : trickPause(state)),
  deals: 24,
};

export const bourloto = makeGame(rules);
export type { Meld };
