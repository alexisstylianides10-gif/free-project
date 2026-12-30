export const SUITS = ["S", "H", "D", "C"] as const;
export type Suit = (typeof SUITS)[number];

/** In the order of a run, ace low. T is 10. */
export const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K"] as const;
export type Rank = (typeof RANKS)[number];

export const JOKER = "XX";
/** Rank then suit: "JS" is the jack of spades. The two copies of a card are the same to everyone. */
export type Card = `${Rank}${Suit}` | typeof JOKER;

const PACK: readonly Card[] = SUITS.flatMap((s) => RANKS.map((r): Card => `${r}${s}`));
/** Two packs and four jokers. */
export const DECK: readonly Card[] = [...PACK, ...PACK, JOKER, JOKER, JOKER, JOKER];

/** Not for jokers, which have neither. */
export const rankOf = (card: Card) => card[0] as Rank;
export const suitOf = (card: Card) => card[1] as Suit;
export const isCard = (x: unknown): x is Card => x === JOKER || (PACK as readonly unknown[]).includes(x);

/** May stand for another card. A 2 can also be itself. */
export const isWild = (card: Card) => card === JOKER || card[0] === "2";

/** The card at a place in a run: 1 is the low ace, 14 the high one. */
export const cardAt = (place: number, suit: Suit): Card => `${RANKS[(place - 1) % 13]!}${suit}`;

export function cardPoints(card: Card): number {
  if (card === JOKER) return 20;
  if (card[0] === "A") return 15;
  return "34567".includes(card[0]!) ? 5 : 10;
}

export const pointsIn = (cards: readonly Card[]) => cards.reduce((sum, c) => sum + cardPoints(c), 0);

/** `cards` without one copy of each of `taken`. Null if one of them is not there. */
export function without(cards: readonly Card[], taken: readonly Card[]): Card[] | null {
  const left = [...cards];
  for (const card of taken) {
    const i = left.indexOf(card);
    if (i === -1) return null;
    left.splice(i, 1);
  }
  return left;
}
