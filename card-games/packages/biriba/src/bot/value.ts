import { type Card, JOKER, RANKS, type Suit, cardPoints, isWild, rankOf, suitOf } from "../cards.ts";
import { type Group, BIRIBA, FULL, bonusOfSize } from "./sizes.ts";

/** How much a bot thinks things are worth, in points. Tuned by letting bots play each other (tools/tournament.ts). */
export interface Taste {
  /** Chance that a group of 3, 4, 5, 6 cards still becomes a biriba, early in the hand. */
  grow: readonly number[];
  /** Chance that a biriba run still becomes a full one, for each card it is short. */
  full: number;
  /** A card next to another of its suit, one with a gap, and one of the same rank. */
  near: number;
  gap: number;
  twin: number;
  joker: number;
  two: number;
  /** Share of a card's points that counts against it while it is in hand. */
  burden: number;
  /** Getting rid of all cards to take the biribaki. */
  biribaki: number;
  /** For each card fewer in hand, once the team has a biriba. */
  slim: number;
  /** How much what the others gain from a discard matters. */
  danger: number;
  /** For each card in the pile that a useful discard would hand over. */
  bait: number;
}

export const TASTE: Taste = {
  grow: [0.07, 0.17, 0.33, 0.6],
  full: 0.35,
  near: 9,
  gap: 5,
  twin: 10,
  joker: 48,
  two: 30,
  burden: 0.3,
  biribaki: 170,
  slim: 5,
  danger: 1,
  bait: 3,
};

/** What a group on the table is worth now and may still become. `left` is the share of the draw pile that remains. */
export function groupWorth(group: Group, kozi: Suit | null, left: number, taste: Taste): number {
  const size = group.cards.length;
  let worth = group.cards.reduce((sum, c) => sum + cardPoints(c), 0);
  if (size < BIRIBA) {
    const chance = taste.grow[size - 3]! * Math.min(1, 0.25 + left);
    return worth + chance * bonusOfSize(group, BIRIBA, kozi);
  }
  worth += bonusOfSize(group, size, kozi);
  if (group.kind === "run" && size < FULL) {
    worth += taste.full ** (FULL - size) * Math.min(1, 0.25 + left) * (bonusOfSize(group, FULL, kozi) - bonusOfSize(group, size, kozi));
  }
  return worth;
}

/** What cards in hand are worth: how well they go together, less what they cost if the hand ends. */
export function handWorth(hand: readonly Card[], sets: boolean, urgency: number, taste: Taste): number {
  let worth = 0;
  const places: Record<Suit, Set<number>> = { S: new Set(), H: new Set(), D: new Set(), C: new Set() };
  const ranks = new Map<string, number>();
  for (const card of hand) {
    worth -= cardPoints(card) * (taste.burden + urgency);
    if (isWild(card)) worth += (card === JOKER ? taste.joker : taste.two) * (1 - urgency * 0.5);
    if (card === JOKER) continue;
    const place = RANKS.indexOf(rankOf(card)) + 1;
    places[suitOf(card)].add(place);
    if (place === 1) places[suitOf(card)].add(14);
    if (!isWild(card)) ranks.set(rankOf(card), (ranks.get(rankOf(card)) ?? 0) + 1);
  }
  for (const suit of ["S", "H", "D", "C"] as const) {
    const held = places[suit];
    for (const p of held) {
      if (held.has(p + 1)) worth += taste.near;
      else if (held.has(p + 2)) worth += taste.gap;
    }
  }
  if (sets) for (const n of ranks.values()) worth += (n - 1) * taste.twin;
  return worth;
}
