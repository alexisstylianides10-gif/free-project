import { type RandomInt, shuffle } from "@cards/core";
import { type Base, type BaseState, type Card, type Play, type Rules, type Suit, type TrickState, after, alone, drop, finish, following, heightOf, isCard, least, makeGame, most, noTricks, noteVoid, pack, suitOf, trickPause, trickView, winnerOf, wouldWin } from "@cards/kit";

export interface Options {
  /** What each player puts in the pot. */
  kasa: 10 | 5 | 30;
}
/** A contract is a number: 0 is six spades, 4 is six without trumps, 5 is seven spades, and so on. */
export type Action =
  | { type: "pass" | "in" | "out" | "alone" | "together" }
  | { type: "bid" | "name"; contract: number }
  | { type: "discard" | "play"; card: Card };

export interface State extends BaseState<Options>, TrickState {
  phase: "bidding" | "discarding" | "naming" | "answering" | "calling" | "playing" | "handOver" | "gameOver";
  bid: { seat: number; contract: number } | null;
  /** Seats that have passed in the bidding. */
  passed: number[];
  /** The two cards on the table, and later the buyer's two discards. */
  talon: Card[];
  contract: number | null;
  /** Defenders' answers: true to play. */
  answers: (boolean | null)[];
  /** The defender who has called the other to play along. */
  caller: number | null;
  /** What is left in the pot, in tens. */
  pot: number;
  thrownIn: boolean;
}

export interface View {
  trick: Play[];
  lastTrick: Play[] | null;
  tricksWon: number[];
  bid: { seat: number; contract: number } | null;
  passed: number[];
  contract: number | null;
  answers: (boolean | null)[];
  caller: number | null;
  /** What this player, as the buyer, has put away. */
  discards: Card[];
  /** Tricks each defender has to make. */
  duties: number[] | null;
  pot: number;
  thrownIn: boolean;
}

const STRAINS = ["S", "C", "D", "H", null] as const;
export const CONTRACTS = 25;
/** Hands after which a game ends, whatever is left in the pot. */
export const LONGEST = 40;
export const tricksOf = (contract: number) => 6 + Math.floor(contract / 5);
export const trumpOf = (contract: number): Suit | null => STRAINS[contract % 5]!;
/** What a contract is worth, for each trick and, times ten, for the pot. */
export const worthOf = (contract: number) => {
  const n = tricksOf(contract);
  if (n === 6) return 2 + (contract % 5);
  return trumpOf(contract) === null && n < 10 ? n + 1 : n;
};
/** What the first and the second defender have to make, when both play. */
export const DUTIES: Record<number, [number, number]> = { 6: [2, 2], 7: [2, 1], 8: [1, 1], 9: [1, 0], 10: [0, 0] };

export interface Facts {
  contract: number;
  buyer: number;
  won: readonly number[];
  answers: readonly (boolean | null)[];
  caller: number | null;
  pot: number;
}
/** RULES-PREFA.md section 7. Gives the changes by seat and what happens to the pot. */
export function settle({ contract, buyer, won, answers, caller, pot }: Facts) {
  const v = worthOf(contract);
  const n = tricksOf(contract);
  const gains = [0, 0, 0];
  const defenders = [after(buyer, 3), after(buyer, 3, 2)];
  const inPlay = defenders.filter((s) => answers[s] || caller !== null);
  if (inPlay.length === 0) {
    const paid = Math.min(v, pot);
    gains[buyer] = 10 * paid;
    return { gains, pot: pot - paid, note: "unplayed" };
  }
  const short = n - won[buyer]!;
  if (short > 0) {
    const times = short === 1 ? 1 : 2;
    gains[buyer]! -= 10 * v * times;
    for (const s of inPlay) {
      const paid = won[s]! * v * times;
      gains[buyer]! -= paid;
      gains[caller ?? s]! += paid;
    }
    return { gains, pot: pot + v * times, note: short === 1 ? "in" : "solo" };
  }
  const duties = defenders.map((_, i) => DUTIES[n]![i]!);
  const made = won[defenders[0]!]! + won[defenders[1]!]!;
  // The defenders who answer for tricks, with what they owe and what they made.
  const answering =
    caller !== null
      ? [{ seat: caller, duty: duties[0]! + duties[1]!, made }]
      : inPlay.length === 1
        ? [{ seat: inPlay[0]!, duty: duties[0]!, made: won[inPlay[0]!]! }]
        : defenders.map((seat, i) => ({ seat, duty: duties[i]!, made: won[seat]! }));
  const enough = made >= answering.reduce((sum, a) => sum + a.duty, 0);
  let failed = false;
  for (const { seat, duty, made: own } of answering) {
    const missing = enough ? 0 : duty - own;
    if (missing > 0) {
      failed = true;
      const paid = missing === 1 ? 10 * v - v * own : 20 * v;
      gains[seat]! -= paid;
      gains[buyer]! += paid;
    } else {
      gains[seat]! += v * own;
      gains[buyer]! -= v * own;
    }
  }
  if (failed) return { gains, pot, note: "defenceIn" };
  const paid = Math.min(v, pot);
  gains[buyer]! += 10 * paid;
  return { gains, pot: pot - paid, note: "made" };
}

function deal(base: Base<Options> & { pot: number }, random: RandomInt, thrownIn = false): State {
  const deck = shuffle(pack("7"), random);
  return {
    ...base, ...noTricks(3), version: 0, phase: "bidding", turn: after(base.dealer, 3),
    hands: Array.from({ length: 3 }, () => deck.splice(0, 10)), talon: deck,
    bid: null, passed: [], contract: null, answers: [null, null, null], caller: null, thrownIn,
  };
}

/** The lowest bid a seat can make. Whoever spoke first may hold the same bid. */
function nextBid({ bid, turn, dealer }: State): number {
  if (!bid) return 0;
  const order = (seat: number) => (seat - dealer + 2) % 3;
  return order(turn) < order(bid.seat) ? bid.contract : bid.contract + 1;
}
const isActive = (state: State, seat: number) => seat === state.bid!.seat || state.answers[seat] === true || state.caller !== null;
const nextActive = (state: State, seat: number) => [1, 2, 3].map((i) => after(seat, 3, i)).find((s) => isActive(state, s))!;
const need = (state: State) => (state.caller === null && state.answers.filter(Boolean).length === 1 ? 2 : 3);

function close(state: State) {
  const { gains, pot, note } = settle({ contract: state.contract!, buyer: state.bid!.seat, won: state.won, answers: state.answers, caller: state.caller, pot: state.pot });
  // The pot never holds more than it began with, so that a game comes to an end.
  state.pot = Math.min(pot, state.options.kasa * 3);
  finish(state, { gains, rows: [{ key: "tricks", values: [...state.won] }], note: { key: note, side: state.bid!.seat, n: state.contract! } }, () => pot <= 0 || state.results.length >= LONGEST);
}
function begin(state: State) {
  state.phase = "playing";
  state.turn = nextActive(state, state.dealer);
}

/** Roughly how many tricks a hand makes. */
export function hope(hand: readonly Card[], trump: Suit | null, buying: boolean): number {
  let tricks = 0;
  for (const suit of ["S", "H", "D", "C"] as const) {
    const own = hand.filter((c) => suitOf(c) === suit).map(heightOf);
    const has = (h: number) => own.includes(h);
    if (suit === trump && buying) {
      tricks += (has(12) ? 1 : 0) + (has(11) ? (has(12) || own.length > 2 ? 1 : 0.6) : 0) + (has(10) ? (own.length > 3 ? 0.9 : 0.5) : 0) + Math.max(0, own.length - 3) * 0.95;
    } else {
      const long = own.length > 5 ? 0.4 : 1;
      tricks += (has(12) ? 0.95 * long : 0) + (has(11) && own.length > 1 ? (has(12) ? 0.85 : 0.55) * long : 0) + (has(10) && own.length > 2 ? 0.25 : 0);
      if (buying && trump === null) tricks += Math.max(0, own.length - 4) * (has(12) ? 0.8 : 0.2);
    }
  }
  return tricks;
}
const bestStrain = (hand: readonly Card[], from: readonly (Suit | null)[] = STRAINS) => most(from, (s) => hope(hand, s, true) - (s === null ? 0.6 : 0));

const rules: Rules<State, Action, View, Options> = {
  id: "prefa",
  seats: [3],
  teamOf: alone,
  options: { kasa: [10, 5, 30] },
  parse: ({ type, contract, card }) => {
    if (type === "pass" || type === "in" || type === "out" || type === "alone" || type === "together") return { type };
    if ((type === "bid" || type === "name") && typeof contract === "number") return { type, contract };
    return (type === "discard" || type === "play") && isCard(card) ? { type, card } : null;
  },
  deal: (base, random, before) => deal({ ...base, pot: before ? before.pot : base.options.kasa * 3 }, random),

  legal(state) {
    const hand = state.hands[state.turn]!;
    switch (state.phase) {
      case "bidding": {
        const contract = nextBid(state);
        return contract < CONTRACTS ? [{ type: "pass" }, { type: "bid", contract }] : [{ type: "pass" }];
      }
      case "discarding":
        return hand.map((card) => ({ type: "discard", card }));
      case "naming":
        return Array.from({ length: CONTRACTS - state.bid!.contract }, (_, i) => ({ type: "name", contract: state.bid!.contract + i }));
      case "answering":
        return [{ type: "in" }, { type: "out" }];
      case "calling":
        return [{ type: "alone" }, { type: "together" }];
      default:
        return following(hand, state.trick, trumpOf(state.contract!), true).map((card) => ({ type: "play", card }));
    }
  },

  perform(state, action, random) {
    const seat = state.turn;
    const hand = state.hands[seat]!;
    switch (action.type) {
      case "pass":
      case "bid": {
        if (action.type === "bid") state.bid = { seat, contract: action.contract };
        else state.passed.push(seat);
        if (state.passed.length === 3) {
          const { options, seats, scores, results, pot } = state;
          Object.assign(state, deal({ options, seats, scores, results, pot, dealer: after(state.dealer, 3), deal: state.deal + 1 }, random, true));
          return;
        }
        if (state.bid && state.passed.length === 2) {
          state.turn = state.bid.seat;
          state.hands[state.turn]!.push(...state.talon.splice(0));
          state.phase = "discarding";
          return;
        }
        do state.turn = after(state.turn, 3);
        while (state.passed.includes(state.turn));
        return;
      }
      case "discard":
        drop(hand, action.card);
        state.talon.push(action.card);
        if (state.talon.length === 2) state.phase = "naming";
        return;
      case "name":
        state.contract = action.contract;
        state.phase = "answering";
        state.turn = after(seat, 3);
        return;
      case "in":
      case "out": {
        state.answers[seat] = action.type === "in";
        const buyer = state.bid!.seat;
        if (seat === after(buyer, 3)) {
          state.turn = after(seat, 3);
          return;
        }
        const playing = state.answers.flatMap((a, s) => (a ? [s] : []));
        if (playing.length === 0) return close(state);
        if (playing.length === 2) return begin(state);
        state.phase = "calling";
        state.turn = playing[0]!;
        return;
      }
      case "together":
      case "alone":
        if (action.type === "together") state.caller = seat;
        return begin(state);
      case "play": {
        const trump = trumpOf(state.contract!);
        noteVoid(state.voids[seat]!, state.trick, action.card, trump, true);
        drop(hand, action.card);
        state.trick.push({ seat, card: action.card });
        if (state.trick.length < need(state)) {
          state.turn = nextActive(state, seat);
          return;
        }
        state.turn = winnerOf(state.trick, trump).seat;
        state.won[state.turn]!++;
        state.tricks.push(state.trick);
        state.trick = [];
        if (state.tricks.length === 10) close(state);
      }
    }
  },

  hidden: (state, seat) => [
    ...state.hands.flatMap((cards, s) => (s === seat ? [] : [{ cards, no: state.voids[s]! }])),
    ...(state.bid?.seat === seat && state.phase !== "bidding" ? [] : [{ cards: state.talon }]),
  ],

  view: (state, seat) => ({
    ...trickView(state),
    bid: state.bid, passed: state.passed, contract: state.contract, answers: state.answers, caller: state.caller,
    discards: state.phase !== "bidding" && state.bid?.seat === seat ? state.talon : [],
    duties: state.contract === null ? null : DUTIES[tricksOf(state.contract)]!,
    pot: state.pot, thrownIn: state.thrownIn,
  }),

  simple(state) {
    const seat = state.turn;
    const hand = state.hands[seat]!;
    switch (state.phase) {
      case "bidding": {
        const contract = nextBid(state);
        const strain = bestStrain(hand);
        // The two cards on the table are worth something too.
        const most6 = Math.floor(hope(hand, strain, true) + 0.75);
        const top = most6 < 6 ? -1 : (Math.min(most6, 10) - 6) * 5 + STRAINS.indexOf(strain);
        return contract <= top ? { type: "bid", contract } : { type: "pass" };
      }
      case "discarding": {
        const strain = bestStrain(hand);
        return { type: "discard", card: most(hand, (c) => hope(hand.filter((o) => o !== c), strain, true) * 10 - heightOf(c) / 10 - (suitOf(c) === strain ? 5 : 0)) };
      }
      case "naming": {
        const { contract } = state.bid!;
        const all = Array.from({ length: CONTRACTS - contract }, (_, i) => contract + i);
        return { type: "name", contract: most(all, (c) => Math.min(0, hope(hand, trumpOf(c), true) + 0.4 - tricksOf(c)) * 20 + worthOf(c) / 4) };
      }
      case "answering": {
        const second = seat !== after(state.bid!.seat, 3);
        const duty = DUTIES[tricksOf(state.contract!)]![second && state.answers[after(state.bid!.seat, 3)] ? 1 : 0]!;
        return { type: hope(hand, trumpOf(state.contract!), false) >= duty - 0.2 ? "in" : "out" };
      }
      case "calling": {
        const [a, b] = DUTIES[tricksOf(state.contract!)]!;
        return { type: hope(hand, trumpOf(state.contract!), false) + 0.7 >= a + b ? "together" : "alone" };
      }
      default:
        return { type: "play", card: trickCard(state) };
    }
  },

  candidates(state) {
    const moves = rules.legal(state);
    const hand = state.hands[state.turn]!;
    if (state.phase === "discarding") {
      const strain = bestStrain(hand);
      const loss = (c: Card) => hope(hand, strain, true) - hope(hand.filter((o) => o !== c), strain, true) + heightOf(c) / 100 + (suitOf(c) === strain ? 1 : 0);
      return [...hand].sort((a, b) => loss(a) - loss(b)).slice(0, 5).map((card) => ({ type: "discard", card }));
    }
    if (state.phase !== "naming") return moves;
    const fair = moves.filter((m) => m.type === "name" && hope(hand, trumpOf(m.contract), true) + 1.6 >= tricksOf(m.contract));
    return fair.length > 0 ? fair.slice(0, 8) : moves.slice(0, 5);
  },

  why(state, action) {
    const hand = state.hands[state.turn]!;
    switch (action.type) {
      case "bid":
        return { key: "bid", n: Math.max(6, Math.round(hope(hand, bestStrain(hand), true) + 0.5)), suit: bestStrain(hand) ?? "N" };
      case "name":
        return { key: "name", n: tricksOf(action.contract), suit: trumpOf(action.contract) ?? "N" };
      case "discard":
        return { key: "discard", card: action.card };
      case "in":
      case "out":
        return { key: action.type, n: Math.round(hope(hand, trumpOf(state.contract!), false)) };
      case "play": {
        const { trick } = state;
        const trump = trumpOf(state.contract!);
        const buyer = state.bid!.seat;
        if (trick.length === 0) return { key: suitOf(action.card) === trump ? "leadTrump" : heightOf(action.card) >= 11 ? "leadHigh" : "leadLow", card: action.card };
        if (!wouldWin(trick, action.card, trump)) return { key: state.turn !== buyer && winnerOf(trick, trump).seat !== buyer ? "partner" : "cheap", card: action.card };
        return { key: suitOf(action.card) === trump && suitOf(trick[0]!.card) !== trump ? "ruff" : "win", card: action.card };
      }
      default:
        return { key: action.type };
    }
  },
  step(state) {
    const phases = ["bidding", "discarding", "naming", "answering", "calling", "playing"];
    const bids = state.phase === "bidding" ? state.passed.length * 30 + (state.bid ? state.bid.contract + 1 : 0) + state.turn * 200 : 0;
    // Putting two cards away and naming the contract are one turn.
    const phase = state.phase === "naming" ? 1 : phases.indexOf(state.phase);
    return phase * 1000 + bids + (state.phase === "answering" ? state.turn : 0) + state.tricks.length * 3 + state.trick.length;
  },
  pause: (state) => (state.phase === "playing" ? trickPause(state) : 1300),
  deals: 30,
};

function trickCard(state: State): Card {
  const { trick, turn: seat } = state;
  const trump = trumpOf(state.contract!);
  const cards = following(state.hands[seat]!, trick, trump, true);
  if (cards.length === 1) return cards[0]!;
  const buyer = state.bid!.seat;
  const isTrump = (c: Card) => suitOf(c) === trump;
  const cheap = (c: Card) => heightOf(c) + (isTrump(c) ? 20 : 0);
  if (trick.length === 0) {
    const played = new Set(state.tricks.flat().map((p) => p.card));
    const hand = state.hands[seat]!;
    const master = (c: Card) => pack("7").every((o) => suitOf(o) !== suitOf(c) || heightOf(o) <= heightOf(c) || played.has(o) || hand.includes(o));
    const masters = cards.filter(master);
    if (seat === buyer) {
      const trumps = cards.filter(isTrump);
      const left = pack("7").filter((c) => isTrump(c) && !played.has(c) && !hand.includes(c)).length;
      if (left > 0 && trumps.length > 2) return most(trumps, heightOf);
      if (masters.length > 0) return most(masters, (c) => (isTrump(c) ? 0 : 10) + heightOf(c));
      return least(cards, cheap);
    }
    const aces = masters.filter((c) => !isTrump(c));
    if (aces.length > 0) return most(aces, heightOf);
    return least(cards, cheap);
  }
  const winning = cards.filter((c) => wouldWin(trick, c, trump));
  const best = winnerOf(trick, trump).seat;
  const lastToPlay = trick.length === need(state) - 1;
  if (seat !== buyer && best !== buyer && (lastToPlay || trick.some((p) => p.seat === buyer))) return least(cards, cheap);
  if (winning.length === 0) return least(cards, cheap);
  if (lastToPlay || suitOf(trick[0]!.card) !== suitOf(winning[0]!)) return least(winning, cheap);
  const top = most(winning, heightOf);
  return heightOf(top) >= 11 ? top : least(cards, cheap);
}

export const prefa = makeGame(rules);
