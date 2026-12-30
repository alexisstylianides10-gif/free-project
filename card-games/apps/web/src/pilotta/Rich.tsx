import type { Suit } from "@cards/pilotta";
import { SuitMark } from "./Card.tsx";

/** Text in which {S}, {H}, {D} and {C} become suit marks. */
export function Rich({ text, suits }: { text: string; suits: Record<Suit, string> }) {
  return <>{text.split(/\{([SHDC])\}/).map((part, i) => (i % 2 ? <SuitMark key={i} suit={part as Suit} label={suits[part as Suit]} /> : part))}</>;
}
