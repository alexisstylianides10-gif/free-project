import type { Suit } from "../cards.ts";
import { type Group, BIRIBA, FULL } from "../groups.ts";
import { bonusOf } from "../scoring.ts";

export { type Group, BIRIBA, FULL };

/** The bonus this group would bring with `size` cards, as clean or dirty as it is now. */
export const bonusOfSize = (group: Group, size: number, kozi: Suit | null) =>
  bonusOf({ ...group, cards: Array(size).fill(group.cards[0]) }, kozi);
