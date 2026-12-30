import { type RandomInt, shuffle } from "@cards/core";
import { type Card, DECK, type Suit, rankOf, strength, suitOf } from "../cards.ts";
import { declarationPoints, findDeclarations } from "../declarations.ts";
import type { View } from "../game.ts";
import type { Play } from "../play.ts";
import { expectedPoints } from "./evaluate.ts";

/**
 * Everything a bot is given: its own screen, and the earlier tricks of this
 * hand, which a player at the table would have watched.
 */
export interface BotInput {
  view: View;
  tricks: Play[][];
}

interface Deduced {
  /** Whether this seat could still hold this card. */
  possible: (seat: number, card: Card) => boolean;
  /** Cards everyone knows a seat holds. */
  known: Map<Card, number>;
}

/** What the cards played so far prove about the other hands. */
function deduce({ view, tricks }: BotInput): Deduced {
  const noSuit = [0, 1, 2, 3].map(() => new Set<Suit>());
  const trumpBelow = [Infinity, Infinity, Infinity, Infinity];
  const known = new Map<Card, number>();
  const banned = new Set<string>();
  const trump = view.contract?.trump;

  if (trump) {
    for (const plays of [...tricks, view.trick]) {
      let highest = -1;
      plays.forEach(({ seat, card }, i) => {
        const led = suitOf(plays[0]!.card);
        const suit = suitOf(card);
        const power = strength(card, led, trump);
        if (i > 0 && suit !== led) {
          noSuit[seat]!.add(led);
          if (suit !== trump) noSuit[seat]!.add(trump);
        }
        // They had to go higher in trumps, and did not.
        if (i > 0 && suit === trump && power < highest) trumpBelow[seat] = Math.min(trumpBelow[seat]!, highest);
        if (suit === trump) highest = Math.max(highest, power);
      });
    }
    const royal = [...tricks.flat(), ...view.trick].filter((p) => suitOf(p.card) === trump && "KQ".includes(rankOf(p.card)));
    if (royal.length === 1) {
      const other: Card = `${rankOf(royal[0]!.card) === "K" ? "Q" : "K"}${trump}`;
      if (view.pilotta) known.set(other, view.pilotta.seat);
      else banned.add(`${royal[0]!.seat}${other}`);
    }
  }
  for (const { seat, declaration } of view.shown) for (const card of declaration.cards) known.set(card, seat);

  return {
    known,
    possible: (seat, card) =>
      !noSuit[seat]!.has(suitOf(card)) &&
      !(suitOf(card) === trump && strength(card, trump, trump) > trumpBelow[seat]!) &&
      !banned.has(`${seat}${card}`),
  };
}

/** Returns a function that deals the unseen cards in a way that fits what is known. */
export function imagine(input: BotInput, random: RandomInt): () => Card[][] {
  const { view, tricks } = input;
  const { known, possible } = deduce(input);
  const played = [...tricks.flat(), ...view.trick];
  const seen = new Set<Card>([...played.map((p) => p.card), ...view.hand]);
  const others = [0, 1, 2, 3].filter((s) => s !== view.seat);
  const hidden = DECK.filter((c) => !seen.has(c));

  const place = (strict: boolean): Card[][] | null => {
    const hands = [0, 1, 2, 3].map((s) => (s === view.seat ? [...view.hand] : []));
    const room = (s: number) => view.handSizes[s]! - hands[s]!.length;
    const free: Card[] = [];
    for (const card of hidden) {
      const seat = known.get(card);
      if (seat !== undefined && seat !== view.seat && room(seat) > 0) hands[seat]!.push(card);
      else free.push(card);
    }
    const seatsFor = (c: Card) => (strict ? others.filter((s) => possible(s, c)) : others);
    // Cards with the fewest possible owners go first.
    const queue = shuffle(free, random)
      .map((card) => ({ card, seats: seatsFor(card) }))
      .sort((a, b) => a.seats.length - b.seats.length);
    for (const { card, seats } of queue) {
      let ticket = seats.reduce((n, s) => n + room(s), 0);
      if (ticket === 0) return null;
      ticket = random(ticket);
      const seat = seats.find((s) => (ticket -= room(s)) < 0)!;
      hands[seat]!.push(card);
    }
    return hands;
  };

  // Bids say something about a hand. Somebody naming a suit first should have
  // about that many points in it; somebody raising a partner should have help.
  const claims: ((dealt: Card[]) => boolean)[][] = [[], [], [], []];
  const last: ({ points: number; trump: Suit } | undefined)[] = [];
  for (const { seat, action } of view.calls) {
    if (action.type !== "bid") continue;
    const partner = last[(seat + 2) % 4];
    if (!last[seat] && seat !== view.seat) {
      const { points, trump } = action;
      const raise = partner?.trump === trump ? points - partner.points : null;
      claims[seat]!.push((dealt) => {
        const extra = declarationPoints(findDeclarations(dealt));
        if (raise === null) return expectedPoints(dealt, trump) + extra >= points - 5;
        const help = dealt.filter((c) => c === `J${trump}` || c === `9${trump}` || rankOf(c) === "A").length * 10;
        return help + extra >= raise - 10;
      });
    }
    last[seat] = action;
  }
  const wanted = claims.flat().length;
  const fits = (hands: Card[][]) =>
    claims.reduce((n, list, seat) => {
      if (list.length === 0) return n;
      const dealt = [...hands[seat]!, ...played.filter((p) => p.seat === seat).map((p) => p.card)];
      return n + list.filter((claim) => claim(dealt)).length;
    }, 0);

  return () => {
    let best: Card[][] | null = null;
    let bestFit = -1;
    for (let tries = 0; tries < 40; tries++) {
      const hands = place(true);
      if (!hands) continue;
      const fit = fits(hands);
      if (fit > bestFit) [best, bestFit] = [hands, fit];
      if (fit === wanted || tries >= 24) break;
    }
    return best ?? place(false)!;
  };
}

/** The eight cards each seat started with. */
export function dealtHands(hands: readonly (readonly Card[])[], input: BotInput): Card[][] {
  const played = [...input.tricks.flat(), ...input.view.trick];
  return hands.map((hand, seat) => [...hand, ...played.filter((p) => p.seat === seat).map((p) => p.card)]);
}

