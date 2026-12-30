import { type Card, type Suit, cardPoints, rankOf, suitOf } from "../cards.ts";
import { type Play, type Seat, nextSeat, teamOf, trickWinner } from "../play.ts";
import { sensibleCard } from "./policy.ts";

export interface Outcome {
  trickPoints: [number, number];
  tricksWon: [number, number];
  trumpJack: 0 | 1;
}

/** Plays a hand to its end from any point, everyone using the simple rules. */
export function playOut(
  start: readonly (readonly Card[])[],
  tricks: readonly (readonly Play[])[],
  trick: readonly Play[],
  turn: Seat,
  trump: Suit,
  bidders: 0 | 1,
  first?: Card,
): Outcome {
  const hands = start.map((h) => [...h]);
  const gone = new Set<Card>();
  const out: Outcome = { trickPoints: [0, 0], tricksWon: [0, 0], trumpJack: 0 };
  let done = 0;

  const finish = (plays: readonly Play[]): Seat => {
    const winner = trickWinner(plays, trump);
    const team = teamOf(winner);
    done++;
    out.tricksWon[team]++;
    for (const { card } of plays) {
      out.trickPoints[team] += cardPoints(card, trump);
      if (rankOf(card) === "J" && suitOf(card) === trump) out.trumpJack = team;
    }
    if (done === 8) out.trickPoints[team] += 10;
    return winner;
  };

  for (const plays of tricks) {
    for (const p of plays) gone.add(p.card);
    finish(plays);
  }
  let current = [...trick];
  for (const p of current) gone.add(p.card);

  let seat = turn;
  let forced = first;
  while (done < 8) {
    const hand = hands[seat]!;
    const card = forced ?? sensibleCard({ seat, hand, trick: current, trump, bidders, gone });
    forced = undefined;
    hand.splice(hand.indexOf(card), 1);
    gone.add(card);
    current.push({ seat, card });
    if (current.length === 4) {
      seat = finish(current);
      current = [];
    } else {
      seat = nextSeat(seat);
    }
  }
  return out;
}
