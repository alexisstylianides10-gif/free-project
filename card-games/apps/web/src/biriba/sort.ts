import { type Card, JOKER, RANKS, rankOf, suitOf } from "@cards/biriba";

export type Order = "suit" | "rank";
/** Red and black suits take turns. Aces go after kings, 2s and jokers at the end when sorted by rank. */
const SUITS = "SHCD";
const place = (card: Card) => (rankOf(card) === "A" ? 13 : RANKS.indexOf(rankOf(card)));

function worth(card: Card, order: Order): number {
  if (card === JOKER) return 1000;
  const suit = SUITS.indexOf(suitOf(card));
  if (order === "suit") return suit * 20 + place(card);
  return (rankOf(card) === "2" ? 20 : place(card)) * 4 + suit;
}

/** The hand in order. Twins are told apart by a number, so that each can be picked by itself. */
export function sortHand(hand: readonly Card[], order: Order): { card: Card; key: string }[] {
  const sorted = [...hand].sort((a, b) => worth(a, order) - worth(b, order));
  return sorted.map((card, i) => ({ card, key: `${card}${i - sorted.indexOf(card)}` }));
}
