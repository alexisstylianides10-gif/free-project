import { type Card, type Suit, pointsIn } from "./cards.ts";
import { FULL, type Group, isBiriba } from "./groups.ts";

/** The first value is the default. */
export const OPTION_VALUES = {
  /** A team needs more than this to win. */
  target: [3000, 1000, 5000],
  /** Whether equal cards make a group. */
  sets: [true, false],
} as const;
export type Options = { [K in keyof typeof OPTION_VALUES]: (typeof OPTION_VALUES)[K][number] };

export const CLOSING = 100;
export const NO_BIRIBAKI = -100;

/** The bonus for a biriba, without its cards. */
export function bonusOf(group: Group, kozi: Suit | null): number {
  if (!isBiriba(group)) return 0;
  const clean = group.kind === "set" ? 300 : (group.cards.length === FULL ? 1000 : 200) * (group.suit === kozi ? 2 : 1);
  return group.wild === null ? clean : clean / 2;
}

export interface TeamScore {
  biribas: number;
  /** Cards on the table. */
  table: number;
  /** Cards left in hand, as a negative number. */
  hand: number;
  closing: number;
  biribaki: number;
  total: number;
}

export function scoreTeam(facts: {
  groups: readonly Group[];
  kozi: Suit | null;
  /** Cards left in the hands of the team, without a biribaki nobody has played from. */
  left: readonly Card[];
  closed: boolean;
  /** The team took its biribaki and its player had a turn with it. */
  usedBiribaki: boolean;
}): TeamScore {
  const biribas = facts.groups.reduce((sum, g) => sum + bonusOf(g, facts.kozi), 0);
  const table = facts.groups.reduce((sum, g) => sum + pointsIn(g.cards), 0);
  // `0 -` so that nothing left is 0 and not -0.
  const hand = 0 - pointsIn(facts.left);
  const closing = facts.closed ? CLOSING : 0;
  const biribaki = facts.usedBiribaki ? 0 : NO_BIRIBAKI;
  return { biribas, table, hand, closing, biribaki, total: biribas + table + hand + closing + biribaki };
}
