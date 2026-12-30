import type { RandomInt } from "@cards/core";
import { type Card, type Suit, heightOf, suitOf } from "../cards.ts";
import type { Action, BotInput } from "../game.ts";
import { type Kind, SEATS, TRICKS, isCostly, winnerOf } from "../rules.ts";
import { weighCards, weighTrumps } from "./decide.ts";
import { deduce } from "./imagine.ts";

export type Why =
  | { kind: "onlyCard" }
  | { kind: "trumps"; suit: Suit; count: number; /** The expected number of tricks. */ tricks: number }
  /** Someone else takes this costly card. */
  | { kind: "giveAway"; card: Card }
  /** Stays below the card that is winning. */
  | { kind: "duck" }
  /** The trick costs nothing, so a high card goes for free. */
  | { kind: "freeTrick" }
  /** Without the suit, a dangerous high card goes. */
  | { kind: "shed" }
  | { kind: "leadLow" }
  /** Only the end counts, so high cards go early. */
  | { kind: "burnHigh" }
  /** Nothing the others may hold beats it. */
  | { kind: "sureTrick" }
  | { kind: "takeLast" }
  | { kind: "trumpIn"; led: Suit }
  | { kind: "saveHigh" }
  | { kind: "average"; costs: Kind };

export interface Hint {
  action: Action;
  why: Why;
}

/** The move the strongest bot would make, and the main reason for it. */
export function explain(input: BotInput, random: RandomInt): Hint | null {
  const { view } = input;
  const { legal } = view;
  if (!legal) return null;
  if (legal.phase === "trumps") {
    const { option: suit, points } = weighTrumps(input, random, 90)[0]!;
    return { action: { type: "trumps", suit }, why: { kind: "trumps", suit, count: view.hand.filter((c) => suitOf(c) === suit).length, tricks: Math.round(points / 25) } };
  }
  const card = legal.cards.length === 1 ? legal.cards[0]! : weighCards(input, legal.cards, random, 90)[0]!.option;
  return { action: { type: "play", card }, why: legal.cards.length === 1 ? { kind: "onlyCard" } : reason(input, card, legal.cards) };
}

function reason(input: BotInput, card: Card, cards: readonly Card[]): Why {
  const { view, tricks } = input;
  const { kind, trick, trump } = view;
  const wins = trick.length === 0 || winnerOf([...trick, { seat: view.seat, card }], trump).seat === view.seat;
  const last = trick.length === SEATS - 1;
  const heights = cards.map(heightOf);
  const height = heightOf(card);
  const led = trick[0] && suitOf(trick[0].card);

  if (kind === "trumps") {
    if (wins && last) return { kind: "takeLast" };
    if (wins && led && led !== trump && suitOf(card) === trump) return { kind: "trumpIn", led };
    const { hidden } = deduce(input);
    const beaten = hidden.some((c) => (suitOf(c) === suitOf(card) && heightOf(c) > height) || (suitOf(card) !== trump && suitOf(c) === trump));
    if (wins && !beaten) return { kind: "sureTrick" };
    return !wins && height <= Math.min(...heights) + 1 ? { kind: "saveHigh" } : { kind: "average", costs: kind };
  }
  if (!wins && isCostly(card, kind)) return { kind: "giveAway", card };
  if (kind === "last" && tricks.length < TRICKS - 3 && height >= Math.max(...heights) - 1) return { kind: "burnHigh" };
  if (!wins && led === suitOf(card)) return { kind: "duck" };
  if (!wins && height >= Math.max(...heights) - 2) return { kind: "shed" };
  if (wins && last && kind !== "tricks" && kind !== "last" && ![...trick.map((p) => p.card), card].some((c) => isCostly(c, kind))) return { kind: "freeTrick" };
  if (trick.length === 0 && height <= Math.min(...heights) + 2) return { kind: "leadLow" };
  return { kind: "average", costs: kind };
}
