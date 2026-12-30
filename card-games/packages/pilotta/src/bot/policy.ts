import { type Card, DECK, type Suit, cardPoints, rankOf, strength, suitOf } from "../cards.ts";
import { type Play, type Seat, type Team, legalCards, teamOf, trickWinner } from "../play.ts";

/** What a player can work with when choosing a card. */
export interface Position {
  seat: Seat;
  hand: readonly Card[];
  trick: readonly Play[];
  trump: Suit;
  bidders: Team;
  /** Cards played in earlier tricks and this one. */
  gone: ReadonlySet<Card>;
}

/** Whether a card still in someone else's hand would beat `card` if its suit were led. */
export function isMaster(card: Card, p: Position): boolean {
  const suit = suitOf(card);
  const own = strength(card, suit, p.trump);
  return !DECK.some(
    (c) => suitOf(c) === suit && strength(c, suit, p.trump) > own && !p.gone.has(c) && !p.hand.includes(c),
  );
}

export const hiddenTrumps = (p: Position) =>
  DECK.filter((c) => suitOf(c) === p.trump && !p.gone.has(c) && !p.hand.includes(c)).length;

const pick = (cards: readonly Card[], score: (c: Card) => number) =>
  cards.reduce((best, c) => (score(c) > score(best) ? c : best));

/** What giving a card away costs. Lower is a better discard. */
function keepValue(card: Card, p: Position): number {
  const suit = suitOf(card);
  let value = cardPoints(card, p.trump);
  if (suit === p.trump) value += 6 + strength(card, suit, p.trump) - 100;
  if (rankOf(card) === "A" && suit !== p.trump) value += 6;
  // A ten with no small card beside it is likely to be lost.
  const length = p.hand.filter((c) => suitOf(c) === suit).length;
  if (suit !== p.trump && length === 2 && p.hand.includes(`T${suit}`)) value += 5;
  return value;
}

/** Sensible card play from simple rules. Also used to imagine how others play. */
export function sensibleCard(p: Position): Card {
  const legal = legalCards(p.hand, p.trick, p.trump);
  if (legal.length === 1) return legal[0]!;
  const us = teamOf(p.seat);

  if (p.trick.length === 0) {
    const trumpsOut = hiddenTrumps(p);
    const trumps = legal.filter((c) => suitOf(c) === p.trump);
    if (us === p.bidders && trumpsOut > 0 && trumps.length > 0) {
      const top = pick(trumps, (c) => strength(c, p.trump, p.trump));
      if (isMaster(top, p)) return top;
      // Draw out a higher trump while holding enough of them.
      if (trumps.length >= 4) return pick(trumps, (c) => -cardPoints(c, p.trump));
    }
    const plain = legal.filter((c) => suitOf(c) !== p.trump);
    const masters = plain.filter((c) => isMaster(c, p));
    if (masters.length > 0) return pick(masters, (c) => cardPoints(c, p.trump) - p.hand.filter((h) => suitOf(h) === suitOf(c)).length);
    return pick(plain.length > 0 ? plain : legal, (c) => -keepValue(c, p));
  }

  const led = suitOf(p.trick[0]!.card);
  const winner = trickWinner(p.trick, p.trump);
  const best = p.trick.find((t) => t.seat === winner)!.card;
  const last = p.trick.length === 3;
  const partnerWins = teamOf(winner) === us;
  const beats = (c: Card) => strength(c, led, p.trump) > strength(best, led, p.trump);
  const safe = (c: Card) => last || (isMaster(c, p) && (suitOf(c) === p.trump || hiddenTrumps(p) === 0 || p.trick.length === 2));

  if (partnerWins && safe(best)) {
    // Give partner points, but not cards that will win later.
    return pick(legal, (c) => cardPoints(c, p.trump) - (suitOf(c) === p.trump || (rankOf(c) === "A" && suitOf(c) !== led) ? 15 : 0));
  }
  const winners = legal.filter((c) => beats(c) && safe(c));
  if (winners.length > 0) {
    return pick(winners, (c) => (suitOf(c) === p.trump ? -keepValue(c, p) : cardPoints(c, p.trump)));
  }
  return pick(legal, (c) => -keepValue(c, p));
}
