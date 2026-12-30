export const SUITS = ["S", "H", "D", "C"] as const;
export type Suit = (typeof SUITS)[number];

/** From low to high. T is 10. */
export const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K", "A"] as const;
/** Rank then suit: "JS" is the jack of spades. A joker is XX. */
export type Card = string;

export const JOKER: Card = "XX";
/** Stands for a card that the player who looks at it does not know. */
export const UNKNOWN: Card = "??";

export const pack = (lowest = "2"): Card[] => SUITS.flatMap((s) => RANKS.slice(RANKS.indexOf(lowest as "2")).map((r) => `${r}${s}`));
const ALL = new Set([...pack(), JOKER]);

export const rankOf = (card: Card) => card[0]!;
export const suitOf = (card: Card) => card[1] as Suit;
/** From 0 for a 2 to 12 for an ace. */
export const heightOf = (card: Card) => RANKS.indexOf(card[0] as "2");
export const isCard = (x: unknown): x is Card => typeof x === "string" && ALL.has(x);
export const isSuit = (x: unknown): x is Suit => (SUITS as readonly unknown[]).includes(x);

/** Takes one copy of a card out of a list. False if it is not there. */
export function drop(cards: Card[], card: Card): boolean {
  const at = cards.indexOf(card);
  if (at !== -1) cards.splice(at, 1);
  return at !== -1;
}
