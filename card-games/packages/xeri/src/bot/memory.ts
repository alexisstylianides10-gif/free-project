import { type RandomInt, shuffle } from "@cards/core";
import { type Card, DECK, RANKS, type Rank, rankOf } from "../cards.ts";
import type { BotInput } from "../game.ts";
import { HAND, takes } from "../rules.ts";

export interface Memory {
  /** The pile now, from the bottom up. */
  pile: Card[];
  /** Cards I can't see: in other hands, or still to be dealt. */
  hidden: Card[];
  /** How many cards of each rank I have seen, my own included. */
  seen: Record<Rank, number>;
  /** The seat that took a pile last. Its side gets what is left at the end. */
  lastTaker: number | null;
  /** Ranks a seat did not have when it could have taken the pile with them. */
  lacks: Set<Rank>[];
}

/** What somebody who remembers every card knows. */
export function remember({ view, opening, plays }: BotInput): Memory {
  const seats = view.handSizes.length;
  let pile = [...opening];
  let lastTaker: number | null = null;
  const lacks = view.handSizes.map(() => new Set<Rank>());
  plays.forEach(({ seat, card }, i) => {
    if (i % (seats * HAND) === 0) lacks.forEach((l) => l.clear());
    const top = pile.at(-1) ?? null;
    pile.push(card);
    if (takes(card, top)) {
      pile = [];
      lastTaker = seat;
    } else if (top) lacks[seat]!.add(rankOf(top));
  });
  if (plays.length % (seats * HAND) === 0) lacks.forEach((l) => l.clear());
  const known = [...opening, ...plays.map((p) => p.card), ...view.hand];
  const seen = Object.fromEntries(RANKS.map((r) => [r, 0])) as Record<Rank, number>;
  for (const card of known) seen[rankOf(card)]++;
  return { pile, hidden: DECK.filter((c) => !known.includes(c)), seen, lastTaker, lacks };
}

/** Hands the others could have. */
export function imagine({ view }: BotInput, { hidden, lacks }: Memory, random: RandomInt): Card[][] {
  const pool = shuffle(hidden, random);
  return view.handSizes.map((size, seat) => {
    if (seat === view.seat) return [...view.hand];
    return Array.from({ length: size }, () => {
      const at = pool.findIndex((c) => !lacks[seat]!.has(rankOf(c)));
      return pool.splice(Math.max(0, at), 1)[0]!;
    });
  });
}
