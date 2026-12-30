import { type Card, RANKS, type Suit, rankOf, suitOf } from "@cards/agonia";

/** Red and black by turns, so that suits are easy to tell apart. */
const ORDER: readonly Suit[] = ["S", "H", "C", "D"];
/** By suit, since that is what mostly has to fit. */
export const sortHand = (hand: readonly Card[]): Card[] =>
  [...hand].sort((a, b) => ORDER.indexOf(suitOf(a)) - ORDER.indexOf(suitOf(b)) || RANKS.indexOf(rankOf(a)) - RANKS.indexOf(rankOf(b)));
