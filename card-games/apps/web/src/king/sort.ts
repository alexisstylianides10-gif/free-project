import { type Card, type Suit, heightOf, suitOf } from "@cards/king";

const SUIT_ORDER: Suit[] = ["S", "H", "C", "D"];

/** Suits together with colours alternating, highest first, trumps before the rest. */
export function sortHand(hand: readonly Card[], trump: Suit | null): Card[] {
  const place = (card: Card) => (suitOf(card) === trump ? -1 : SUIT_ORDER.indexOf(suitOf(card)));
  return [...hand].sort((a, b) => place(a) - place(b) || heightOf(b) - heightOf(a));
}
