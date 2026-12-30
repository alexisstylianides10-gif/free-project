import { type RandomInt, shuffle } from "@cards/core";
import { type Card, DECK, type Suit, SUITS, suitOf } from "../cards.ts";
import type { BotInput } from "../game.ts";
import { type Play, SEATS, isCostly } from "../rules.ts";

interface Knowledge {
  /** Cards that some other player holds. */
  hidden: Card[];
  /** Whether a seat could hold a card, from what it has played. */
  may: (seat: number, card: Card) => boolean;
}

/** What everyone could work out from the cards played so far. */
export function deduce({ view, tricks }: BotInput): Knowledge {
  const { kind, trump } = view;
  const none = Array.from({ length: SEATS }, () => new Set<Suit>());
  const noCostly = Array<boolean>(SEATS).fill(false);
  const read = (trick: readonly Play[]) =>
    trick.forEach(({ seat, card }, i) => {
      if (i === 0) {
        // Hearts are led there only by someone who has nothing else.
        if ((kind === "hearts" || kind === "king") && suitOf(card) === "H") for (const s of SUITS) if (s !== "H") none[seat]!.add(s);
        return;
      }
      const led = suitOf(trick[0]!.card);
      if (suitOf(card) === led) return;
      none[seat]!.add(led);
      if (!isCostly(card, kind)) noCostly[seat] = true;
      if (trump && suitOf(card) !== trump) none[seat]!.add(trump);
    });
  tricks.forEach(read);
  read(view.trick);
  const seen = new Set<Card>([...view.hand, ...tricks.flat().map((p) => p.card), ...view.trick.map((p) => p.card)]);
  return {
    hidden: DECK.filter((c) => !seen.has(c)),
    may: (seat, card) => !none[seat]!.has(suitOf(card)) && !(noCostly[seat] && isCostly(card, kind)),
  };
}

/** Hands the others could have. Follows what is known as far as it can. */
export function imagine(input: BotInput, { hidden, may }: Knowledge, random: RandomInt): Card[][] {
  const { view } = input;
  const seats = view.handSizes.map((_, s) => s).filter((s) => s !== view.seat);
  for (let attempt = 0; ; attempt++) {
    const hands: Card[][] = view.handSizes.map((_, s) => (s === view.seat ? [...view.hand] : []));
    const homes = shuffle(hidden, random).map((card) => ({ card, seats: seats.filter((s) => attempt >= 12 || may(s, card)) }));
    homes.sort((a, b) => a.seats.length - b.seats.length);
    const placed = homes.every(({ card, seats: allowed }) => {
      const room = allowed.map((s) => view.handSizes[s]! - hands[s]!.length);
      let pick = room.reduce((a, b) => a + b, 0);
      if (pick === 0) return false;
      pick = random(pick);
      const home = allowed[room.findIndex((r) => (pick -= r) < 0)]!;
      hands[home]!.push(card);
      return true;
    });
    if (placed) return hands;
  }
}
