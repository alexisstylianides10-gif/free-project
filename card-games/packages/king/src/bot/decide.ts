import type { BotLevel, RandomInt } from "@cards/core";
import { type Card, SUITS, type Suit } from "../cards.ts";
import type { Action, BotInput } from "../game.ts";
import { COSTLY } from "../rules.ts";
import { deduce, imagine } from "./imagine.ts";
import { type Table, bestTrump, playOut, simple } from "./policy.ts";

/** Deals the hard bot imagines for each choice. */
const DEALS = 50;

/** The average result for me of each choice, over the same imagined deals. */
function average<T>(input: BotInput, options: readonly T[], result: (option: T, table: Table) => number[], random: RandomInt, deals: number) {
  const { view, tricks } = input;
  const known = deduce(input);
  const costly = COSTLY[view.kind] - view.taken.flat().length;
  const sums = options.map(() => 0);
  for (let d = 0; d < deals; d++) {
    const table: Table = { hands: imagine(input, known, random), kind: view.kind, trump: view.trump, trick: view.trick, done: tricks.length, turn: view.seat, costly };
    options.forEach((option, i) => (sums[i]! += result(option, table)[view.seat]!));
  }
  return options.map((option, i) => ({ option, points: sums[i]! / deals })).sort((a, b) => b.points - a.points);
}

export const weighCards = (input: BotInput, cards: readonly Card[], random: RandomInt, deals = DEALS) =>
  average(input, cards, (card, table) => playOut(table, card, random, 6), random, deals);
export const weighTrumps = (input: BotInput, random: RandomInt, deals = DEALS) =>
  average<Suit>(input, SUITS, (trump, table) => playOut({ ...table, trump }, null, random, 6), random, deals);

export function decide(input: BotInput, level: BotLevel, random: RandomInt): Action | null {
  const { view, tricks } = input;
  const { legal } = view;
  if (!legal) return null;
  if (legal.phase === "trumps") {
    if (level === "hard") return { type: "trumps", suit: weighTrumps(input, random)[0]!.option };
    return { type: "trumps", suit: bestTrump(view.hand) };
  }
  const { cards } = legal;
  if (level === "easy" && random(100) < 35) return { type: "play", card: cards[random(cards.length)]! };
  if (level !== "hard" || cards.length === 1) return { type: "play", card: simple(view.hand, view.trick, view.kind, view.trump, tricks.length) };
  return { type: "play", card: weighCards(input, cards, random)[0]!.option };
}
