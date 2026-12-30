import { describe, expect, it } from "vitest";
import { type Card, DECK, mustRedeal, pointsOf, rankOf, scoreRound, takes, worth, xeriPoints } from "../src/index.ts";
import { cards } from "./helpers.ts";

it.each([
  ["7S", "7D", true], ["7S", "8S", false], ["JS", "8S", true], ["JS", "JD", true], ["8S", "JD", false], ["JS", null, false], ["7S", null, false],
] as const)("%s on %s takes the pile: %s", (card, top, result) => expect(takes(card, top)).toBe(result));

it.each([
  ["7S", "7D", 10], ["JS", "JD", 20], ["JS", "7D", 0], ["7S", "8D 7D", 0], ["JS", "8D JD", 0], ["7S", "8D", 0], ["7S", "", 0],
] as const)("%s on the pile [%s] earns %i extra", (card, pile, points) => expect(xeriPoints(card, cards(pile))).toBe(points));

it.each([
  ["2S 3S 4S JS", true], ["2S 3S 7S 7D", true], ["7S 7D 3S 4S", false], ["JS 3S 4S 5S", false], ["2S 3S JS 5S", false],
] as const)("opening %s is dealt again: %s", (opening, again) => expect(mustRedeal(cards(opening))).toBe(again));

describe("points", () => {
  it("are 22 for the whole pack, before most cards", () => expect(worth(DECK)).toBe(22));
  it.each([["AS", 1], ["KS", 1], ["QS", 1], ["JS", 1], ["TS", 1], ["TD", 2], ["2C", 1], ["2S", 0], ["9D", 0], ["3C", 0]] as const)("%s is worth %i", (card, points) => expect(pointsOf(card)).toBe(points));

  it("add up as in the example of the rules file", () => {
    const honours = DECK.filter((c) => "AKQJT".includes(rankOf(c)));
    const plain = DECK.filter((c) => !honours.includes(c) && c !== "2C");
    const ana = [...honours.filter((c) => c === "TD"), ...honours.filter((c) => c !== "TD").slice(0, 10), ...plain.slice(0, 19)];
    const bill = DECK.filter((c) => !ana.includes(c));
    const [a, b] = scoreRound([ana, bill], [10, 0]);
    expect(a).toEqual({ cards: 30, honours: 11, goodTen: 1, goodTwo: 0, most: 3, xeris: 10, total: 25 });
    expect(b).toEqual({ cards: 22, honours: 9, goodTen: 0, goodTwo: 1, most: 0, xeris: 0, total: 10 });
  });
  it("give nobody the 3 when both have 26 cards", () => {
    const [a, b] = scoreRound([DECK.slice(0, 26) as Card[], DECK.slice(26) as Card[]], [0, 0]);
    expect([a.most, b.most, a.total + b.total]).toEqual([0, 0, 22]);
  });
});
