import { type Card, type Suit, rankOf, strength, suitOf } from "@cards/pilotta";

const SUIT_ORDER: Suit[] = ["S", "H", "C", "D"];

/** Suits together with colours alternating, strongest card first, trumps first. */
export function sortHand(hand: Card[], trump: Suit | undefined): Card[] {
  const place = (s: Suit) => (s === trump ? -1 : SUIT_ORDER.indexOf(s));
  return [...hand].sort(
    (a, b) =>
      place(suitOf(a)) - place(suitOf(b)) ||
      strength(b, suitOf(b), trump ?? suitOf(b)) * (trump ? 1 : 0) - strength(a, suitOf(a), trump ?? suitOf(a)) * (trump ? 1 : 0) ||
      "AKQJT987".indexOf(rankOf(a)) - "AKQJT987".indexOf(rankOf(b)),
  );
}
