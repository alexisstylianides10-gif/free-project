export const SUITS = ["S", "H", "D", "C"] as const;
export type Suit = (typeof SUITS)[number];

/** Low to high in the normal order, which is the order used for runs. T is 10. */
export const RANKS = ["7", "8", "9", "T", "J", "Q", "K", "A"] as const;
export type Rank = (typeof RANKS)[number];

/** Rank then suit: "JS" is the jack of spades. */
export type Card = `${Rank}${Suit}`;

export const DECK: readonly Card[] = SUITS.flatMap((s) => RANKS.map((r): Card => `${r}${s}`));

export const rankOf = (card: Card) => card[0] as Rank;
export const suitOf = (card: Card) => card[1] as Suit;
export const isCard = (x: unknown): x is Card => (DECK as readonly unknown[]).includes(x);
export const isSuit = (x: unknown): x is Suit => (SUITS as readonly unknown[]).includes(x);

const TRUMP_ORDER = "78QKTA9J";
const PLAIN_ORDER = "789JQKTA";
const TRUMP_POINTS: Record<Rank, number> = { J: 20, "9": 14, A: 11, T: 10, K: 4, Q: 3, "8": 0, "7": 0 };
const PLAIN_POINTS: Record<Rank, number> = { A: 11, T: 10, K: 4, Q: 3, J: 2, "9": 0, "8": 0, "7": 0 };

export const cardPoints = (card: Card, trump: Suit) =>
  (suitOf(card) === trump ? TRUMP_POINTS : PLAIN_POINTS)[rankOf(card)];

/** Strength within a trick. Cards that can never win (wrong suit) are -1. */
export function strength(card: Card, led: Suit, trump: Suit): number {
  if (suitOf(card) === trump) return 100 + TRUMP_ORDER.indexOf(rankOf(card));
  return suitOf(card) === led ? PLAIN_ORDER.indexOf(rankOf(card)) : -1;
}
