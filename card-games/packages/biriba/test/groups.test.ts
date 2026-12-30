import { seededRandom, shuffle } from "@cards/core";
import { describe, expect, it } from "vitest";
import { type Card, DECK, arrange, candidates, extend, pointsIn } from "../src/index.ts";
import { cards, group } from "./helpers.ts";

const ways = (text: string, sets = true) => arrange(cards(text), sets).map((g) => (g.kind === "run" ? `${g.low}:${g.cards.join(" ")}` : g.cards.join(" ")));
const more = (start: string, added: string, low?: number) => extend(group(start, low), cards(added), true).map((g) => `${g.cards.join(" ")}${g.wild === null ? "" : ` wild ${g.wild}`}`);

describe("the cards", () => {
  it("are 108, worth 960 points in all", () => {
    expect(DECK).toHaveLength(108);
    expect(pointsIn(DECK)).toBe(960);
    expect(pointsIn(cards("XX AS 2S 8S KS 3S 7S"))).toBe(20 + 15 + 10 + 10 + 10 + 5 + 5);
  });
});

describe("runs", () => {
  it("take three or more in a row in one suit, in any order", () => {
    expect(ways("QH TH JH")).toEqual(["10:TH JH QH"]);
    expect(ways("TH JH")).toEqual([]);
    expect(ways("TH JH QS")).toEqual([]);
    expect(ways("TH JH KH AH")).toEqual([]);
    expect(ways("TH TH JH QH")).toEqual([]);
  });
  it("use the ace low or high, but never both or in the middle", () => {
    expect(ways("AS 2S 3S")).toEqual(["1:AS 2S 3S"]);
    expect(ways("QS KS AS")).toEqual(["12:QS KS AS"]);
    // Here the 2 can only stand for the queen.
    expect(ways("KS AS 2S")).toEqual(["12:2S KS AS"]);
    expect(ways("KS AS 3S")).toEqual([]);
    expect(ways("AS 2S 3S 4S 5S 6S 7S 8S 9S TS JS QS KS AS")).toEqual([]);
    expect(ways("AS 2S 3S 4S 5S 6S 7S 8S 9S TS JS QS KS")).toHaveLength(1);
    expect(ways("2S 3S 4S 5S 6S 7S 8S 9S TS JS QS KS AS")).toHaveLength(1);
  });
  it("allow one wild card, at either end or in a gap", () => {
    expect(ways("6D 8D XX")).toEqual(["6:6D XX 8D"]);
    expect(ways("6D 7D XX")).toEqual(["5:XX 6D 7D", "6:6D 7D XX"]);
    expect(ways("QD KD XX")).toEqual(["11:XX QD KD", "12:QD KD XX"]);
    expect(ways("6D 8D XX XX")).toEqual([]);
    expect(ways("6D 7D 8D XX 2S")).toEqual([]);
    expect(ways("6D 9D XX")).toEqual([]);
  });
  // The examples in Pagat's rules.
  it("count a 2 in its own place as an ordinary card", () => {
    expect(group("AS 2S 3S").wild).toBe(null);
    expect(group("AS 2H 3S").wild).toBe(1);
    expect(group("AS 2S 3S 2H 5S").wild).toBe(3);
    expect(group("AS 2S 3S 2S 5S").wild).toBe(3);
    expect(ways("AS XX 3S XX 5S")).toEqual([]);
    expect(ways("8D 2D TD JD QD XX AD")).toEqual([]);
  });
});

describe("sets", () => {
  it("take three or more of a rank, twins too, with one wild card", () => {
    expect(ways("9S 9S 9H")).toEqual(["9S 9S 9H"]);
    expect(ways("AS AH XX")).toEqual(["AS AH XX"]);
    expect(ways("AS XX XX")).toEqual([]);
    expect(ways("9S 9S 9H XX 2D")).toEqual([]);
    expect(ways("9S 9S 9H 9H 9D 9D 9C 9C XX")).toHaveLength(1);
  });
  it("are never made of 2s, and can be switched off", () => {
    expect(ways("2S 2H 2D")).toEqual([]);
    expect(ways("9S 9H 9D", false)).toEqual([]);
    expect(ways("9S TS JS", false)).toHaveLength(1);
  });
});

describe("adding to a group", () => {
  it("lengthens it at both ends", () => {
    expect(more("6C 7C 8C", "5C 9C")).toEqual(["5C 6C 7C 8C 9C"]);
    expect(more("6C 7C 8C", "TC")).toEqual([]);
    expect(more("6C 7C 8C", "6H 6S")).toEqual([]);
  });
  it("moves the wild card to an end when its place is taken", () => {
    expect(more("6C XX 8C 9C", "7C")).toEqual(["XX 6C 7C 8C 9C wild 0", "6C 7C 8C 9C XX wild 4"]);
    expect(more("6C 7C 8C 9C XX", "4C", 6)).toEqual(["4C XX 6C 7C 8C 9C wild 1"]);
  });
  it("turns a wild 2 into an ordinary one, and back", () => {
    expect(more("3S 4S 2S 6S 7S", "5S")).toContain("2S 3S 4S 5S 6S 7S");
    expect(more("2S 3S 4S 5S 6S 7S", "AS")).toEqual(["AS 2S 3S 4S 5S 6S 7S"]);
    expect(more("2S 3S 4S 5S 6S 7S", "9S")).toEqual(["3S 4S 5S 6S 7S 2S 9S wild 5"]);
  });
  it("never replaces one wild card by another", () => {
    expect(more("3S 4S 2S 6S 7S", "XX")).toEqual([]);
    expect(more("3S 4S 2S 6S 7S", "2H")).toEqual([]);
    expect(more("6C XX 8C", "2H")).toEqual([]);
    // Allowed in two steps, so allowed at once: the 5 frees the 2 first.
    expect(more("3S 4S 2S 6S 7S", "5S XX")).toContain("2S 3S 4S 5S 6S 7S XX wild 6");
  });
});

describe("the search for groups", () => {
  it("offers only things that can be put down, and misses none that matter", () => {
    const random = seededRandom(3);
    let offers = 0;
    for (let i = 0; i < 300; i++) {
      const deck = shuffle(DECK, random);
      const hand = deck.slice(0, 9);
      const list = candidates(hand, [], true);
      for (const c of list) expect(arrange(c.cards, true).length, c.cards.join(" ")).toBeGreaterThan(0);
      offers += list.length;
      // Every group of three cards is found, except with a joker where a 2 does the same.
      const groupsOf3 = hand.flatMap((a, x) => hand.slice(x + 1).flatMap((b, y) => hand.slice(x + y + 2).map((c): Card[] => [a, b, c])));
      if (groupsOf3.some((g) => arrange(g, true).length > 0)) expect(list.length).toBeGreaterThan(0);
      else expect(list).toEqual([]);
    }
    expect(offers).toBeGreaterThan(500);
  });

  it("finds an extension whenever one card has a place", () => {
    const starts = ["6C 7C 8C", "6C XX 8C 9C", "3S 4S 2S 6S 7S", "2S 3S 4S", "9S 9H 9D", "9S 9H XX", "QD KD AD"];
    for (const start of starts) {
      const from = arrange(cards(start), true)[0]!;
      for (const card of new Set(DECK)) {
        const possible = extend(from, [card], true).length > 0;
        const found = candidates([card], [from], true);
        for (const c of found) expect(extend(from, c.cards, true).length).toBeGreaterThan(0);
        if (possible !== found.length > 0) throw new Error(`${start} + ${card}: ${possible}`);
      }
    }
  });
});
