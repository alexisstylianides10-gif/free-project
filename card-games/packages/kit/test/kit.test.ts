import { seededRandom } from "@cards/core";
import { expect, it } from "vitest";
import { type Card, addingTo, arrange, beloteLegal, belotePoints, PACK32, costIn, meldsIn, split, splitter, unions, winnerOf } from "../src/index.ts";

const cards = (text: string): Card[] => text.split(" ");
const trick = (text: string) => cards(text).map((card, seat) => ({ seat, card }));

it("knows who wins a trick", () => {
  expect(winnerOf(trick("7H AH 2S KH"), null).seat).toBe(1);
  expect(winnerOf(trick("7H AH 2S KH"), "S").seat).toBe(2);
});

it("counts 152 card points in 32 cards", () => {
  expect(PACK32.reduce((sum, c) => sum + belotePoints(c, "H"), 0)).toBe(152);
});

it("makes players follow, trump and go higher", () => {
  expect(beloteLegal(cards("7H AH 9S"), trick("KH"), "S", "always")).toEqual(["AH"]);
  expect(beloteLegal(cards("7H AH 9S"), trick("KH"), "S", "trumps")).toEqual(["7H", "AH"]);
  expect(beloteLegal(cards("9S QS 7D"), trick("KH AS"), "S", "trumps")).toEqual(["9S"]);
  expect(beloteLegal(cards("8S QS 7D"), trick("KH AS"), "S", "trumps")).toEqual(["8S", "QS"]);
  expect(beloteLegal(cards("8C 7D"), trick("KH AS"), "S", "always")).toEqual(["8C", "7D"]);
});

it("finds runs and fours of a kind", () => {
  expect(meldsIn(cards("QH JH TH 9H 7S 8S 9S AD")).map((m) => m.cards.join(" "))).toEqual(["9S 8S 7S", "QH JH TH 9H"]);
  expect(meldsIn(cards("QH QS QD QC AS KS 7D 8D"))).toHaveLength(2);
});

it("adds numbers up in every way", () => {
  expect(addingTo(cards("AS 2S 3S 6S 7S"), 10).map((g) => g.join(" ")).sort()).toEqual(["3S 7S", "AS 2S 7S", "AS 3S 6S"]);
  expect(unions([["AS", "8S"], ["4S", "5S"], ["8S", "KS"]])).toHaveLength(5);
});

it("puts sets and runs in order, with at most one wild card", () => {
  expect(arrange(cards("5H 5S 5D"))?.kind).toBe("set");
  expect(arrange(cards("5H 5S 5S"))).toBeNull();
  expect(arrange(cards("5H 5S XX"))).toMatchObject({ kind: "set", wild: 2 });
  expect(arrange(cards("7H 5H XX"))).toMatchObject({ kind: "run", cards: cards("5H XX 7H") });
  expect(arrange(cards("QH KH AH"))?.cards).toEqual(cards("QH KH AH"));
  expect(arrange(cards("2H AH 3H"))?.cards).toEqual(cards("AH 2H 3H"));
  expect(arrange(cards("KH AH 2H"))).toBeNull();
  expect(arrange(cards("KH AH XX"))?.cards).toEqual(cards("XX KH AH"));
  expect(arrange(cards("KH XX XX"))).toBeNull();
  expect(arrange(cards("5H 8H XX"))).toBeNull();
});

it("splits a hand so that as little as possible is left over", () => {
  const { groups, rest } = split(cards("4H 5H 6H 6S 6D KC QC XX 2D 9C"));
  expect(groups.flat().length + rest.length).toBe(10);
  // Checked against every way to choose, on small random hands.
  const random = seededRandom(3);
  const pool = cards("4H 5H 6H 7H 4S 4D 5S 5D 6S 6D XX 7S 8H 4H 5H");
  for (let i = 0; i < 60; i++) {
    const hand = [...pool].sort(() => random(3) - 1).slice(0, 7);
    const search = (left: Card[]): number => {
      let best = costIn(left);
      for (let mask = 1; mask < 1 << left.length; mask++) {
        if (!(mask & 1)) continue;
        const some = left.filter((_, j) => mask & (1 << j));
        if (some.length >= 3 && arrange(some)) best = Math.min(best, search(left.filter((_, j) => !(mask & (1 << j)))));
      }
      return left.length === 0 ? 0 : Math.min(best, costIn(left.slice(0, 1)) + search(left.slice(1)));
    };
    expect(split(hand).cost).toBe(search(hand));
  }
  const all = splitter(cards("4H 5H 6H 9C"));
  expect(all(3).rest).toEqual([]);
  expect(all(0).cost).toBe(20);
});
