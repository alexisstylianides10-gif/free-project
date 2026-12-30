import { shuffle } from "@cards/core";
import { type BaseState, type Card, type Play, type Rules, type Suit, type TrickState, after, alone, drop, finish, following, gone, isCard, least, makeGame, most, noTricks, pack, rankOf, reached, suitOf, trickPause, trickView, winnerOf, wouldWin } from "@cards/kit";

export interface Options {
  /** Game points needed to win. */
  target: 7 | 11;
}
export type Action = { type: "play"; card: Card } | { type: "swap" } | { type: "close" };

export interface State extends BaseState<Options>, TrickState {
  phase: "playing" | "handOver" | "gameOver";
  /** Cards still to draw, without the one turned up. */
  deck: Card[];
  /** The card that shows the trump suit, drawn last. Null once somebody has it. */
  turned: Card | null;
  trump: Suit;
  /** Who closed the pack, and how many tricks the other had then. */
  closed: { seat: number; tricks: number } | null;
  /** Card points from tricks, by seat. */
  points: number[];
  /** 20 or 40 for each pair, by seat. They count once the seat has a trick. */
  pairs: number[][];
  /** What the last move announced. */
  said: { seat: number; n: number } | null;
  /** Cards that the other player has seen in this seat's hand. */
  shown: Card[][];
}

export interface View {
  trick: Play[];
  lastTrick: Play[] | null;
  tricksWon: number[];
  deckLeft: number;
  turned: Card | null;
  trump: Suit;
  closed: number | null;
  /** Points with pairs, by seat. */
  points: number[];
  /** Pairs of a seat without a trick, which do not count yet. */
  waiting: number[];
  said: { seat: number; n: number } | null;
  strict: boolean;
}

export const GOAL = 66;
const ORDER = "9JQKTA";
const POINTS: Record<string, number> = { A: 11, T: 10, K: 4, Q: 3, J: 2 };
export const height = (card: Card) => ORDER.indexOf(rankOf(card));
export const pointsOf = (card: Card) => POINTS[rankOf(card)] ?? 0;
export const DECK = pack("9");

/** With the pack closed or empty, players must follow, win if they can, and trump. */
export const isStrict = ({ closed, turned }: Pick<State, "closed" | "turned">) => closed !== null || turned === null;
export function playable(hand: readonly Card[], trick: readonly Play[], trump: Suit, strict: boolean): Card[] {
  if (!strict || trick.length === 0) return [...hand];
  const cards = following(hand, trick, trump, true);
  if (suitOf(cards[0]!) !== suitOf(trick[0]!.card)) return cards;
  const higher = cards.filter((c) => wouldWin(trick, c, trump, height));
  return higher.length > 0 ? higher : cards;
}
export const totalOf = (state: Pick<State, "points" | "pairs" | "won">, seat: number) => state.points[seat]! + (state.won[seat]! > 0 ? state.pairs[seat]!.reduce((a, b) => a + b, 0) : 0);

/** A king or queen led with its partner in hand. */
const pairWorth = (state: State, hand: readonly Card[], card: Card) => {
  const partner = { K: "Q", Q: "K" }[rankOf(card)];
  if (isStrict(state) || state.trick.length > 0 || !partner || !hand.includes(partner + suitOf(card))) return 0;
  return suitOf(card) === state.trump ? 40 : 20;
};

function end(state: State, winner: number | null, note: string, worth?: number) {
  const gains = [0, 0];
  if (winner !== null) {
    const other = 1 - winner;
    gains[winner] = worth ?? (state.won[other] === 0 ? 3 : totalOf(state, other) < 33 ? 2 : 1);
  }
  finish(state, { gains, rows: [{ key: "points", values: [totalOf(state, 0), totalOf(state, 1)] }], note: winner === null ? { key: note } : { key: note, side: winner } }, reached(state.options.target));
}
/** Whoever closed and does not get there gives the other 2 points, or 3. */
const penalty = (state: State) => (state.closed!.tricks === 0 ? 3 : 2);

const rules: Rules<State, Action, View, Options> = {
  id: "eksintaeksi",
  seats: [2],
  teamOf: alone,
  options: { target: [7, 11] },
  parse: ({ type, card }) => (type === "swap" || type === "close" ? { type } : type === "play" && isCard(card) ? { type, card } : null),

  deal(base, random) {
    const deck = shuffle(DECK, random);
    const hands = [deck.splice(0, 6), deck.splice(0, 6)];
    const turned = deck.shift()!;
    return {
      ...base, ...noTricks(2), version: 0, phase: "playing", turn: after(base.dealer, 2), hands, deck, turned, trump: suitOf(turned),
      closed: null, points: [0, 0], pairs: [[], []], said: null, shown: [[], []],
    };
  },

  legal(state) {
    const hand = state.hands[state.turn]!;
    const moves: Action[] = playable(hand, state.trick, state.trump, isStrict(state)).map((card) => ({ type: "play", card }));
    if (state.trick.length === 0 && !isStrict(state)) {
      if (hand.includes(`9${state.trump}`) && state.won[state.turn]! > 0) moves.push({ type: "swap" });
      moves.push({ type: "close" });
    }
    return moves;
  },

  perform(state, action) {
    const seat = state.turn;
    const hand = state.hands[seat]!;
    if (action.type === "swap") {
      drop(hand, `9${state.trump}`);
      hand.push(state.turned!);
      state.shown[seat]!.push(state.turned!);
      state.turned = `9${state.trump}`;
      return;
    }
    if (action.type === "close") {
      state.closed = { seat, tricks: state.won[1 - seat]! };
      return;
    }
    const { card } = action;
    if (state.trick.length === 0) state.said = null;
    const n = pairWorth(state, hand, card);
    drop(hand, card);
    drop(state.shown[seat]!, card);
    if (n > 0) {
      state.pairs[seat]!.push(n);
      state.said = { seat, n };
      const partner = (rankOf(card) === "K" ? "Q" : "K") + suitOf(card);
      if (!state.shown[seat]!.includes(partner)) state.shown[seat]!.push(partner);
    }
    if (isStrict(state) && state.trick[0]) {
      const led = suitOf(state.trick[0].card);
      const none = state.voids[seat]!;
      if (suitOf(card) !== led && !none.includes(led)) none.push(led);
      if (suitOf(card) !== led && suitOf(card) !== state.trump && !none.includes(state.trump)) none.push(state.trump);
    }
    state.trick.push({ seat, card });
    if (n > 0 && totalOf(state, seat) >= GOAL) return end(state, seat, "out");
    state.turn = 1 - seat;
    if (state.trick.length < 2) return;
    const winner = winnerOf(state.trick, state.trump, height).seat;
    state.points[winner]! += state.trick.reduce((sum, p) => sum + pointsOf(p.card), 0);
    state.won[winner]!++;
    state.tricks.push(state.trick);
    state.trick = [];
    state.turn = winner;
    const { closed } = state;
    const done = hand.length === 0;
    if (done && !closed) state.points[winner]! += 10;
    if (totalOf(state, winner) >= GOAL) return closed && closed.seat !== winner ? end(state, winner, "closedFailed", penalty(state)) : end(state, winner, "out");
    if (done) {
      if (closed) return end(state, 1 - closed.seat, "closedFailed", penalty(state));
      const [a, b] = [totalOf(state, 0), totalOf(state, 1)];
      return end(state, a === b ? null : a > b ? 0 : 1, a === b ? "draw" : "more");
    }
    if (isStrict(state)) return;
    state.hands[winner]!.push(state.deck.shift()!);
    const last = state.deck.shift();
    if (last) state.hands[1 - winner]!.push(last);
    else {
      state.hands[1 - winner]!.push(state.turned!);
      state.shown[1 - winner]!.push(state.turned!);
      state.turned = null;
    }
  },

  hidden: (state, seat) => [
    { cards: state.hands[1 - seat]!, known: state.shown[1 - seat]!, no: state.voids[1 - seat]! },
    { cards: state.deck },
  ],

  view: (state) => ({
    ...trickView(state),
    deckLeft: state.deck.length + (state.turned ? 1 : 0),
    turned: state.turned, trump: state.trump, closed: state.closed?.seat ?? null,
    points: [totalOf(state, 0), totalOf(state, 1)],
    waiting: state.pairs.map((p, s) => (state.won[s] === 0 ? p.reduce((a, b) => a + b, 0) : 0)),
    said: state.said, strict: isStrict(state),
  }),

  simple(state) {
    const { turn: seat, trick, trump } = state;
    const hand = state.hands[seat]!;
    const strict = isStrict(state);
    const cards = playable(hand, trick, trump, strict);
    const isTrump = (c: Card) => suitOf(c) === trump;
    if (trick.length === 0) {
      if (!strict && hand.includes(`9${trump}`) && state.won[seat]! > 0) return { type: "swap" };
      const pair = most(cards, (c) => pairWorth(state, hand, c) * 10 - pointsOf(c));
      if (pairWorth(state, hand, pair) > 0) return { type: "play", card: pair };
      const seen = [...gone(state), ...hand];
      const sure = (c: Card) => DECK.every((o) => suitOf(o) !== suitOf(c) || height(o) <= height(c) || seen.includes(o));
      const strong = hand.filter((c) => sure(c) && (isTrump(c) || strict));
      const need = GOAL - totalOf(state, seat);
      if (!strict && strong.length >= 3 && strong.reduce((sum, c) => sum + pointsOf(c) + 4, 0) + hand.filter((c) => rankOf(c) === "A" && !isTrump(c)).length * 13 >= need) return { type: "close" };
      if (strict && strong.length > 0) return { type: "play", card: most(strong, (c) => pointsOf(c) + (isTrump(c) ? 5 : 0)) };
      const keeps = (c: Card) => (["K", "Q"].includes(rankOf(c)) && !seen.slice(0, -hand.length).includes((rankOf(c) === "K" ? "Q" : "K") + suitOf(c)) ? 4 : 0);
      return { type: "play", card: least(cards, (c) => pointsOf(c) + keeps(c) + (isTrump(c) ? 25 : 0)) };
    }
    const at = pointsOf(trick[0]!.card);
    const wins = cards.filter((c) => wouldWin(trick, c, trump, height));
    const cheap = least(cards, (c) => pointsOf(c) + (isTrump(c) ? 20 : 0));
    if (strict) return { type: "play", card: wins.length > 0 ? most(wins, (c) => pointsOf(c) - (isTrump(c) ? 20 : 0)) : cheap };
    const plain = wins.filter((c) => !isTrump(c));
    if (plain.length > 0 && pointsOf(most(plain, pointsOf)) >= 10) return { type: "play", card: most(plain, pointsOf) };
    const trumps = wins.filter(isTrump);
    if (at >= 10 && trumps.length > 0) return { type: "play", card: least(trumps, pointsOf) };
    if (plain.length > 0) return { type: "play", card: least(plain, pointsOf) };
    return { type: "play", card: cheap };
  },

  why(state, action) {
    if (action.type !== "play") return { key: action.type };
    const { card } = action;
    const { trick, trump, turn } = state;
    const n = pairWorth(state, state.hands[turn]!, card);
    if (n > 0) return { key: "pair", n };
    if (trick.length === 0) return { key: isStrict(state) ? "leadStrict" : pointsOf(card) <= 4 ? "leadLow" : "average", card };
    const at = pointsOf(trick[0]!.card) + pointsOf(card);
    if (!wouldWin(trick, card, trump, height)) return { key: pointsOf(card) <= 4 ? "cheap" : "average", card };
    return suitOf(card) === trump && suitOf(trick[0]!.card) !== trump ? { key: "ruff", n: at } : { key: "win", n: at };
  },
  // Taking the 9 back and closing belong to the turn of the lead.
  step: (state) => state.tricks.length * 2 + state.trick.length,
  pause: (state) => (state.trick.length > 0 ? 1000 : trickPause(state)),
  deals: 40,
};

export const eksintaeksi = makeGame(rules);
