import type { Result } from "@cards/core";
import { type Card, without } from "./cards.ts";
import { type Group, type Lay, arrange, candidates, extend, isBiriba } from "./groups.ts";

/** What decides whether a player may put cards down. All of it is known to that player. */
export interface Position {
  hand: Card[];
  /** The groups of the player's team. */
  groups: Group[];
  sets: boolean;
  /** The team has taken its biribaki. */
  hasBiribaki: boolean;
  /** One of these must still be put down in this turn. Empty if there is no such duty. */
  mustUse: Card[];
  /** Taken as the only card of the discard pile, so it can't be discarded in this turn. */
  barred: Card | null;
}

export type LayError =
  | "cardNotInHand"
  | "notAGroup"
  /** A wild card fits at both ends, so `low` has to say where. */
  | "chooseEnd"
  /** Two cards must stay in hand, because the team has no biriba yet. */
  | "needsBiriba"
  /** One card must stay, to close with a discard. */
  | "keepOne"
  /** Only the card that can't be discarded would be left. */
  | "nothingToDiscard"
  | "useThePile";

const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
const fail = <C extends string>(code: C): Result<never, C> => ({ ok: false, code });

/** Whether the turn can end with a discard from this hand. */
export function canDiscard({ hand, groups, hasBiribaki, barred }: Position): boolean {
  return hand.some((c) => c !== barred) && (hand.length > 1 || hasBiribaki || groups.some(isBiriba));
}

/** The groups these cards could become, without asking whether the rest of the turn works out. */
export const placements = (position: Position, to: number | null, cards: readonly Card[]): Group[] => {
  if (to === null) return arrange(cards, position.sets);
  const group = position.groups[to];
  return group && cards.length > 0 ? extend(group, cards, position.sets) : [];
};

/** Puts cards down. Refuses whatever would leave no legal way to end the turn. */
export function lay(position: Position, { to, cards, low }: Lay): Result<Position & { emptied: boolean; at: number }, LayError> {
  const hand = without(position.hand, cards);
  if (!hand) return fail("cardNotInHand");
  const ways = placements(position, to, cards);
  if (ways.length === 0) return fail("notAGroup");
  const group = low === undefined ? ways[0]! : ways.find((g) => g.kind === "set" || g.low === low);
  if (!group) return fail("notAGroup");
  if (low === undefined && ways.length > 1) return fail("chooseEnd");

  const groups = [...position.groups];
  const at = to ?? groups.length;
  groups[at] = group;
  const mustUse = position.mustUse.some((c) => cards.includes(c)) ? [] : position.mustUse;
  const next = { ...position, hand, groups, mustUse, emptied: hand.length === 0, at };
  if (hand.length === 0) {
    if (position.hasBiribaki) return fail("keepOne");
    return groups.some(isBiriba) ? ok(next) : fail("needsBiriba");
  }
  if (hand.length === 1 && !position.hasBiribaki && !groups.some(isBiriba)) return fail("needsBiriba");
  if (!canDiscard(next)) return fail("nothingToDiscard");
  if (mustUse.length > 0 && !canUse(next)) return fail("useThePile");
  return ok(next);
}

/** Whether one of the cards that must be used can be put down. */
export function canUse(position: Position): boolean {
  const free = { ...position, mustUse: [] };
  return candidates(position.hand, position.groups, position.sets).some(
    (c) => c.cards.some((card) => position.mustUse.includes(card)) && lay(free, c).ok,
  );
}

/** The position after taking the discard pile, or null if that is not allowed. */
export function takePile(position: Position, pile: readonly Card[], mustUse: boolean): Position | null {
  if (pile.length === 0) return null;
  const next: Position = {
    ...position,
    hand: [...position.hand, ...pile],
    barred: pile.length === 1 ? pile[0]! : null,
    mustUse: mustUse ? [...pile] : [],
  };
  if (!next.hand.some((c) => c !== next.barred)) return null;
  return mustUse && !canUse(next) ? null : next;
}
