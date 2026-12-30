import type { BaseView, HandResult, Play, Why } from "@cards/kit";
import type { ComponentType } from "preact";
import type { Lesson } from "../lesson.ts";
import type { Language } from "../strings.ts";

// The games on the shelf share their screens. What is different about each stands in one Spec.

export type Pair = readonly [en: string, el: string];
export const say = (pair: Pair, language: Language) => pair[language === "en" ? 0 : 1];

export type AnyAction = { type: string; card?: string; cards?: string[]; to?: number };
export type View<X = {}> = BaseView<AnyAction> & X;

/** Something that lies open on the table and can be taken. */
export interface Item {
  id: string;
  cards: string[];
  /** Shown on cards that are piled up for a number. */
  value?: number;
}

/** A group on the table of a rummy game. */
export interface Laid {
  cards: string[];
  wild: number | null;
}

export interface MiddleProps<V> {
  view: V;
  words: (pair: Pair) => string;
}

export interface Spec<V extends View = View, A extends AnyAction = AnyAction> {
  id: string;
  title: Pair;
  /** The Greek name after "let's play". */
  asked: string;
  tagline: Pair;
  hero: string[];
  seats: readonly number[];
  /** Four play in pairs. */
  pairs: boolean;
  /** The one setting of the game, its values with the usual one first, and what each value is called. */
  option: { key: string; label: Pair; values: [value: number, name: Pair][] };
  counts: [what: Pair, worth: Pair][];
  lowWins?: boolean;

  /** One line about the hand: trumps, the contract, cards left. */
  about(view: V): Pair;
  /** Under a side's score. */
  note(view: V, side: number): Pair;
  /** What a player says just now. */
  says?(view: V, seat: number): Pair | null;
  /** What to do, when it is not simply playing a card. */
  ask?(view: V): Pair | null;
  /** Big news over the table. Shown when `id` changes. */
  news?(view: V): { id: string; title: Pair; note?: Pair; seat: number } | null;
  /** The name of a move, for buttons and hints. */
  move(action: A, view: V): Pair;
  /** Buttons that stand out as a warning. */
  loud?(action: A): boolean;
  /** Moves that are chosen by a number and a suit. "N" stands for no trumps. */
  bid?(action: A): { level: number; suit: string } | null;
  why: Record<string, Pair>;
  rows: Record<string, Pair>;
  notes: Record<string, Pair>;
  /** Puts more than a number into the text of a note. */
  noteText?(note: NonNullable<HandResult["note"]>, view: V): Pair;
  sort(hand: readonly string[], view: V): string[];

  tricks?: { of(view: V): { trick: Play[]; lastTrick: Play[] | null; tricksWon: number[] }; winner(trick: Play[], view: V): number; bad?(trick: Play[]): boolean };
  spread?: { items(view: V): Item[]; used(action: A): string[]; last(view: V): { seat: number; card: string; took: string[] } | null; step(view: V): number };
  rummy?: Rummy<V>;
  /** Drawn on the felt next to the trick. */
  Middle?: ComponentType<MiddleProps<V>>;
  lessons: Lesson[];
}

export interface Rummy<V> {
  deckLeft(view: V): number;
  /** The open card beside the pack, and what it is. */
  beside(view: V): { card: string | null; count: number; label: Pair };
  groups(view: V): Laid[];
  /** The best use of this player's own cards. */
  own(view: V): string[][];
  /** The card that has just been drawn. */
  drew(view: V): string | null;
  /** What each player did last. */
  deed(view: V, seat: number): Pair | null;
  /** Cards that a player was left with, at the end. */
  rest(view: V, seat: number): string[] | null;
  thrown?(view: V): string[];
  lawn: Pair;
  empty: Pair;
}

/** Fills {n}, {card}, {suit} and {who} in. Suits and cards become marks for Rich. */
/** What goes with a 1. */
const ONE: readonly Pair[] = [["points", "point"], ["cards", "card"], ["tricks", "trick"], ["πόντους", "πόντο"], ["χαρτιά", "χαρτί"], ["μπάζες", "μπάζα"]];
export function fill(text: string, { n, card, suit, who }: Partial<Omit<Why, "key">> & { who?: string }, language: Language): string {
  const one = n === 1 ? ONE.reduce((all, [more, single]) => all.replaceAll(`{n} ${more}`, `{n} ${single}`), text) : text;
  return one
    .replaceAll("{n}", String(n ?? ""))
    .replaceAll("{card}", card ? `[${card}]` : "")
    .replaceAll("{suit}", suit === "N" ? say(NO_TRUMPS, language) : suit ? `{${suit}}` : "")
    .replaceAll("{who}", who ?? "");
}
export const NO_TRUMPS: Pair = ["no trumps", "άχροα"];
export const suitWord = (suit: string | null): Pair => (suit === null || suit === "N" ? NO_TRUMPS : [`{${suit}}`, `{${suit}}`]);

export const both = (text: string | number): Pair => [`${text}`, `${text}`];
export const many = (n: number, one: Pair, more: Pair): Pair => [`${n} ${n === 1 ? one[0] : more[0]}`, `${n} ${n === 1 ? one[1] : more[1]}`];
export const cardsWord = (n: number) => many(n, ["card", "χαρτί"], ["cards", "χαρτιά"]);
export const tricksWord = (n: number) => many(n, ["trick", "μπάζα"], ["tricks", "μπάζες"]);
export const pointsWord = (n: number) => many(n, ["point", "πόντος"], ["points", "πόντοι"]);

/** Which side a seat is on. */
export const sideOfSeat = (spec: Pick<Spec, "pairs">, seat: number, seats: number) => (spec.pairs && seats === 4 ? seat % 2 : seat);
export const placeOfCard = (order: string) => (card: string) => order.indexOf(card[0]!);

/** Suits together with colours alternating, trumps first, highest first. */
export function bySuit(hand: readonly string[], trump: string | null, order = "23456789TJQKA", trumpOrder = order): string[] {
  const place = (c: string) => (c[1] === trump ? -1 : "SHCD".indexOf(c[1]!));
  const height = (c: string) => (c[1] === trump ? trumpOrder : order).indexOf(c[0]!);
  return [...hand].sort((a, b) => place(a) - place(b) || height(b) - height(a));
}
/** Equal numbers together, aces first. */
export const byNumber = (hand: readonly string[]) => [...hand].sort((a, b) => "A23456789TJQKX".indexOf(a[0]!) - "A23456789TJQKX".indexOf(b[0]!) || "SHCDX".indexOf(a[1]!) - "SHCDX".indexOf(b[1]!));
