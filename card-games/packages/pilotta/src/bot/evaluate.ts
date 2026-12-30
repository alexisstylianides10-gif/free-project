import { type Card, SUITS, type Suit, suitOf } from "../cards.ts";

/** Parts of a hand that matter when naming `trump`. */
export function features(hand: readonly Card[], trump: Suit): number[] {
  const has = (r: string, s: Suit = trump) => (hand.includes(`${r}${s}` as Card) ? 1 : 0);
  const side = SUITS.filter((s) => s !== trump);
  const trumps = hand.filter((c) => suitOf(c) === trump).length;
  return [
    1,
    trumps,
    has("J"),
    has("9"),
    has("J") * has("9"),
    has("A"),
    has("T"),
    side.reduce((n, s) => n + has("A", s), 0),
    side.reduce((n, s) => n + has("A", s) * has("T", s), 0),
    trumps > 1 ? side.filter((s) => !hand.some((c) => suitOf(c) === s)).length : 0,
  ];
}

/** Fitted by tools/fit-bidding.ts on 12,000 random deals, in the order above. */
const WEIGHTS = [38.6, 9.6, 20.8, 14.2, -0.1, 7.8, 3.5, 9.9, 1.7, 5.2];

/** Trick points this hand's team can expect, on average, with `trump`. */
export const expectedPoints = (hand: readonly Card[], trump: Suit) =>
  features(hand, trump).reduce((sum, x, i) => sum + x * WEIGHTS[i]!, 0);
