import { shuffle } from "@cards/core";
import { type BaseState, type Card, type LastPlay, type Rules, addingTo, after, cardList, chance, drop, finish, isCard, makeGame, most, numberOf, pack, pairs, rankOf, reached, suitOf } from "@cards/kit";

export interface Options {
  target: 11 | 21;
}
export type Action = { type: "lay"; card: Card } | { type: "take"; card: Card; cards: Card[] };

export interface State extends BaseState<Options> {
  phase: "playing" | "handOver" | "gameOver";
  deck: Card[];
  table: Card[];
  /** Cards taken, by side. */
  taken: Card[][];
  lastTaker: number | null;
  last: LastPlay | null;
  /** Cards played in this round. */
  played: number;
}

export interface View {
  deckLeft: number;
  table: Card[];
  taken: number[];
  last: LastPlay | null;
  played: number;
}

const HAND = 4;
export const GOOD_TWO: Card = "2C";
export const GOOD_TEN: Card = "TD";

/** What a card can take: one equal card, or numbers that add up to it. RULES-KONTSINA.md section 3. */
export function captures(card: Card, table: readonly Card[]): Card[][] {
  const n = numberOf(card);
  return n === null ? table.filter((c) => rankOf(c) === rankOf(card)).map((c) => [c]) : addingTo(table, n).map((g) => g.sort());
}

/** By side: most cards, most clubs, the good 2 and the good 10. */
export function count(taken: readonly (readonly Card[])[]) {
  const more = (size: (cards: readonly Card[]) => number, points: number) => {
    const [a, b] = taken.map(size) as [number, number];
    return [a > b ? points : 0, b > a ? points : 0];
  };
  return [
    { key: "most", values: more((c) => c.length, 2) },
    { key: "clubs", values: more((c) => c.filter((x) => suitOf(x) === "C").length, 1) },
    { key: "two", values: taken.map((c) => (c.includes(GOOD_TWO) ? 1 : 0)) },
    { key: "ten", values: taken.map((c) => (c.includes(GOOD_TEN) ? 1 : 0)) },
  ];
}

const worth = (card: Card) => 0.16 + (card === GOOD_TWO || card === GOOD_TEN ? 1 : 0) + (suitOf(card) === "C" ? 0.17 : 0);
const total = (cards: readonly Card[]) => cards.reduce((sum, c) => sum + worth(c), 0);

const rules: Rules<State, Action, View, Options> = {
  id: "kontsina",
  seats: [2, 4],
  teamOf: pairs,
  options: { target: [11, 21] },
  parse: ({ type, card, cards }) => {
    if (!isCard(card)) return null;
    if (type === "lay") return { type, card };
    const list = cardList(cards);
    return type === "take" && list ? { type, card, cards: list } : null;
  },

  deal(base, random) {
    const deck = shuffle(pack(), random);
    const hands = Array.from({ length: base.seats }, () => deck.splice(0, HAND));
    return { ...base, version: 0, phase: "playing", turn: after(base.dealer, base.seats), hands, table: deck.splice(0, 4), deck, taken: [[], []], lastTaker: null, last: null, played: 0 };
  },

  legal: (state) => state.hands[state.turn]!.flatMap((card): Action[] => [...captures(card, state.table).map((cards): Action => ({ type: "take", card, cards })), { type: "lay", card }]),

  perform(state, action) {
    const { turn: seat, seats } = state;
    drop(state.hands[seat]!, action.card);
    const took = action.type === "take" ? action.cards : [];
    if (action.type === "take") {
      state.table = state.table.filter((c) => !took.includes(c));
      state.taken[seat % 2]!.push(action.card, ...took);
      state.lastTaker = seat;
    } else state.table.push(action.card);
    state.last = { seat, card: action.card, took, xeri: false };
    state.played++;
    state.turn = after(seat, seats);
    if (state.hands.some((h) => h.length > 0)) return;
    if (state.deck.length > 0) {
      for (let i = 1; i <= seats; i++) state.hands[after(state.dealer, seats, i)] = state.deck.splice(0, HAND);
      return;
    }
    const left = state.table.splice(0);
    if (state.lastTaker !== null) state.taken[state.lastTaker % 2]!.push(...left);
    const rows = count(state.taken);
    finish(state, {
      gains: [0, 1].map((side) => rows.reduce((sum, r) => sum + r.values[side]!, 0)),
      rows,
      note: left.length > 0 && state.lastTaker !== null ? { key: "left", side: state.lastTaker % 2, n: left.length } : null,
    }, reached(state.options.target));
  },

  hidden: (state, seat) => [...state.hands.flatMap((cards, s) => (s === seat ? [] : [{ cards }])), { cards: state.deck }],

  view: (state) => ({ deckLeft: state.deck.length, table: state.table, taken: state.taken.map((t) => t.length), last: state.last, played: state.played }),

  simple(state) {
    const seen = new Set([...state.table, ...state.taken.flat(), ...state.hands[state.turn]!]);
    const next = after(state.turn, state.seats);
    const cards = state.hands[next]!.length;
    /** What the next player could expect to take from this table. */
    const risk = (table: Card[]) =>
      "A23456789TJQK".split("").reduce((sum, rank) => {
        const probe = `${rank}S`;
        const found = captures(probe, table);
        if (found.length === 0) return sum;
        const left = ["S", "H", "D", "C"].filter((s) => !seen.has(rank + s)).length;
        return sum + chance(left, 52 - seen.size, cards) * (total(most(found, total)) + 0.16);
      }, 0);
    return most(rules.legal(state), (m) => {
      const table = m.type === "take" ? state.table.filter((c) => !m.cards.includes(c)) : [...state.table, m.card];
      return (m.type === "take" ? total(m.cards) + worth(m.card) : 0) - 0.6 * risk(table);
    });
  },

  quick(state, random) {
    let found: Action | null = null;
    let most = 0;
    const hand = state.hands[state.turn]!;
    for (const card of hand)
      for (const cards of captures(card, state.table)) {
        const gain = total(cards) + worth(card);
        if (gain > most) [found, most] = [{ type: "take", card, cards }, gain];
      }
    return found ?? { type: "lay", card: hand.find((c) => numberOf(c) === null) ?? hand[random(hand.length)]! };
  },

  candidates(state) {
    const moves = rules.legal(state);
    return moves.length <= 14 ? moves : [...moves].sort((a, b) => (b.type === "take" ? total(b.cards) : 0) - (a.type === "take" ? total(a.cards) : 0)).slice(0, 14);
  },

  why(state, action) {
    if (action.type === "lay") return { key: state.hands[state.turn]!.some((c) => captures(c, state.table).length > 0) ? "wait" : numberOf(action.card) === null ? "layPicture" : "lay", card: action.card };
    const all = [action.card, ...action.cards];
    if (all.includes(GOOD_TWO)) return { key: "two", n: all.length };
    if (all.includes(GOOD_TEN)) return { key: "ten", n: all.length };
    return { key: all.some((c) => suitOf(c) === "C") ? "clubs" : "take", n: all.length };
  },
  step: (state) => state.played,
  pause: (state) => (state.last === null ? 1500 : state.last.took.length > 0 ? 2100 : 1200),
  deals: 40,
};

export const kontsina = makeGame(rules);
