import type { RandomInt } from "@cards/core";
import { rankOf, suitOf } from "../cards.ts";
import type { Action, BotInput } from "../game.ts";
import { PER_SEVEN, isSpecial, pointsOf } from "../rules.ts";
import { best } from "./decide.ts";

export type Why =
  /** Nothing fits, so I draw. */
  | { kind: "nothingFits" }
  /** My only card is a 7, 8, 9 or ace. */
  | { kind: "cantFinish" }
  | { kind: "takeSeven"; count: number }
  | { kind: "stillNothing" }
  | { kind: "wins" }
  | { kind: "answer"; count: number }
  | { kind: "aceOnly" }
  | { kind: "ace" }
  | { kind: "onlyFit" }
  /** The next player is about to finish. */
  | { kind: "stopThem"; cards: number }
  | { kind: "seven" }
  | { kind: "again" }
  | { kind: "skip" }
  /** Keeps a card that may be the last one. */
  | { kind: "keepPlain" }
  | { kind: "longSuit"; count: number }
  | { kind: "costly"; points: number }
  | { kind: "average" };

export interface Hint {
  action: Action;
  why: Why;
}

/** What the strongest bot would do, and the main reason for it. */
export function explain(input: BotInput, random: RandomInt): Hint | null {
  if (!input.view.legal) return null;
  const action = best(input, random, 300);
  return { action, why: reason(input, action) };
}

function reason({ view }: BotInput, action: Action): Why {
  const { hand, handSizes, due, seat } = view;
  const { cards } = view.legal!;
  if (action.type === "draw") {
    if (due > 0) return { kind: "takeSeven", count: view.legal!.draw! };
    if (cards.length > 0) return { kind: "average" };
    return hand.length === 1 && isSpecial(hand[0]!) ? { kind: "cantFinish" } : { kind: "nothingFits" };
  }
  if (action.type !== "play") return cards.length === 0 ? { kind: "stillNothing" } : { kind: "average" };
  const { card } = action;
  if (hand.length === 1) return { kind: "wins" };
  if (due > 0) return { kind: "answer", count: due + PER_SEVEN };
  const rank = rankOf(card);
  if (rank === "A") return { kind: cards.every((c) => rankOf(c) === "A") ? "aceOnly" : "ace" };
  if (cards.length === 1) return { kind: "onlyFit" };
  const seats = handSizes.length;
  const next = handSizes[(seat + 1) % seats]!;
  const rest = hand.filter((c) => c !== card);
  if ((rank === "7" || rank === "9") && next <= 2) return { kind: "stopThem", cards: next };
  if (rank === "7") return { kind: "seven" };
  if (rank === "8" || (rank === "9" && seats === 2)) return { kind: "again" };
  if (rank === "9") return { kind: "skip" };
  if (rest.filter((c) => !isSpecial(c)).length === 1 && cards.some((c) => c !== card && !isSpecial(c))) return { kind: "keepPlain" };
  const same = rest.filter((c) => suitOf(c) === suitOf(card)).length;
  if (same >= 2) return { kind: "longSuit", count: same };
  if (pointsOf(card) === 10) return { kind: "costly", points: 10 };
  return { kind: "average" };
}
