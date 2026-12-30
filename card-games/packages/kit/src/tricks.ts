import { type Card, type Suit, heightOf, suitOf } from "./cards.ts";

export interface Play {
  seat: number;
  card: Card;
}
export type Height = (card: Card, trump: Suit | null) => number;

/** How strong a card is in a trick. Below 0 it cannot win. */
export function strength(card: Card, led: Suit, trump: Suit | null, height: Height = heightOf): number {
  if (suitOf(card) === trump) return 100 + height(card, trump);
  return suitOf(card) === led ? height(card, trump) : -1;
}

export function winnerOf(trick: readonly Play[], trump: Suit | null, height: Height = heightOf): Play {
  const led = suitOf(trick[0]!.card);
  return trick.reduce((best, p) => (strength(p.card, led, trump, height) > strength(best.card, led, trump, height) ? p : best));
}

/** Whether a card would be winning if it were played now. */
export const wouldWin = (trick: readonly Play[], card: Card, trump: Suit | null, height: Height = heightOf) =>
  trick.length === 0 || winnerOf([...trick, { seat: -1, card }], trump, height).seat === -1;

/** Cards that may be played by players who must follow suit, and must trump if `ruff`. */
export function following(hand: readonly Card[], trick: readonly Play[], trump: Suit | null, ruff: boolean): Card[] {
  const led = trick[0] && suitOf(trick[0].card);
  if (!led) return [...hand];
  const same = hand.filter((c) => suitOf(c) === led);
  if (same.length > 0) return same;
  const trumps = ruff && trump ? hand.filter((c) => suitOf(c) === trump) : [];
  return trumps.length > 0 ? trumps : [...hand];
}

/** Notes which suits a player has shown not to have. */
export function noteVoid(voids: Suit[], trick: readonly Play[], card: Card, trump: Suit | null, ruff: boolean) {
  const led = trick[0] && suitOf(trick[0].card);
  if (!led || suitOf(card) === led) return;
  const add = (suit: Suit) => !voids.includes(suit) && voids.push(suit);
  add(led);
  if (ruff && trump && suitOf(card) !== trump) add(trump);
}

export const least = <T>(items: readonly T[], worth: (item: T) => number): T => items.reduce((a, b) => (worth(b) < worth(a) ? b : a));
export const most = <T>(items: readonly T[], worth: (item: T) => number): T => items.reduce((a, b) => (worth(b) > worth(a) ? b : a));

/** What a game with tricks keeps in its state. */
export interface TrickState {
  trick: Play[];
  /** All finished tricks of this hand. */
  tricks: Play[][];
  /** Tricks won, by seat. */
  won: number[];
  /** Suits that a seat has shown not to have. */
  voids: Suit[][];
}
export const noTricks = (seats: number): TrickState => ({ trick: [], tricks: [], won: Array<number>(seats).fill(0), voids: Array.from({ length: seats }, () => []) });
/** What everyone at the table sees of the tricks. */
export const trickView = (state: TrickState) => ({ trick: state.trick, lastTrick: state.tricks.at(-1) ?? null, tricksWon: state.won });
/** A finished trick stays on the table for a moment. */
export const trickPause = ({ trick, tricks }: TrickState) => (trick.length > 0 ? 750 : tricks.length > 0 ? 2100 : 1500);
export const gone = (state: TrickState): Card[] => state.tricks.flat().map((p) => p.card);
