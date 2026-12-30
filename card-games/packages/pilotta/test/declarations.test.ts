import { describe, expect, it } from "vitest";
import { type Suit, compareDeclarations, declarationWinner, findDeclarations } from "../src/index.ts";
import { cards } from "./helpers.ts";

const find = (hand: string) => findDeclarations(cards(hand)).map((d) => `${d.cards.join(" ")} = ${d.points}`);
const best = (hand: string) => findDeclarations(cards(hand))[0]!;
const compare = (a: string, b: string, trump: Suit = "S") => Math.sign(compareDeclarations(best(a), best(b), trump));
const winner = (a: string, b: string, trump: Suit = "S") =>
  declarationWinner([findDeclarations(cards(a)), findDeclarations(cards(b))], trump);

describe("finding declarations (section 7)", () => {
  it("scores runs of 3, 4 and 5", () => {
    expect(find("7H 8H 9H")).toEqual(["9H 8H 7H = 20"]);
    expect(find("7H 8H 9H TH")).toEqual(["TH 9H 8H 7H = 50"]);
    expect(find("7H 8H 9H TH JH")).toEqual(["JH TH 9H 8H 7H = 100"]);
  });

  it("uses the normal order for runs, not the order of strength", () => {
    expect(find("9H TH JH")).toHaveLength(1);
    expect(find("AH TH KH")).toEqual([]);
    expect(find("KH AH 7H")).toEqual([]);
  });

  it("needs one suit for a run", () => expect(find("7H 8D 9H")).toEqual([]));

  it("scores four of a kind", () => {
    for (const [rank, points] of [["J", 200], ["9", 150], ["A", 100], ["T", 100], ["K", 100], ["Q", 100]] as const) {
      expect(best(`${rank}S ${rank}H ${rank}D ${rank}C`).points).toBe(points);
    }
  });

  it("gives nothing for four 7s or 8s", () => expect(find("7S 7H 7D 7C 8S 8H 8D 8C")).toEqual([]));

  it("finds several in one hand", () => {
    expect(find("7H 8H 9H AS KS QS JS 7D")).toEqual(["AS KS QS JS = 50", "9H 8H 7H = 20"]);
  });

  it("treats a run of 6, 7 or 8 as one worth 100 (Q5)", () => {
    expect(find("7H 8H 9H TH JH QH")).toEqual(["QH JH TH 9H 8H 7H = 100"]);
    expect(find("7H 8H 9H TH JH QH KH AH")).toEqual(["AH KH QH JH TH 9H 8H 7H = 100"]);
  });

  it("never uses a card twice", () => {
    expect(find("JS JH JD JC TH 9H 8H 7D")).toEqual(["JS JH JD JC = 200", "TH 9H 8H = 20"]);
    expect(find("JS JH JD JC TH 9H 7D 7C")).toEqual(["JS JH JD JC = 200"]);
  });
});

describe("which declaration is higher (section 7)", () => {
  it("puts four Js, then four 9s, then other fours", () => {
    expect(compare("JS JH JD JC", "9S 9H 9D 9C")).toBe(1);
    expect(compare("9S 9H 9D 9C", "AS AH AD AC")).toBe(1);
  });
  it("puts four of a kind above a run of 5", () => expect(compare("QS QH QD QC", "AH KH QH JH TH")).toBe(1));
  it("orders fours worth 100 as A, 10, K, Q (Q7)", () => {
    const fours = ["A", "T", "K", "Q"].map((r) => `${r}S ${r}H ${r}D ${r}C`);
    for (let i = 1; i < 4; i++) expect(compare(fours[i - 1]!, fours[i]!)).toBe(1);
  });
  it("puts a longer run first, even above 5 cards", () => {
    expect(compare("7H 8H 9H TH", "AD KD QD")).toBe(1);
    expect(compare("7H 8H 9H TH JH QH", "AD KD QD JD TD")).toBe(1);
  });
  it("then compares the top card", () => expect(compare("QH JH TH", "JD TD 9D")).toBe(1));
  it("then prefers trumps", () => {
    expect(compare("QS JS TS", "QD JD TD")).toBe(1);
    expect(compare("QD JD TD", "QS JS TS")).toBe(-1);
  });
  it("puts the top card before trumps", () => expect(compare("QD JD TD", "JS TS 9S")).toBe(1));
  it("otherwise calls it equal", () => expect(compare("QD JD TD", "QH JH TH")).toBe(0));
});

describe("who scores declarations (section 7)", () => {
  it("is nobody without declarations", () => expect(winner("7H", "7D")).toBe(null));
  it("is the only team with one", () => {
    expect(winner("7H 8H 9H", "7D")).toBe(0);
    expect(winner("7H", "7D 8D 9D")).toBe(1);
  });
  it("is the team with the single highest, not the most points", () => {
    expect(winner("7H 8H 9H TH 7C 8C 9C", "AD KD QD JD TD")).toBe(1);
  });
  it("is nobody when the best are equal and neither is trumps (Q8)", () => {
    expect(winner("QD JD TD 7C 8C 9C", "QH JH TH")).toBe(null);
  });
});
