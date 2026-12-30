import type { Suit } from "../Card.tsx";
import type { Step, Text } from "../lesson.ts";
import type { Pair } from "./spec.ts";

// Short ways to write lessons down.

export const cards = (text: string) => (text ? text.split(" ") : []);
export const text = ([en, el]: Pair): Text => ({ en, el });
interface Extra {
  trick?: string;
  trump?: Suit;
  cards?: string;
}
const scene = ({ trick, trump, cards: shown }: Extra) => ({ ...(trick ? { trick: cards(trick) } : {}), ...(trump ? { trump } : {}), ...(shown ? { cards: cards(shown) } : {}) });

export const tell = (words: Pair, extra: Extra = {}): Step => ({ kind: "tell", text: text(words), ...scene(extra) });
/** Tap the one right card in the hand. */
export const pick = (words: Pair, hand: string, right: (card: string) => boolean, good: Pair, bad: Pair, extra: Extra = {}): Step =>
  ({ kind: "pick", from: "hand", text: text(words), hand: cards(hand), right, good: text(good), bad: text(bad), ...scene(extra) });
/** Tap every card that fits. */
export const pickAll = (words: Pair, hand: string, right: (card: string) => boolean, good: Pair, bad: Pair, extra: Extra = {}): Step =>
  ({ kind: "pickAll", text: text(words), hand: cards(hand), right, good: text(good), bad: text(bad), ...scene(extra) });
export const choose = (words: Pair, options: (Pair | number)[], right: number, good: Pair, bad: Pair, extra: Extra = {}): Step =>
  ({ kind: "choose", text: text(words), options: options.map((o) => (typeof o === "number" ? { en: `${o}`, el: `${o}` } : text(o))), right, good: text(good), bad: text(bad), ...scene(extra) });
/** A question about a number that the engine worked out. */
export const howMany = (words: Pair, options: number[], right: number, good: Pair, bad: Pair, extra: Extra = {}): Step => choose(words, options, options.indexOf(right), good, bad, extra);
