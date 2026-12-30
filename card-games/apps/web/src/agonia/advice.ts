import { type Action, type Card, type View, type Why, isSpecial, rankOf } from "@cards/agonia";
import type { Words } from "./words.ts";

export function moveText(action: Action, x: Words): string {
  if (action.type === "play") return action.suit ? x.playAce(`[${action.card}]`, `{${action.suit}}`) : x.play(`[${action.card}]`);
  return action.type === "pass" ? x.pass : x.drawOne;
}

export function whyText(why: Why, x: Words): string {
  switch (why.kind) {
    case "takeSeven":
    case "answer":
    case "longSuit":
      return x.why[why.kind](why.count);
    case "stopThem":
      return x.why.stopThem(why.cards);
    case "costly":
      return x.why.costly(why.points);
    default:
      return x.why[why.kind];
  }
}

/** Why a card in my hand can't be played now. */
export function whyNot(card: Card, { due, hand, top }: View, x: Words): string {
  if (hand.length === 1 && isSpecial(card)) return x.not.last;
  if (due > 0) return x.not.answer;
  if (rankOf(card) === "A" && rankOf(top) === "A") return x.not.ace;
  return rankOf(top) === "A" ? x.not.suit : x.not.fit;
}
