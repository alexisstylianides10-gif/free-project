import { type RandomInt, shuffle } from "@cards/core";
import { type BaseState, type Card, type LastPlay, type Rules, addingTo, after, chance, drop, finish, isCard, makeGame, most, numberOf, pack, pairs, rankOf, reached, unions } from "@cards/kit";

export interface Options {
  target: 61 | 121;
}
/** Cards piled up for a number. Only a card with that number takes them. */
export interface Declaration {
  id: string;
  cards: Card[];
  value: number;
  /** A group is made of several parts that are each worth the number. It cannot be raised. */
  group: boolean;
  seat: number;
}
/** `items` are cards on the table, or ids of declarations, in order. */
export type Action =
  | { type: "lay"; card: Card }
  | { type: "take"; card: Card; items: string[] }
  | { type: "declare"; card: Card; items: string[]; value: number };

export interface State extends BaseState<Options> {
  phase: "playing" | "handOver" | "gameOver";
  deck: Card[];
  /** Cards that lie alone. */
  loose: Card[];
  declared: Declaration[];
  taken: Card[][];
  /** By side. */
  xeris: number[];
  lastTaker: number | null;
  last: (LastPlay & { declared: number | null }) | null;
  played: number;
}

export interface View {
  deckLeft: number;
  loose: Card[];
  declared: Declaration[];
  taken: number[];
  xeris: number[];
  last: (LastPlay & { declared: number | null }) | null;
  played: number;
}

const HAND = 6;
export const XERI = 10;
export const GOOD_TWO: Card = "2C";
export const GOOD_TEN: Card = "TD";

type Spot = Pick<State, "loose" | "declared" | "turn" | "hands" | "seats">;

/** RULES-DILOTI.md sections 3 to 5. */
export function moves(state: Spot): Action[] {
  const { loose, declared, turn: seat } = state;
  const hand = state.hands[seat]!;
  const own = declared.find((d) => d.seat === seat);
  const found: Action[] = [];
  for (const card of hand) {
    const rest = [...hand];
    drop(rest, card);
    const holds = (value: number) => rest.some((c) => numberOf(c) === value);
    const n = numberOf(card);
    if (n === null) {
      const same = loose.filter((c) => rankOf(c) === rankOf(card));
      if (same.length > 0) found.push(...same.map((c): Action => ({ type: "take", card, items: [c] })));
      else if (!own) found.push({ type: "lay", card });
      continue;
    }
    const pile = declared.find((d) => d.value === n);
    const sums = unions(addingTo(loose, n));
    const takes = pile ? [[pile.id], ...sums.map((s) => [...s, pile.id]), ...sums] : sums;
    // The card kept for one's own declaration may not go elsewhere.
    for (const items of takes) if (!own || items.includes(own.id) || holds(own.value)) found.push({ type: "take", card, items: [...items].sort() });
    if (!own) found.push({ type: "lay", card });

    for (const value of new Set(rest.flatMap((c) => numberOf(c) ?? []))) {
      if (value < n || (own && own.value !== value)) continue;
      const same = declared.find((d) => d.value === value);
      // The part with the played card: alone, with loose cards, or raising an opponent's declaration.
      const parts: string[][] = value === n ? [[]] : addingTo(loose, value - n);
      const raised = declared.find((d) => d.value === value - n && !d.group && d.seat % 2 !== seat % 2);
      if (raised) parts.push([raised.id]);
      const seen = new Set<string>();
      for (const part of parts) {
        const others = unions(addingTo(loose.filter((c) => !part.includes(c)), value), 60);
        for (const more of [[], ...others]) {
          const items = [...part, ...more, ...(same ? [same.id] : [])].sort();
          if (items.length === 0 || seen.has(items.join())) continue;
          seen.add(items.join());
          found.push({ type: "declare", card, items, value });
        }
      }
    }
  }
  // Never empty in a real game. In an imagined one the declared number may be missing.
  if (found.length === 0) found.push({ type: "lay", card: hand[0]! });
  return found;
}

const rankFor = (value: number) => (value === 1 ? "A" : value === 10 ? "T" : String(value));

/** By side. */
export function count(taken: readonly (readonly Card[])[], xeris: readonly number[]) {
  const [a, b] = taken.map((c) => c.length) as [number, number];
  return [
    { key: "xeris", values: xeris.map((x) => x * XERI) },
    { key: "most", values: [a > b ? 4 : 0, b > a ? 4 : 0] },
    { key: "aces", values: taken.map((c) => c.filter((x) => rankOf(x) === "A").length) },
    { key: "ten", values: taken.map((c) => (c.includes(GOOD_TEN) ? 2 : 0)) },
    { key: "two", values: taken.map((c) => (c.includes(GOOD_TWO) ? 1 : 0)) },
  ];
}

const worth = (card: Card) => 0.18 + (rankOf(card) === "A" || card === GOOD_TWO ? 1 : card === GOOD_TEN ? 2 : 0);
const total = (cards: readonly Card[]) => cards.reduce((sum, c) => sum + worth(c), 0);
const cardsOf = (state: Pick<State, "declared">, items: readonly string[]) => items.flatMap((i) => state.declared.find((d) => d.id === i)?.cards ?? [i]);

function layOut(random: RandomInt, seats: number) {
  // Three or four equal pictures on the table could never all be taken.
  for (;;) {
    const deck = shuffle(pack(), random);
    const hands = Array.from({ length: seats }, () => deck.splice(0, HAND));
    const loose = deck.splice(0, 4);
    if (!["J", "Q", "K"].some((r) => loose.filter((c) => rankOf(c) === r).length >= 3)) return { deck, hands, loose };
  }
}

const rules: Rules<State, Action, View, Options> = {
  id: "diloti",
  seats: [2, 4],
  teamOf: pairs,
  options: { target: [61, 121] },
  parse: ({ type, card, items, value }) => {
    if (!isCard(card)) return null;
    if (type === "lay") return { type, card };
    if (!Array.isArray(items) || items.length === 0 || items.length > 40 || !items.every((i) => typeof i === "string" && i.length <= 6)) return null;
    const list = [...(items as string[])].sort();
    if (type === "take") return { type, card, items: list };
    return type === "declare" && typeof value === "number" ? { type, card, items: list, value } : null;
  },

  deal: (base, random) => ({
    ...base, version: 0, phase: "playing", turn: after(base.dealer, base.seats), ...layOut(random, base.seats),
    declared: [], taken: [[], []], xeris: [0, 0], lastTaker: null, last: null, played: 0,
  }),

  legal: moves,

  perform(state, action) {
    const { turn: seat, seats } = state;
    const { card } = action;
    drop(state.hands[seat]!, card);
    let took: Card[] = [];
    let xeri = false;
    if (action.type === "lay") state.loose.push(card);
    else {
      const cards = cardsOf(state, action.items);
      const parts = action.type === "declare" ? cards.reduce((sum, c) => sum + numberOf(c)!, numberOf(card)!) / action.value : 0;
      state.loose = state.loose.filter((c) => !action.items.includes(c));
      state.declared = state.declared.filter((d) => !action.items.includes(d.id));
      if (action.type === "declare") state.declared.push({ id: `d${state.played}`, cards: [...cards, card], value: action.value, group: parts > 1, seat });
      else {
        took = cards;
        xeri = state.played > 0 && state.loose.length === 0 && state.declared.length === 0;
        if (xeri) state.xeris[seat % 2]!++;
        state.taken[seat % 2]!.push(card, ...cards);
        state.lastTaker = seat;
      }
    }
    state.last = { seat, card, took, xeri, declared: action.type === "declare" ? action.value : null };
    state.played++;
    state.turn = after(seat, seats);
    if (state.hands.some((h) => h.length > 0)) return;
    if (state.deck.length > 0) {
      for (let i = 1; i <= seats; i++) state.hands[after(state.dealer, seats, i)] = state.deck.splice(0, HAND);
      return;
    }
    const left = [...state.loose.splice(0), ...state.declared.splice(0).flatMap((d) => d.cards)];
    if (state.lastTaker !== null) state.taken[state.lastTaker % 2]!.push(...left);
    const rows = count(state.taken, state.xeris);
    finish(state, {
      gains: [0, 1].map((side) => rows.reduce((sum, r) => sum + r.values[side]!, 0)),
      rows,
      note: left.length > 0 && state.lastTaker !== null ? { key: "left", side: state.lastTaker % 2, n: left.length } : null,
    }, reached(state.options.target));
  },

  hidden: (state, seat) => [...state.hands.flatMap((cards, s) => {
    const own = state.declared.find((d) => d.seat === s);
    return s === seat ? [] : [own ? { cards, needs: rankFor(own.value) } : { cards }];
  }), { cards: state.deck }],

  view: (state) => ({
    deckLeft: state.deck.length, loose: state.loose, declared: state.declared, taken: state.taken.map((t) => t.length),
    xeris: state.xeris, last: state.last, played: state.played,
  }),

  simple(state) {
    const seat = state.turn;
    const seen = new Set([...state.loose, ...state.declared.flatMap((d) => d.cards), ...state.taken.flat(), ...state.hands[seat]!]);
    const next = state.hands[after(seat, state.seats)]!.length;
    const holding = (rank: string) => chance(["S", "H", "D", "C"].filter((s) => !seen.has(rank + s)).length, 52 - seen.size, next);
    return most(rules.legal(state), (m) => {
      const items = m.type === "lay" ? [] : m.items;
      const loose = [...state.loose.filter((c) => !items.includes(c)), ...(m.type === "lay" ? [m.card] : [])];
      const declared = state.declared.filter((d) => !items.includes(d.id));
      const cards = cardsOf(state, items);
      const mine = m.type === "declare" ? m.value : null;
      const values = [...declared.map((d) => d.value), ...(mine ? [mine] : [])];
      // Can the next player clear the table with one card?
      let danger = 0;
      if (loose.length + values.length === 0) danger = 0;
      else if (values.length === 0 && loose.length === 1) danger = holding(rankOf(loose[0]!));
      else if (loose.every((c) => numberOf(c) !== null) && values.every((v) => v === values[0])) {
        const sum = loose.reduce((s, c) => s + numberOf(c)!, 0);
        const v = values[0] ?? sum;
        if (v <= 10 && sum % v === 0 && loose.every((c) => numberOf(c)! <= v)) danger = holding(rankFor(v));
      }
      let gain = 0;
      if (m.type === "take") gain = total(cards) + worth(m.card) + (loose.length + declared.length === 0 && state.played > 0 ? XERI : 0);
      else if (m.type === "declare") gain = (total(cards) + worth(m.card)) * 0.55 * (1 - holding(rankFor(m.value))) + 0.1;
      else gain = -0.35 * worth(m.card);
      return gain - danger * XERI * 0.95;
    });
  },

  quick(state, random) {
    const hand = state.hands[state.turn]!;
    const own = state.declared.find((d) => d.seat === state.turn);
    let found: Action | null = null;
    let best = 0;
    for (const card of hand) {
      const n = numberOf(card);
      let items: string[] = [];
      if (n === null) items = state.loose.filter((c) => rankOf(c) === rankOf(card)).slice(0, 1);
      else {
        const pile = state.declared.find((d) => d.value === n);
        if (own && own.value === n && pile !== own && hand.filter((c) => numberOf(c) === n).length < 2) continue;
        if (pile) items.push(pile.id);
        for (const group of addingTo(state.loose, n)) if (!group.some((c) => items.includes(c))) items.push(...group);
      }
      if (items.length === 0) continue;
      const cards = cardsOf(state, items);
      const all = cards.length === state.loose.length + state.declared.reduce((sum, d) => sum + d.cards.length, 0);
      const gain = total(cards) + worth(card) + (all && state.played > 0 ? XERI : 0);
      if (gain > best) [found, best] = [{ type: "take", card, items }, gain];
    }
    if (found) return found;
    // Do not leave a table that one card can clear.
    const sum = state.loose.reduce((s, c) => s + (numberOf(c) ?? 99), 0);
    const safe = hand.filter((c) => state.loose.length > 0 && sum + (numberOf(c) ?? 99) > 10);
    const from = safe.length > 0 ? safe : hand;
    return { type: "lay", card: from[random(from.length)]! };
  },

  candidates(state) {
    const all = rules.legal(state);
    if (all.length <= 12) return all;
    const size = (m: Action) => (m.type === "lay" ? 0.5 : total(cardsOf(state, m.items)) * (m.type === "take" ? 1 : 0.6));
    return [...all].sort((a, b) => size(b) - size(a)).slice(0, 12);
  },

  why(state, action) {
    if (action.type === "lay") return { key: moves(state).some((m) => m.type === "take") ? "wait" : numberOf(action.card) === null ? "layPicture" : "lay", card: action.card };
    const cards = [action.card, ...cardsOf(state, action.items)];
    if (action.type === "declare") return { key: "declare", n: action.value };
    if (cards.length > state.loose.length + state.declared.flatMap((d) => d.cards).length && state.played > 0) return { key: "xeri" };
    if (state.declared.some((d) => d.seat === state.turn && action.items.includes(d.id))) return { key: "own", n: cards.length };
    const points = cards.reduce((sum, c) => sum + (rankOf(c) === "A" || c === GOOD_TWO ? 1 : c === GOOD_TEN ? 2 : 0), 0);
    return points > 0 ? { key: "points", n: points } : { key: "take", n: cards.length };
  },
  step: (state) => state.played,
  pause: (state) => (state.last === null ? 1500 : state.last.took.length > 0 ? 2100 : 1300),
  deals: 40,
};

export const diloti = makeGame(rules);
