import type { RandomInt } from "@cards/core";
import { type Card, SUITS, type Suit, rankOf, suitOf } from "../cards.ts";
import type { Action } from "../game.ts";
import { PER_SEVEN, type Spot, fits, isSpecial, pointsOf, worth } from "../rules.ts";

/** The suit I hold most of. Cards that can't be my last one count less. */
export function bestSuit(hand: readonly Card[]): Suit {
  const weight = { S: 0, H: 0, D: 0, C: 0 };
  for (const c of hand) if (rankOf(c) !== "A") weight[suitOf(c)] += isSpecial(c) ? 0.8 : 1 + pointsOf(c) / 100;
  return SUITS.reduce((a, b) => (weight[b] > weight[a] ? b : a));
}

/** How much each thing about a card counts. */
export interface Weights {
  points: number;
  /** Points when somebody is about to finish. */
  pointsLate: number;
  /** For each card of the same suit, or the same rank, that stays in my hand. */
  sameSuit: number;
  sameRank: number;
  /** Leaves me with nothing I could finish with. */
  noPlain: number;
  ace: number;
  aceLate: number;
  seven: number;
  sevenLate: number;
  /** Playing again, with a card that fits next or without one. */
  again: number;
  againAlone: number;
  skip: number;
  skipLate: number;
}
/** Found by tools/tune.ts, which lets changed weights play against the best so far. */
export const WEIGHTS: Weights = {
  points: 0.73, pointsLate: 1.23, sameSuit: 1.37, sameRank: 0.55, noPlain: -7, ace: -16.1, aceLate: -6.7, seven: -0.2, sevenLate: 9, again: 8.1, againAlone: -2, skip: 1.8, skipLate: 12.3,
};

/** How good a card looks by simple rules. `next` is how many cards the next player holds, `fewest` the least among the others. */
function appeal(card: Card, hand: readonly Card[], next: number, fewest: number, seats: number, w: Weights): number {
  const rank = rankOf(card);
  let same = 0, equal = 0, plain = 0;
  for (const c of hand) {
    if (c === card) continue;
    if (suitOf(c) === suitOf(card) && rankOf(c) !== "A") same++;
    if (rankOf(c) === rank) equal++;
    if (!isSpecial(c)) plain++;
  }
  const late = fewest <= 2;
  let value = pointsOf(card) * (late ? w.pointsLate : w.points);
  if (plain === 0 && !isSpecial(card)) value += w.noPlain;
  if (rank === "A") return value + (late || hand.length <= 3 ? w.aceLate : w.ace);
  value += same * w.sameSuit + equal * w.sameRank;
  if (rank === "7") value += next <= 2 ? w.sevenLate : w.seven;
  if (rank === "8" || (rank === "9" && seats === 2)) value += same + equal > 0 ? w.again : w.againAlone;
  else if (rank === "9") value += next <= 2 ? w.skipLate : w.skip;
  return value;
}

export interface Table {
  hands: Card[][];
  spot: Spot;
  turn: number;
}

/** A sensible card by simple rules, or null if nothing fits. */
export function simple({ hands, spot, turn }: Table, weights = WEIGHTS): Card | null {
  const hand = hands[turn]!;
  const seats = hands.length;
  const next = hands[(turn + 1) % seats]!.length;
  let fewest = 99;
  for (let s = 0; s < seats; s++) if (s !== turn) fewest = Math.min(fewest, hands[s]!.length);
  let best: Card | null = null;
  let most = -Infinity;
  for (const card of hand) {
    if (!fits(card, spot, hand.length)) continue;
    const value = appeal(card, hand, next, fewest, seats, weights);
    if (value > most) [best, most] = [card, value];
  }
  return best;
}

/** Turns after which an imagined round is cut off and counted as it stands. */
const LIMIT = 48;

/**
 * Plays an imagined round on by simple rules, starting with `first`, and returns
 * how many more points the others are left with than I am. Changes what it is given.
 */
export function playOut({ hands, deck, pile, spot, turn, drew }: Table & { deck: Card[]; pile: Card[]; drew: boolean }, first: Action, random: RandomInt): number {
  const me = turn;
  const seats = hands.length;
  let next: Action | null = first;
  let { top, suit, due } = spot;
  // Used when the pack runs out. Its order is as good as random here.
  const used = pile.slice(0, -1);
  const draw = (count: number) => {
    for (; count > 0; count--) {
      const card = deck.pop() ?? used.splice(random(used.length || 1), 1)[0];
      if (card) hands[turn]!.push(card);
    }
  };
  for (let i = 0; i < LIMIT; i++) {
    const hand = hands[turn]!;
    let card: Card | null;
    let chosen: Suit | undefined;
    if (next?.type === "play") [card, chosen] = [next.card, next.suit];
    else if (next) card = null;
    else card = simple({ hands, spot: { top, suit, due }, turn });
    const passing = next?.type === "pass";
    next = null;
    if (!card && due > 0) {
      draw(due);
      due = 0;
      drew = false;
      card = simple({ hands, spot: { top, suit, due }, turn });
    }
    if (!card && !drew && !passing) {
      draw(1);
      card = simple({ hands, spot: { top, suit, due }, turn });
    }
    drew = false;
    if (!card) {
      turn = (turn + 1) % seats;
      continue;
    }
    hand.splice(hand.indexOf(card), 1);
    used.push(top);
    top = card;
    if (hand.length === 0) break;
    const rank = rankOf(card);
    suit = rank === "A" ? (chosen ?? bestSuit(hand)) : suitOf(card);
    if (rank === "7") due += PER_SEVEN;
    turn = (turn + (rank === "8" ? 0 : rank === "9" ? 2 : 1)) % seats;
  }
  let others = 0;
  for (let s = 0; s < seats; s++) if (s !== me) others += worth(hands[s]!);
  return others / (seats - 1) - worth(hands[me]!);
}
