import type { RandomInt } from "@cards/core";
import { type Card, type Rank, rankOf } from "../cards.ts";
import { MOST_CARDS, pointsOf, takes, worth, xeriPoints } from "../rules.ts";

/** Each card taken brings the 3 points for most cards a little closer. */
export const PER_CARD = MOST_CARDS / 26;

const least = (cards: readonly Card[], cost: (card: Card) => number) => cards.reduce((a, b) => (cost(b) < cost(a) ? b : a));
const jack = (card: Card) => rankOf(card) === "J";

/** A sensible card by simple rules. `seen` counts the cards of a rank this player knows of. */
export function simple(hand: readonly Card[], pile: readonly Card[], seen: (rank: Rank) => number): Card {
  const top = pile.at(-1) ?? null;
  const match = hand.filter((c) => top && rankOf(c) === rankOf(top));
  if (match.length > 0) return least(match, (c) => -pointsOf(c));
  const value = worth(pile) + pile.length * PER_CARD;
  const jacks = hand.filter(jack);
  if (jacks.length > 0 && top && (value >= 2.2 || jacks.length === hand.length)) return jacks[0]!;
  const others = hand.filter((c) => !jack(c));
  if (others.length === 0) return hand[0]!;
  // What the next player wins by matching this card, times how many could match it.
  const stake = pile.length === 0 ? 10 : value;
  return least(others, (c) => Math.max(0, 4 - seen(rankOf(c))) * (stake + pointsOf(c)) + pointsOf(c) * 0.5);
}

/**
 * Plays on by simple rules until all hands are empty, and returns how much my
 * side gains on the other. `end` says that no cards are left to deal.
 */
export function playOut(table: { hands: Card[][]; pile: Card[]; seen: Record<Rank, number>; me: number; lastTaker: number | null; end: boolean }, first: Card, random: RandomInt): number {
  const hands = table.hands.map((h) => [...h]);
  const seen = { ...table.seen };
  // Everyone counts the cards on the table and in their own hand. My hand is not known to the others.
  for (const c of hands[table.me]!) seen[rankOf(c)]--;
  let pile = [...table.pile];
  let gain = 0;
  let turn = table.me;
  let taker = table.lastTaker;
  let next: Card | null = first;
  for (let left = hands.reduce((n, h) => n + h.length, 0); left > 0; left--) {
    const hand = hands[turn]!;
    const card: Card = next ?? (random(100) < 8 ? hand[random(hand.length)]! : simple(hand, pile, (r) => seen[r] + hand.filter((c) => rankOf(c) === r).length));
    next = null;
    hand.splice(hand.indexOf(card), 1);
    seen[rankOf(card)]++;
    const extra = xeriPoints(card, pile);
    const took = takes(card, pile.at(-1) ?? null);
    pile.push(card);
    if (took) {
      const sign = (turn - table.me) % 2 === 0 ? 1 : -1;
      gain += sign * (extra + worth(pile) + pile.length * PER_CARD);
      pile = [];
      taker = turn;
    }
    turn = (turn + 1) % hands.length;
  }
  if (table.end && taker !== null) gain += ((taker - table.me) % 2 === 0 ? 1 : -1) * (worth(pile) + pile.length * PER_CARD);
  return gain;
}
