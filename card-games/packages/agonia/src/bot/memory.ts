import { type RandomInt, shuffle } from "@cards/core";
import { type Card, DECK, rankOf, suitOf } from "../cards.ts";
import type { BotInput } from "../game.ts";

/** Cards I can't see: in other hands or in the pack. After the pile is shuffled its cards are unknown again. */
export const hiddenFrom = ({ view, pile }: BotInput): Card[] => DECK.filter((c) => !pile.includes(c) && !view.hand.includes(c));

/** Hands the others could have, and the pack that would leave. */
export function imagine({ view, lacks }: BotInput, hidden: readonly Card[], random: RandomInt): { hands: Card[][]; deck: Card[] } {
  const deck = shuffle(hidden, random);
  const hands = view.handSizes.map((size, seat) => {
    if (seat === view.seat) return [...view.hand];
    const lack = lacks[seat];
    // Whoever passed had nothing that fitted. What they drew later could be anything.
    const old = lack ? Math.max(0, size - lack.since) : 0;
    return Array.from({ length: size }, (_, i) => {
      const at = i < old ? deck.findIndex((c) => suitOf(c) !== lack!.suit && rankOf(c) !== lack!.rank && rankOf(c) !== "A") : 0;
      return deck.splice(Math.max(0, at), 1)[0]!;
    });
  });
  return { hands, deck };
}
