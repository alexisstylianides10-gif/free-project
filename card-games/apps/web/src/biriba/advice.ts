import type { Action, Card, Why } from "@cards/biriba";
import type { Words } from "./words.ts";

/** Cards in a text, which Rich draws. */
const show = (cards: readonly Card[]) => `[${cards.join(" ")}]`;

export function moveText(action: Action, b: Words): string {
  switch (action.type) {
    case "lay":
      return (action.to === null ? b.move.lay : b.move.add)(show(action.cards));
    case "discard":
      return b.move.discard(show([action.card]));
    case "nextHand":
      return "";
    default:
      return b.move[action.type];
  }
}

export function whyText(why: Why, b: Words): string {
  switch (why.kind) {
    case "pileFits":
      return b.why.pileFits(show(why.cards));
    case "pileGrows":
      return b.why.pileGrows(why.count);
    case "biriba":
      return why.clean ? b.why.cleanBiriba : b.why.dirtyBiriba;
    case "grows":
      return b.why.grows(why.size);
    case "safe":
      return b.why.safe(show([why.instead]));
    default:
      return b.why[why.kind];
  }
}
