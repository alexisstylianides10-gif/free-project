import { type Card, RANKS, SUITS, rankOf, suitOf } from "@cards/xeri";

/** Equal ranks together, since only they matter here. */
export const sortHand = (hand: readonly Card[]): Card[] =>
  [...hand].sort((a, b) => RANKS.indexOf(rankOf(a)) - RANKS.indexOf(rankOf(b)) || SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)));
