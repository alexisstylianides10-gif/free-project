export const SUITS = ["S", "H", "D", "C"] as const;
export type Suit = (typeof SUITS)[number];

/** From low to high. T is 10. */
export const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K", "A"] as const;
export type Rank = (typeof RANKS)[number];
/** Rank then suit: "JS" is the jack of spades. */
export type Card = `${Rank}${Suit}`;

export const DECK: readonly Card[] = SUITS.flatMap((s) => RANKS.map((r): Card => `${r}${s}`));

export const rankOf = (card: Card) => card[0] as Rank;
export const suitOf = (card: Card) => card[1] as Suit;
/** From 0 for a 2 to 12 for an ace. */
export const heightOf = (card: Card) => RANKS.indexOf(rankOf(card));
export const isCard = (x: unknown): x is Card => (DECK as readonly unknown[]).includes(x);
export const isSuit = (x: unknown): x is Suit => (SUITS as readonly unknown[]).includes(x);
