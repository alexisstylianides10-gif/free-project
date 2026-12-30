import { type Card, type Rank, type Suit, rankOf, suitOf } from "./cards.ts";

export const HAND = 7;
/** The game ends after the round in which somebody reaches this. */
export const TARGET = 100;
/** Cards to draw for each 7. */
export const PER_SEVEN = 2;

/** 7, 8, 9 and ace do something. They can't start the pile, and can't be anyone's last card. */
export const isSpecial = (card: Card) => "789A".includes(rankOf(card));

/** What a card must fit. */
export interface Spot {
  top: Card;
  /** The suit of the top card, or the one chosen with an ace. */
  suit: Suit;
  /** Cards the next player must draw because of 7s, unless they answer with a 7. */
  due: number;
}

/** Whether a card may be played from a hand of this size. */
export function fits(card: Card, { top, suit, due }: Spot, handSize: number): boolean {
  if (handSize === 1 && isSpecial(card)) return false;
  const rank = rankOf(card);
  if (due > 0) return rank === "7";
  if (rank === "A") return rankOf(top) !== "A";
  return suitOf(card) === suit || rank === rankOf(top);
}

const VALUES: Partial<Record<Rank, number>> = { A: 11, T: 10, J: 10, Q: 10, K: 10 };
export const pointsOf = (card: Card) => VALUES[rankOf(card)] ?? Number(rankOf(card));
export const worth = (cards: readonly Card[]) => cards.reduce((sum, c) => sum + pointsOf(c), 0);
