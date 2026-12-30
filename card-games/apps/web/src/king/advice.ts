import type { Action, Why } from "@cards/king";
import type { Words } from "./words.ts";

export function moveText(action: Action, k: Words): string {
  switch (action.type) {
    case "play":
      return k.move.play(`[${action.card}]`);
    case "trumps":
      return k.move.trumps(`{${action.suit}}`);
    case "nextHand":
      return "";
  }
}

export function whyText(why: Why, k: Words): string {
  switch (why.kind) {
    case "trumps":
      return k.why.trumps(why.count, `{${why.suit}}`, why.tricks);
    case "giveAway":
      return k.why.giveAway(`[${why.card}]`);
    case "trumpIn":
      return k.why.trumpIn(`{${why.led}}`);
    case "average":
      return why.costs === "trumps" ? k.why.averageTrumps : k.why.averageCost;
    default:
      return k.why[why.kind];
  }
}
