export const SUITS = ["S", "H", "D", "C"] as const;
export type Suit = (typeof SUITS)[number];

/** T is 10. */
export const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K"] as const;
export type Rank = (typeof RANKS)[number];
/** Rank then suit: "JS" is the jack of spades. */
export type Card = `${Rank}${Suit}`;

export const DECK: readonly Card[] = SUITS.flatMap((s) => RANKS.map((r): Card => `${r}${s}`));

export const rankOf = (card: Card) => card[0] as Rank;
export const suitOf = (card: Card) => card[1] as Suit;
export const isCard = (x: unknown): x is Card => (DECK as readonly unknown[]).includes(x);
export const isSuit = (x: unknown): x is Suit => (SUITS as readonly unknown[]).includes(x);
