import { type Card, DECK, rankOf } from "./cards.ts";

export const HAND = 6;
export const TARGET = 101;
export const MOST_CARDS = 3;
export const XERI = 10;
export const JACK_XERI = 20;

/** What a card is worth to whoever takes it. */
export const pointsOf = (card: Card) => ("AKQJT".includes(rankOf(card)) ? 1 : 0) + (card === "TD" || card === "2C" ? 1 : 0);
export const worth = (cards: readonly Card[]) => cards.reduce((sum, c) => sum + pointsOf(c), 0);

/** Whether a card takes the pile it is played on. */
export const takes = (card: Card, top: Card | null) => top !== null && (rankOf(card) === rankOf(top) || rankOf(card) === "J");

/** The extra points for a card played on this pile. 0 if it is no xeri. */
export function xeriPoints(card: Card, pile: readonly Card[]): number {
  if (pile.length !== 1 || rankOf(card) !== rankOf(pile[0]!)) return 0;
  return rankOf(card) === "J" ? JACK_XERI : XERI;
}

/** The last of the first four cards is on top. A jack or a pair there would be a gift to whoever starts. */
export const mustRedeal = (opening: readonly Card[]) => rankOf(opening[3]!) === "J" || rankOf(opening[3]!) === rankOf(opening[2]!);

export interface TeamScore {
  /** How many cards this side took. */
  cards: number;
  /** Aces, kings, queens, jacks and tens. */
  honours: number;
  goodTen: number;
  goodTwo: number;
  most: number;
  /** Points for all xeris. */
  xeris: number;
  total: number;
}

export function scoreRound(taken: readonly [Card[], Card[]], xeris: readonly [number, number]): [TeamScore, TeamScore] {
  const score = (team: 0 | 1): TeamScore => {
    const mine = taken[team];
    const goodTen = mine.includes("TD") ? 1 : 0;
    const goodTwo = mine.includes("2C") ? 1 : 0;
    const most = mine.length > DECK.length / 2 ? MOST_CARDS : 0;
    const honours = worth(mine) - goodTen - goodTwo;
    return { cards: mine.length, honours, goodTen, goodTwo, most, xeris: xeris[team], total: honours + goodTen + goodTwo + most + xeris[team] };
  };
  return [score(0), score(1)];
}
