import { type Card, RANKS, SUITS, type Suit, pack, rankOf, suitOf } from "./cards.ts";
import { type Play, least, most, winnerOf, wouldWin } from "./tricks.ts";

// What Bourloto and Vida share: 32 cards, their order and points, and what counts in a hand.

export const PACK32: readonly Card[] = pack("7");
const PLAIN = ["7", "8", "9", "J", "Q", "K", "T", "A"];
const TRUMPS = ["7", "8", "Q", "K", "T", "A", "9", "J"];
const POINTS: Record<string, number> = { A: 11, T: 10, K: 4, Q: 3, J: 2 };

export const beloteHeight = (card: Card, trump: Suit | null) => (suitOf(card) === trump ? TRUMPS : PLAIN).indexOf(rankOf(card));
export function belotePoints(card: Card, trump: Suit | null): number {
  if (suitOf(card) === trump && rankOf(card) === "J") return 20;
  if (suitOf(card) === trump && rankOf(card) === "9") return 14;
  return POINTS[rankOf(card)] ?? 0;
}

export interface Meld {
  kind: "run" | "four";
  cards: Card[];
}

/** Runs of three to five, and fours of a kind. Cards are listed from the highest down. A run of more than five counts once. */
export function meldsIn(hand: readonly Card[]): Meld[] {
  const melds: Meld[] = [];
  for (const rank of RANKS) if (SUITS.every((s) => hand.includes(rank + s))) melds.push({ kind: "four", cards: SUITS.map((s) => rank + s) });
  for (const suit of SUITS) {
    let run: Card[] = [];
    for (const rank of [...RANKS.toReversed(), "?"]) {
      if (hand.includes(rank + suit)) {
        run.push(rank + suit);
        continue;
      }
      if (run.length >= 3) melds.push({ kind: "run", cards: run });
      run = [];
    }
  }
  return melds;
}

/** Follow suit, else trump. `beat` says when a higher card must be played. */
export function beloteLegal(hand: readonly Card[], trick: readonly Play[], trump: Suit, beat: "always" | "trumps"): Card[] {
  const first = trick[0];
  if (!first) return [...hand];
  const led = suitOf(first.card);
  const same = hand.filter((c) => suitOf(c) === led);
  const trumps = hand.filter((c) => suitOf(c) === trump);
  const from = same.length > 0 ? same : trumps;
  if (from.length === 0) return [...hand];
  if (from === same && led !== trump && beat === "trumps") return same;
  const higher = from.filter((c) => wouldWin(trick, c, trump, beloteHeight));
  return higher.length > 0 ? higher : from;
}

/** A sensible card, from what the player can see. `gone` are the cards of finished tricks. */
export function beloteCard(cards: readonly Card[], trick: readonly Play[], trump: Suit, seat: number, buying: boolean, gone: readonly Card[]): Card {
  if (cards.length === 1) return cards[0]!;
  const points = (c: Card) => belotePoints(c, trump);
  const height = (c: Card) => beloteHeight(c, trump);
  /** Cheap to give away: few points first, then low ones, trumps last. */
  const cheap = (c: Card) => points(c) * 4 + height(c) + (suitOf(c) === trump ? 30 : 0);
  if (trick.length === 0) {
    const master = (c: Card) => PACK32.every((o) => suitOf(o) !== suitOf(c) || height(o) <= height(c) || gone.includes(o) || cards.includes(o));
    const trumps = cards.filter((c) => suitOf(c) === trump);
    const trumpsLeft = PACK32.filter((c) => suitOf(c) === trump && !gone.includes(c) && !cards.includes(c)).length;
    if (buying && trumpsLeft > 0 && trumps.length > 1) {
      const best = most(trumps, height);
      if (master(best)) return best;
    }
    const masters = cards.filter((c) => suitOf(c) !== trump && master(c));
    if (masters.length > 0) return most(masters, points);
    if (buying && trumpsLeft > 1 && trumps.length > 2) return least(trumps, points);
    return least(cards, cheap);
  }
  const best = winnerOf(trick, trump, beloteHeight);
  const last = trick.length === 3;
  const partnerWins = best.seat % 2 === seat % 2;
  const winning = cards.filter((c) => wouldWin(trick, c, trump, beloteHeight));
  if (partnerWins && (last || height(best.card) >= 6)) return most(cards, (c) => points(c) - (suitOf(c) === trump ? 30 : 0));
  if (winning.length === 0 || partnerWins) return least(cards, cheap);
  if (last) return most(winning, (c) => points(c) - (suitOf(c) === trump ? 12 : 0));
  const top = most(winning, height);
  return height(top) >= 7 || suitOf(top) === trump ? top : least(cards, cheap);
}

/** Roughly how many points a pair takes with this hand and trump suit. */
export function beloteHope(hand: readonly Card[], trump: Suit): number {
  let hope = 38;
  const trumps = hand.filter((c) => suitOf(c) === trump);
  for (const c of trumps) hope += { J: 27, "9": 18, A: 12, T: 9 }[rankOf(c)] ?? 6;
  if (trumps.length > 0 && trumps.length < 3) hope -= 14;
  for (const s of SUITS) {
    if (s === trump) continue;
    const own = hand.filter((c) => suitOf(c) === s);
    if (own.includes(`A${s}`)) hope += own.includes(`T${s}`) ? 23 : 13;
    else if (own.includes(`T${s}`) && own.length > 1) hope += 4;
  }
  return hope;
}

/** The main reason for a card, for hints. */
export function beloteWhy(trick: readonly Play[], card: Card, trump: Suit, seat: number) {
  const led = trick[0] && suitOf(trick[0].card);
  const points = belotePoints(card, trump);
  if (!led) return { key: suitOf(card) === trump ? "leadTrump" : points >= 10 ? "leadHigh" : "leadLow", card };
  const wins = wouldWin(trick, card, trump, beloteHeight);
  if (!wins && winnerOf(trick, trump, beloteHeight).seat % 2 === seat % 2 && points > 0) return { key: "feed", n: points };
  if (!wins) return { key: points === 0 ? "cheap" : "average", card };
  if (led !== trump && suitOf(card) === trump) return { key: "ruff", suit: trump };
  return { key: trick.length === 3 ? "takeLast" : "win", card };
}
