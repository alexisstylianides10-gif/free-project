import { type Card, type Suit, heightOf, rankOf, suitOf } from "./cards.ts";

export const SEATS = 4;
export const TRICKS = 13;

/** What a hand is about. All but the last kind cost points. */
export const KINDS = ["tricks", "hearts", "queens", "men", "king", "last", "trumps"] as const;
export type Kind = (typeof KINDS)[number];

/** The ten hands of a game. */
export const HANDS: readonly Kind[] = ["tricks", "hearts", "queens", "men", "king", "last", "trumps", "trumps", "trumps", "trumps"];

/** For each trick, each card of a kind, or the king of hearts. */
export const POINTS: Record<Kind, number> = { tricks: -20, hearts: -20, queens: -50, men: -30, king: -160, last: -90, trumps: 25 };

export interface Play {
  seat: number;
  card: Card;
}

/** Whether taking this card costs points in this kind of hand. */
export function isCostly(card: Card, kind: Kind): boolean {
  switch (kind) {
    case "hearts":
      return suitOf(card) === "H";
    case "queens":
      return rankOf(card) === "Q";
    case "men":
      return rankOf(card) === "K" || rankOf(card) === "J";
    case "king":
      return card === "KH";
    default:
      return false;
  }
}
/** How many such cards the pack has. 0 where tricks count and not cards. */
export const COSTLY: Record<Kind, number> = { tricks: 0, hearts: 13, queens: 4, men: 8, king: 1, last: 0, trumps: 0 };

const beats = (card: Card, best: Card, trump: Suit | null) =>
  suitOf(card) === suitOf(best) ? heightOf(card) > heightOf(best) : suitOf(card) === trump;

/** The play that wins, or is winning so far. */
export const winnerOf = (trick: readonly Play[], trump: Suit | null): Play =>
  trick.reduce((best, play) => (beats(play.card, best.card, trump) ? play : best));

/** Points for a finished trick. `number` counts from 1. */
export function trickPoints(trick: readonly Play[], kind: Kind, number: number): number {
  if (kind === "tricks" || kind === "trumps") return POINTS[kind];
  if (kind === "last") return number > TRICKS - 2 ? POINTS.last : 0;
  return trick.filter((p) => isCostly(p.card, kind)).length * POINTS[kind];
}

/** Why some cards may not be played now. */
export type Limit =
  /** Hearts may not be led. */
  | "noHeartLead"
  | "followSuit"
  /** A costly card that a higher one beats has to go. */
  | "costlyUnder"
  /** Without the suit led, a costly card has to go. */
  | "costlyOff"
  | "mustTrump";

/** The cards that may be played, and the rule that bars the others. */
export function choices(hand: readonly Card[], trick: readonly Play[], kind: Kind, trump: Suit | null): { cards: Card[]; limit: Limit | null } {
  const some = (cards: Card[], limit: Limit) => (cards.length === hand.length ? { cards, limit: null } : { cards, limit });
  const [first] = trick;
  if (!first) {
    const others = hand.filter((c) => suitOf(c) !== "H");
    return (kind === "hearts" || kind === "king") && others.length > 0 ? some(others, "noHeartLead") : { cards: [...hand], limit: null };
  }
  const led = suitOf(first.card);
  const same = hand.filter((c) => suitOf(c) === led);
  if (same.length > 0) {
    const highest = Math.max(...trick.filter((p) => suitOf(p.card) === led).map((p) => heightOf(p.card)));
    const under = same.filter((c) => isCostly(c, kind) && heightOf(c) < highest);
    return under.length > 0 && under.length < same.length ? { cards: under, limit: "costlyUnder" } : some(same, "followSuit");
  }
  const costly = hand.filter((c) => isCostly(c, kind));
  if (costly.length > 0) return some(costly, "costlyOff");
  const trumps = hand.filter((c) => suitOf(c) === trump);
  return trumps.length > 0 ? some(trumps, "mustTrump") : { cards: [...hand], limit: null };
}
