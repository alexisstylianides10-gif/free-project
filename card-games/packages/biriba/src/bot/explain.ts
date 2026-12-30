import type { RandomInt } from "@cards/core";
import type { Card } from "../cards.ts";
import { type Action, type BotInput, positionIn } from "../game.ts";
import { isBiriba } from "../groups.ts";
import { lay } from "../turn.ts";
import { SKILLS, compare, dangerOf, plan, standing, think } from "./decide.ts";

export type Why =
  /** These cards of the pile can be put down at once. */
  | { kind: "pileFits"; cards: Card[] }
  | { kind: "pileGrows"; count: number }
  | { kind: "pileNoUse" }
  | { kind: "cannotTake" }
  | { kind: "pass" }
  | { kind: "biriba"; clean: boolean }
  | { kind: "takesBiribaki" }
  /** On the way to an empty hand. */
  | { kind: "emptying" }
  | { kind: "grows"; size: number }
  | { kind: "opens" }
  | { kind: "closes" }
  /** The other team could use `instead`. */
  | { kind: "safe"; instead: Card }
  | { kind: "alone" };

export interface Hint {
  action: Action;
  why: Why;
}

/** The move the strongest bot would make, and the main reason for it. */
export function explain(input: BotInput, random: RandomInt): Hint | null {
  const { view } = input;
  const { legal } = view;
  if (!legal) return null;
  const mind = think(input, SKILLS.hard);
  if (legal.phase === "draw") {
    const rest: Action = { type: legal.draw ? "draw" : "pass" };
    if (!legal.take) return { action: rest, why: { kind: legal.draw ? "cannotTake" : "pass" } };
    const { take, draw } = compare(mind, random);
    if (!take || take.value <= (draw ?? standing(mind))) return { action: rest, why: { kind: legal.draw ? "pileNoUse" : "pass" } };
    const used = new Set(take.lays.flatMap((l) => l.cards));
    const cards = [...new Set(view.pile)].filter((c) => used.has(c));
    return { action: { type: "take" }, why: cards.length > 0 ? { kind: "pileFits", cards } : { kind: "pileGrows", count: view.pile.length } };
  }

  const position = positionIn(view);
  const best = plan(mind, position, random)!;
  const [first] = best.lays;
  if (first) {
    const after = lay(position, first);
    if (!after.ok) throw new Error(after.code);
    const group = after.value.groups[after.value.at]!;
    const had = first.to !== null && isBiriba(position.groups[first.to]!);
    const why: Why = after.value.emptied
      ? { kind: "takesBiribaki" }
      : isBiriba(group) && !had
        ? { kind: "biriba", clean: group.wild === null }
        : best.discard === null || position.hand.length - best.lays.flatMap((l) => l.cards).length === 1
          ? { kind: "emptying" }
          : first.to === null
            ? { kind: "opens" }
            : { kind: "grows", size: group.cards.length };
    return { action: { type: "lay", ...first }, why };
  }
  const card = best.discard!;
  const action: Action = { type: "discard", card };
  if (position.hand.length === 1) return { action, why: { kind: position.hasBiribaki ? "closes" : "takesBiribaki" } };
  const mine = dangerOf(mind, card);
  const instead = [...new Set(position.hand)].filter((c) => c !== card && c !== position.barred).sort((a, b) => dangerOf(mind, b) - dangerOf(mind, a))[0];
  return { action, why: instead && mine < 1 && dangerOf(mind, instead) > 12 ? { kind: "safe", instead } : { kind: "alone" } };
}
