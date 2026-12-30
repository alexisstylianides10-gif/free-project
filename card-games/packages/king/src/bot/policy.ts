import type { RandomInt } from "@cards/core";
import { type Card, type Suit, SUITS, heightOf, suitOf } from "../cards.ts";
import { type Kind, type Play, SEATS, TRICKS, choices, isCostly, trickPoints, winnerOf } from "../rules.ts";

export interface Table {
  hands: Card[][];
  kind: Kind;
  trump: Suit | null;
  trick: Play[];
  /** Finished tricks. */
  done: number;
  turn: number;
  /** Costly cards that have not been taken yet. */
  costly: number;
}

const least = (cards: readonly Card[], worth: (card: Card) => number) => cards.reduce((a, b) => (worth(b) < worth(a) ? b : a));
const lowest = (cards: readonly Card[]) => least(cards, heightOf);
const highest = (cards: readonly Card[]) => least(cards, (c) => -heightOf(c));

/** A sensible card by simple rules, from what the player can see. */
export function simple(hand: readonly Card[], trick: readonly Play[], kind: Kind, trump: Suit | null, done: number): Card {
  const { cards } = choices(hand, trick, kind, trump);
  if (cards.length === 1) return cards[0]!;
  const length = (suit: Suit) => hand.filter((c) => suitOf(c) === suit).length;
  return kind === "trumps" ? greedy(cards, trick, trump!, length) : careful(cards, trick, kind, done, length);
}

function greedy(cards: Card[], trick: readonly Play[], trump: Suit, length: (suit: Suit) => number): Card {
  if (trick.length === 0) {
    const aces = cards.filter((c) => heightOf(c) === 12);
    const trumps = cards.filter((c) => suitOf(c) === trump);
    if (trumps.length >= 4) return highest(trumps);
    if (aces.length > 0) return least(aces, (c) => length(suitOf(c)));
    const plain = cards.filter((c) => suitOf(c) !== trump);
    return plain.length > 0 ? least(plain, (c) => heightOf(c) + length(suitOf(c))) : lowest(cards);
  }
  const best = winnerOf(trick, trump).card;
  const winning = cards.filter((c) => winnerOf([{ seat: 0, card: best }, { seat: 1, card: c }], trump).seat === 1);
  if (winning.length === 0) return least(cards, (c) => heightOf(c) + (suitOf(c) === trump ? 20 : 0));
  if (trick.length === SEATS - 1 || suitOf(winning[0]!) !== suitOf(trick[0]!.card)) return lowest(winning);
  const top = highest(winning);
  return heightOf(top) >= 11 ? top : lowest(cards);
}

function careful(cards: Card[], trick: readonly Play[], kind: Kind, done: number, length: (suit: Suit) => number): Card {
  // Only the end counts there, so the high cards go first.
  if (kind === "last" && done < TRICKS - 4) return highest(cards);
  if (trick.length === 0) return least(cards, (c) => heightOf(c) * 4 + length(suitOf(c)) + (isCostly(c, kind) ? 30 : 0));
  const costly = cards.filter((c) => isCostly(c, kind));
  if (suitOf(cards[0]!) !== suitOf(trick[0]!.card)) {
    if (costly.length > 0) return highest(costly);
    return least(cards, (c) => -heightOf(c) * 2 + length(suitOf(c)) - (kind === "king" && suitOf(c) === "H" ? 8 : 0));
  }
  const best = heightOf(winnerOf(trick, null).card);
  const under = cards.filter((c) => heightOf(c) < best);
  const cheap = trick.every((p) => !isCostly(p.card, kind)) && kind !== "tricks" && kind !== "last";
  const free = cards.filter((c) => !isCostly(c, kind));
  if (cheap && trick.length === SEATS - 1 && free.length > 0 && !under.some((c) => isCostly(c, kind))) return highest(free);
  if (under.length > 0) return highest(under);
  if (trick.length === SEATS - 1) return highest(free.length > 0 ? free : cards);
  return lowest(free.length > 0 ? free : cards);
}

/** Plays the hand out by simple rules and returns what each seat wins or loses from here. */
export function playOut(table: Table, first: Card | null, random: RandomInt, slack: number): number[] {
  const { kind, trump } = table;
  const hands = table.hands.map((h) => [...h]);
  let { trick, done, turn, costly } = table;
  trick = [...trick];
  const points = [0, 0, 0, 0];
  let next = first;
  while (done < TRICKS) {
    const hand = hands[turn]!;
    let card = next ?? simple(hand, trick, kind, trump, done);
    if (!next && slack > 0 && random(100) < slack) {
      const { cards } = choices(hand, trick, kind, trump);
      card = cards[random(cards.length)]!;
    }
    next = null;
    hand.splice(hand.indexOf(card), 1);
    trick.push({ seat: turn, card });
    turn = (turn + 1) % SEATS;
    if (trick.length < SEATS) continue;
    turn = winnerOf(trick, trump).seat;
    points[turn]! += trickPoints(trick, kind, ++done);
    if (costly > 0) {
      costly -= trick.filter((p) => isCostly(p.card, kind)).length;
      if (costly === 0) break;
    }
    trick = [];
  }
  return points;
}

/** What to expect from a suit as trumps, by its cards alone. */
export const trumpWorth = (hand: readonly Card[], suit: Suit) =>
  hand.reduce((sum, c) => (suitOf(c) === suit ? sum + 10 + heightOf(c) ** 1.4 / 3 : sum), 0);
export const bestTrump = (hand: readonly Card[]) => SUITS.reduce((a, b) => (trumpWorth(hand, b) > trumpWorth(hand, a) ? b : a));
