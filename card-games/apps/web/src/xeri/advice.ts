import type { Action, Why } from "@cards/xeri";
import type { Words } from "./words.ts";

export const moveText = (action: Action, x: Words) => (action.type === "play" ? x.play(`[${action.card}]`) : "");

export function whyText(why: Why, x: Words): string {
  switch (why.kind) {
    case "xeri":
      return x.why.xeri(why.points);
    case "match":
    case "jack":
      return x.why[why.kind](why.count, why.points);
    default:
      return x.why[why.kind];
  }
}
