import { type RandomInt, shuffle } from "@cards/core";
import { type Base, type BaseState, type Card, type Meld, PACK32, type Play, RANKS, type Rules, SUITS, type Suit, type TrickState, after, beloteCard, beloteHeight, beloteHope, beloteLegal, belotePoints, beloteWhy, drop, finish, gone, isCard, isSuit, makeGame, meldsIn, most, noTricks, noteVoid, pairs, rankOf, reached, suitOf, trickPause, trickView, winnerOf } from "@cards/kit";

export interface Options {
  target: 1000 | 2000 | 3550;
}
export type Action = { type: "pass" } | { type: "vida" } | { type: "bid"; points: number; suit: Suit } | { type: "play"; card: Card };
export interface Bid {
  seat: number;
  points: number;
  suit: Suit;
}
export type Call = { seat: number; call: "pass" | "vida" | { points: number; suit: Suit } };

export interface State extends BaseState<Options>, TrickState {
  phase: "bidding" | "playing" | "handOver" | "gameOver";
  bid: Bid | null;
  /** From 0 to 4: vida, kontra, third and fourth. */
  vida: number;
  /** Passes in a row. */
  passes: number;
  calls: Call[];
  /** Runs and fours of the side that has the best one, by seat. */
  melds: Meld[][];
  /** Who holds the king and queen of trumps. Secret until one of them is played. */
  pair: number | null;
  pairSaid: boolean;
  thrownIn: boolean;
}

export interface View {
  trick: Play[];
  lastTrick: Play[] | null;
  tricksWon: number[];
  trump: Suit | null;
  bid: Bid | null;
  vida: number;
  calls: Call[];
  melds: Meld[][];
  /** Who said "bourlot", once it was said. */
  pair: number | null;
  points: number[];
  thrownIn: boolean;
}

export const FIRST = 80;
export const MOST = 400;
/** What the bid counts for after no vida, a vida, a kontra, and so on. */
export const TIMES = [1, 2, 4, 6, 8];
const FOURS: Record<string, number> = { J: 200, "9": 150, A: 100, T: 100, K: 100, Q: 100 };

export const meldPoints = ({ kind, cards }: Meld) => (kind === "four" ? FOURS[rankOf(cards[0]!)]! : cards.length >= 5 ? 100 : cards.length === 4 ? 50 : 20);
/** Which of two melds is better. A tie is only possible between runs. */
export function meldRank({ kind, cards }: Meld, trump: Suit): number {
  const top = cards[0]!;
  if (kind === "four") return 1000 - "J9ATKQ".indexOf(rankOf(top));
  return cards.length * 40 + RANKS.indexOf(rankOf(top) as "A") * 2 + (suitOf(top) === trump ? 1 : 0);
}

/** Only the side with the best run or four counts what it has. RULES-VIDA.md section 5. */
export function counting(hands: readonly Card[][], trump: Suit): Meld[][] {
  const melds = hands.map((h) => meldsIn(h).filter((m) => m.kind === "run" || FOURS[rankOf(m.cards[0]!)]));
  const best = [0, 1].map((side) => Math.max(0, ...[...melds[side]!, ...melds[side + 2]!].map((m) => meldRank(m, trump))));
  return melds.map((m, s) => (best[s % 2]! > best[1 - (s % 2)]! ? m : []));
}

function deal(base: Base<Options>, random: RandomInt, thrownIn = false): State {
  const deck = shuffle(PACK32, random);
  return {
    ...base, ...noTricks(4), version: 0, phase: "bidding", turn: after(base.dealer, 4),
    hands: Array.from({ length: 4 }, () => deck.splice(0, 8)),
    bid: null, vida: 0, passes: 0, calls: [], melds: [[], [], [], []], pair: null, pairSaid: false, thrownIn,
  };
}

const canVida = ({ bid, vida, turn }: State) => bid !== null && vida < 4 && (turn % 2 !== bid.seat % 2) === (vida % 2 === 0);

function begin(state: State) {
  const trump = state.bid!.suit;
  state.phase = "playing";
  state.melds = counting(state.hands, trump);
  const pair = state.hands.findIndex((h) => h.includes(`K${trump}`) && h.includes(`Q${trump}`));
  state.pair = pair === -1 ? null : pair;
  state.turn = after(state.dealer, 4);
}

export const cardPoints = (state: Pick<State, "tricks" | "bid">) => {
  const points = [0, 0];
  const trump = state.bid?.suit ?? null;
  for (const trick of state.tricks) points[winnerOf(trick, trump, beloteHeight).seat % 2]! += trick.reduce((sum, p) => sum + belotePoints(p.card, trump), 0);
  return points;
};
/** To the nearest ten. A 6 goes up only for the side with the jack of trumps. */
export const round = (points: number, jack: boolean) => Math.floor((points + (jack ? 4 : 3)) / 10) * 10;

function score(state: State) {
  const { points, seat, suit } = state.bid!;
  const taken = cardPoints(state);
  taken[winnerOf(state.tricks.at(-1)!, suit, beloteHeight).seat % 2]! += 10;
  const capo = [0, 1].findIndex((side) => state.won[side]! + state.won[side + 2]! === 8);
  const jackTrick = state.tricks.find((t) => t.some((p) => p.card === `J${suit}`))!;
  const jack = winnerOf(jackTrick, suit, beloteHeight).seat % 2;
  const melds = [0, 1].map((side) => [...state.melds[side]!, ...state.melds[side + 2]!].reduce((sum, m) => sum + meldPoints(m), 0));
  const pair = [0, 1].map((side) => (state.pair !== null && state.pair % 2 === side ? 20 : 0) as number);
  const exact = [0, 1].map((side) => (capo === -1 ? taken[side]! : side === capo ? 250 : 0) + melds[side]! + pair[side]!);
  const us = seat % 2;
  const made = exact[us]! >= points && exact[us]! > exact[1 - us]!;
  const winner = made ? us : 1 - us;
  const all = capo === -1 ? 160 : 250;
  const every = melds[0]! + melds[1]!;
  let rows = { bid: [0, 0], tricks: [0, 0], melds: [0, 0], pair };
  if (made && state.vida === 0) rows = { bid: rows.bid, tricks: taken.map((p, side) => (capo === -1 ? round(p, side === jack) : side === capo ? 250 : 0)), melds, pair };
  else {
    rows.tricks[winner] = all;
    rows.melds[winner] = every;
    // The pair stays with whoever holds it, unless there was a vida.
    if (state.vida > 0) rows.pair = pair.map((_, side) => (side === winner ? pair[0]! + pair[1]! : 0));
  }
  rows.bid[winner] = points * TIMES[state.vida]!;
  const gains = [0, 1].map((side) => rows.bid[side]! + rows.tricks[side]! + rows.melds[side]! + rows.pair[side]!);
  finish(state, {
    gains,
    rows: (["bid", "tricks", "melds", "pair"] as const).map((key) => ({ key, values: rows[key] })),
    note: { key: capo !== -1 ? "capo" : made ? "made" : "failed", side: capo !== -1 ? capo : us, n: exact[us]! },
  }, reached(state.options.target));
}

const rules: Rules<State, Action, View, Options> = {
  id: "vida",
  seats: [4],
  teamOf: pairs,
  options: { target: [1000, 2000, 3550] },
  parse: ({ type, suit, points, card }) => {
    if (type === "pass" || type === "vida") return { type };
    if (type === "bid" && isSuit(suit) && typeof points === "number") return { type, points, suit };
    return type === "play" && isCard(card) ? { type, card } : null;
  },
  deal: (base, random) => deal(base, random),

  legal(state) {
    if (state.phase === "playing") return beloteLegal(state.hands[state.turn]!, state.trick, state.bid!.suit, "trumps").map((card) => ({ type: "play", card }));
    const moves: Action[] = [{ type: "pass" }];
    if (canVida(state)) moves.push({ type: "vida" });
    if (state.vida === 0) for (let points = state.bid ? state.bid.points + 10 : FIRST; points <= MOST; points += 10) for (const suit of SUITS) moves.push({ type: "bid", points, suit });
    return moves;
  },

  perform(state, action, random) {
    const seat = state.turn;
    state.turn = after(seat, 4);
    if (action.type === "play") {
      const { card } = action;
      const trump = state.bid!.suit;
      drop(state.hands[seat]!, card);
      noteVoid(state.voids[seat]!, state.trick, card, trump, true);
      if (seat === state.pair && (card === `K${trump}` || card === `Q${trump}`)) state.pairSaid = true;
      state.trick.push({ seat, card });
      if (state.trick.length < 4) return;
      state.turn = winnerOf(state.trick, trump, beloteHeight).seat;
      state.won[state.turn]!++;
      state.tricks.push(state.trick);
      state.trick = [];
      if (state.tricks.length === 8) score(state);
      return;
    }
    if (action.type === "pass") {
      state.passes++;
      state.calls.push({ seat, call: "pass" });
    } else {
      state.passes = 0;
      if (action.type === "vida") {
        state.vida++;
        state.calls.push({ seat, call: "vida" });
      } else {
        state.bid = { seat, points: action.points, suit: action.suit };
        state.calls.push({ seat, call: { points: action.points, suit: action.suit } });
      }
    }
    // After a vida only the side that may answer it is asked.
    while (state.vida > 0 && state.passes < 3 && !canVida(state)) {
      state.passes++;
      state.turn = after(state.turn, 4);
    }
    if (state.bid && (state.passes >= 3 || state.vida === 4)) return begin(state);
    if (!state.bid && state.passes === 4) {
      const { options, seats, scores, results } = state;
      Object.assign(state, deal({ options, seats, scores, results, dealer: after(state.dealer, 4), deal: state.deal + 1 }, random, true));
    }
  },

  hidden(state, seat) {
    const trump = state.bid?.suit;
    return state.hands.flatMap((cards, s) => {
      if (s === seat) return [];
      const shown = state.melds[s]!.flatMap((m) => m.cards);
      if (state.pairSaid && s === state.pair) shown.push(`K${trump}`, `Q${trump}`);
      return [{ cards, known: [...new Set(shown)].filter((c) => cards.includes(c)), no: state.voids[s]! }];
    });
  },

  view: (state, seat) => ({
    ...trickView(state),
    trump: state.phase === "bidding" ? null : state.bid!.suit,
    bid: state.bid, vida: state.vida, calls: state.calls, melds: state.melds,
    pair: state.pairSaid || state.pair === seat ? state.pair : null,
    points: cardPoints(state), thrownIn: state.thrownIn,
  }),

  simple(state) {
    const { turn: seat, bid } = state;
    const hand = state.hands[seat]!;
    if (state.phase === "playing") {
      const cards = beloteLegal(hand, state.trick, bid!.suit, "trumps");
      return { type: "play", card: beloteCard(cards, state.trick, bid!.suit, seat, bid!.seat % 2 === seat % 2, gone(state)) };
    }
    if (canVida(state) && bid!.seat % 2 !== seat % 2 && state.vida === 0 && beloteHope(hand, bid!.suit) >= 100) return { type: "vida" };
    if (state.vida > 0) return { type: "pass" };
    const melds = meldsIn(hand).filter((m) => m.kind === "run" || FOURS[rankOf(m.cards[0]!)]).reduce((sum, m) => sum + meldPoints(m), 0);
    const helped = (suit: Suit) => (state.calls.some((c) => c.seat === after(seat, 4, 2) && typeof c.call === "object" && c.call.suit === suit) ? 18 : 0);
    const hope = (suit: Suit) => beloteHope(hand, suit) + melds * 0.8 + helped(suit);
    const suit = most(SUITS, hope);
    const next = bid ? bid.points + 10 : FIRST;
    if (hope(suit) < next || (bid && bid.seat % 2 === seat % 2 && bid.suit === suit)) return { type: "pass" };
    return { type: "bid", points: next, suit };
  },

  candidates(state) {
    if (state.phase === "playing") return rules.legal(state);
    const hand = state.hands[state.turn]!;
    const suits = [...SUITS].sort((a, b) => beloteHope(hand, b) - beloteHope(hand, a)).slice(0, 2);
    const next = state.bid ? state.bid.points + 10 : FIRST;
    return rules.legal(state).filter((m) => m.type !== "bid" || (suits.includes(m.suit) && m.points <= next + 20 && m.points <= beloteHope(hand, m.suit) + 70));
  },

  why(state, action) {
    if (action.type === "pass") return { key: state.bid && state.bid.seat % 2 === state.turn % 2 ? "passPartner" : "pass" };
    if (action.type === "vida") return { key: state.vida === 0 ? "vida" : "answer", n: state.bid!.points };
    if (action.type === "bid") return { key: "bid", n: state.hands[state.turn]!.filter((c) => suitOf(c) === action.suit).length, suit: action.suit };
    return beloteWhy(state.trick, action.card, state.bid!.suit, state.turn);
  },
  step: (state) => (state.phase === "bidding" ? state.calls.length : 1000 + state.tricks.length * 4 + state.trick.length),
  pause: (state) => (state.phase === "bidding" ? 1300 : trickPause(state)),
  deals: 24,
};

export const vida = makeGame(rules);
export type { Meld };
