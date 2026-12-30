import type { Suit } from "./Card.tsx";
import type { Language } from "./strings.ts";

/** Marks in a text are explained at Rich. */
export type Text = Record<Language, string>;

interface Scene<Card> {
  text: Text;
  /** Cards on the table, in playing order, and who plays next is you. */
  trick?: Card[];
  trump?: Suit;
}

export type Step<Card extends string = string> =
  | (Scene<Card> & { kind: "tell"; cards?: Card[] })
  /** Tap the one right card, in the trick or in your hand. */
  | (Scene<Card> & { kind: "pick"; from: "trick" | "hand"; hand?: Card[]; right: (card: Card) => boolean; good: Text; bad: Text })
  /** Tap every card that fits, then check. */
  | (Scene<Card> & { kind: "pickAll"; hand: Card[]; right: (card: Card) => boolean; good: Text; bad: Text })
  | (Scene<Card> & { kind: "choose"; cards?: Card[]; options: Text[]; right: number; good: Text; bad: Text });

export interface Lesson<Card extends string = string> {
  id: string;
  title: Text;
  steps: Step<Card>[];
}
