import type { BotLevel, RandomInt } from "@cards/core";
import { rankOf } from "../cards.ts";
import type { Action, BotInput } from "../game.ts";
import { imagine, remember } from "./memory.ts";
import { playOut, simple } from "./policy.ts";

/** Hands the hard bot imagines for each choice. */
const DEALS = 80;

/** The average gain of each card, best first, over the same imagined hands. */
export function weigh(input: BotInput, random: RandomInt, deals = DEALS) {
  const { view } = input;
  const memory = remember(input);
  const { pile, seen, lastTaker } = memory;
  const sums = view.hand.map(() => 0);
  for (let d = 0; d < deals; d++) {
    const table = { hands: imagine(input, memory, random), pile, seen, me: view.seat, lastTaker, end: view.deckLeft === 0 };
    view.hand.forEach((card, i) => (sums[i]! += playOut(table, card, random)));
  }
  return view.hand.map((card, i) => ({ card, gain: sums[i]! / deals })).sort((a, b) => b.gain - a.gain);
}

export function decide(input: BotInput, level: BotLevel, random: RandomInt): Action | null {
  const { view } = input;
  if (!view.legal) return null;
  const { hand } = view;
  if (hand.length === 1) return { type: "play", card: hand[0]! };
  if (level === "easy" && random(100) < 35) return { type: "play", card: hand[random(hand.length)]! };
  if (level === "hard") return { type: "play", card: weigh(input, random)[0]!.card };
  // Knows what lies in the pile, but has forgotten what was taken.
  const { pile } = remember(input);
  const visible = [...hand, ...pile];
  return { type: "play", card: simple(hand, pile, (rank) => visible.filter((c) => rankOf(c) === rank).length) };
}
