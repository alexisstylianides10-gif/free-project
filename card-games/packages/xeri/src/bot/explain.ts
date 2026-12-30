import type { RandomInt } from "@cards/core";
import { type Card, rankOf } from "../cards.ts";
import type { Action, BotInput } from "../game.ts";
import { takes, worth, xeriPoints } from "../rules.ts";
import { weigh } from "./decide.ts";
import { remember } from "./memory.ts";

export type Why =
  | { kind: "onlyCard" }
  | { kind: "xeri"; points: number }
  /** Takes the pile by matching its top card. */
  | { kind: "match"; count: number; points: number }
  | { kind: "jack"; count: number; points: number }
  /** All four of this rank have been seen, so only a jack can take it. */
  | { kind: "allGone" }
  /** Only one more of this rank is out there. */
  | { kind: "nearlyGone" }
  /** I hold another one, so it is harder to match and I may take it back. */
  | { kind: "pair" }
  /** The jack is worth more later. */
  | { kind: "saveJack" }
  | { kind: "average" };

export interface Hint {
  action: Action;
  why: Why;
}

/** The card the strongest bot would play, and the main reason for it. */
export function explain(input: BotInput, random: RandomInt): Hint | null {
  const { view } = input;
  if (!view.legal) return null;
  const only = view.hand.length === 1;
  const card = only ? view.hand[0]! : weigh(input, random, 160)[0]!.card;
  return { action: { type: "play", card }, why: reason(input, card, only) };
}

function reason(input: BotInput, card: Card, only: boolean): Why {
  const { hand, top } = input.view;
  const { pile, seen } = remember(input);
  const points = xeriPoints(card, pile);
  if (points > 0) return { kind: "xeri", points };
  if (takes(card, top)) return { kind: rankOf(card) === "J" && rankOf(top!) !== "J" ? "jack" : "match", count: pile.length + 1, points: worth([...pile, card]) };
  if (only) return { kind: "onlyCard" };
  const rank = rankOf(card);
  if (seen[rank] === 4) return { kind: "allGone" };
  if (seen[rank] === 3) return { kind: "nearlyGone" };
  if (hand.filter((c) => rankOf(c) === rank).length > 1) return { kind: "pair" };
  if (top && hand.some((c) => rankOf(c) === "J")) return { kind: "saveJack" };
  return { kind: "average" };
}
