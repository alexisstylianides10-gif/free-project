import { type Card, rankOf } from "./cards.ts";

// What Kontsina and Diloti share: numbers that add up, and pictures that only match themselves.

/** From 1 for an ace to 10. Null for jacks, queens and kings, which have no number. */
export function numberOf(card: Card): number | null {
  const rank = rankOf(card);
  if (rank === "A") return 1;
  if (rank === "T") return 10;
  return "JQK".includes(rank) ? null : Number(rank);
}

/** Every group of these cards that adds up to `value`. */
export function addingTo(cards: readonly Card[], value: number): Card[][] {
  const found: Card[][] = [];
  const go = (from: number, left: number, group: Card[]) => {
    if (left === 0) return void found.push(group);
    for (let i = from; i < cards.length; i++) {
      const n = numberOf(cards[i]!);
      if (n !== null && n <= left) go(i + 1, left - n, [...group, cards[i]!]);
    }
  };
  go(0, value, []);
  return found;
}

/** Every way to take some of these groups that share no card, all cards together. The empty choice is left out. */
export function unions(groups: readonly Card[][], limit = 400): Card[][] {
  const found = new Map<string, Card[]>();
  const go = (from: number, cards: Card[]) => {
    for (let i = from; i < groups.length && found.size < limit; i++) {
      if (groups[i]!.some((c) => cards.includes(c))) continue;
      const all = [...cards, ...groups[i]!].sort();
      const key = all.join();
      if (!found.has(key)) found.set(key, all);
      go(i + 1, all);
    }
  };
  go(0, []);
  return [...found.values()];
}

/** The card from the hand that was played last, and what it did. */
export interface LastPlay {
  seat: number;
  card: Card;
  took: Card[];
  xeri: boolean;
}

/** How likely it is that a card of this kind is in a hand of `cards`, when `left` of them are among `unseen`. */
export const chance = (left: number, unseen: number, cards: number) => (unseen <= 0 ? 0 : 1 - (1 - Math.min(1, left / unseen)) ** cards);
