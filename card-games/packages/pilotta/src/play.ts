import { type Card, type Suit, strength, suitOf } from "./cards.ts";

/** Seats run counter-clockwise, so seat + 1 is the player on your right. */
export type Seat = 0 | 1 | 2 | 3;
export type Team = 0 | 1;

export const nextSeat = (seat: Seat) => ((seat + 1) % 4) as Seat;
export const teamOf = (seat: Seat) => (seat % 2) as Team;
export const otherTeam = (team: Team) => (1 - team) as Team;

export interface Play {
  seat: Seat;
  card: Card;
}

export function trickWinner(plays: readonly Play[], trump: Suit): Seat {
  const led = suitOf(plays[0]!.card);
  return plays.reduce((best, p) => (strength(p.card, led, trump) > strength(best.card, led, trump) ? p : best)).seat;
}

/** RULES.md section 6. */
export function legalCards(hand: readonly Card[], plays: readonly Play[], trump: Suit): Card[] {
  const first = plays[0];
  if (!first) return [...hand];

  const led = suitOf(first.card);
  const follow = hand.filter((c) => suitOf(c) === led);
  if (follow.length > 0 && led !== trump) return follow;

  const trumps = hand.filter((c) => suitOf(c) === trump);
  if (trumps.length === 0) return [...hand];

  const highest = Math.max(...plays.map((p) => (suitOf(p.card) === trump ? strength(p.card, led, trump) : -1)));
  const higher = trumps.filter((c) => strength(c, led, trump) > highest);
  return higher.length > 0 ? higher : trumps;
}
