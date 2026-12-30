import { describe, expect, it } from "vitest";
import { DECK, HANDS, type Kind, POINTS, type Play, type Suit, choices, trickPoints, winnerOf } from "../src/index.ts";
import { cards } from "./helpers.ts";

const plays = (text: string): Play[] => cards(text).map((card, seat) => ({ seat, card }));
const may = (hand: string, trick: string, kind: Kind, trump: Suit | null = null) => {
  const { cards: list, limit } = choices(cards(hand), plays(trick), kind, trump);
  return `${list.join(" ")} | ${limit}`;
};

describe("cards", () => {
  it("are one pack of 52", () => expect(new Set(DECK).size).toBe(52));
});

describe("winning a trick", () => {
  it.each([
    ["5D KD 2D QD", null, 1],
    ["5D KS 2D 3H", null, 0],
    ["5D KD 2S AD", "S", 2],
    ["5D 3S 9S AD", "S", 2],
    ["5S 3S AH TS", "S", 3],
  ] as const)("%s with trumps %s", (trick, trump, seat) => expect(winnerOf(plays(trick), trump).seat).toBe(seat));
});

describe("leading", () => {
  it.each(["hearts", "king"] as const)("never a heart in %s while there is another suit", (kind) => {
    expect(may("KH 2H 5C", "", kind)).toBe("5C | noHeartLead");
    expect(may("KH 2H", "", kind)).toBe("KH 2H | null");
  });
  it.each(["tricks", "queens", "men", "last", "trumps"] as const)("anything in %s", (kind) => {
    expect(may("KH 2H 5C", "", kind, kind === "trumps" ? "H" : null)).toBe("KH 2H 5C | null");
  });
});

describe("following", () => {
  it("means the suit led", () => {
    expect(may("KH 2H 5C", "9H", "tricks")).toBe("KH 2H | followSuit");
    expect(may("KH 2H", "9H", "tricks")).toBe("KH 2H | null");
  });
  it("lets go of a costly card that is beaten already", () => {
    expect(may("QD 3D 5C", "KD", "queens")).toBe("QD | costlyUnder");
    expect(may("QD 3D 5C", "JD", "queens")).toBe("QD 3D | followSuit");
    expect(may("JD 3D KD", "QD", "men")).toBe("JD | costlyUnder");
    expect(may("KH 3H", "AH", "king")).toBe("KH | costlyUnder");
    expect(may("KH 3H", "QH", "king")).toBe("KH 3H | null");
    // A high card of another suit beats nothing.
    expect(may("QD 3D 5C", "2D AS", "queens")).toBe("QD 3D | followSuit");
  });
  it("counts every heart as costly in hearts, so only the higher ones may be kept", () => {
    expect(may("KH 9H 3H 2C", "TH", "hearts")).toBe("9H 3H | costlyUnder");
    expect(may("KH QH", "TH", "hearts")).toBe("KH QH | null");
  });
});

describe("without the suit led", () => {
  it("a costly card goes if there is one", () => {
    expect(may("QS QH 5C", "KD", "queens")).toBe("QS QH | costlyOff");
    expect(may("KH 5C 3H", "KD", "king")).toBe("KH | costlyOff");
    expect(may("4H 5C 3H", "KD", "hearts")).toBe("4H 3H | costlyOff");
    expect(may("4H 5C 3H", "KD", "queens")).toBe("4H 5C 3H | null");
  });
  it.each(["tricks", "last"] as const)("anything goes in %s", (kind) => expect(may("KH 5C QS", "KD", kind)).toBe("KH 5C QS | null"));
  it("a trump goes if there is one, higher or not", () => {
    expect(may("2S AS 5C", "KD 9S", "trumps", "S")).toBe("2S AS | mustTrump");
    expect(may("7H 5C", "KD 9S", "trumps", "S")).toBe("7H 5C | null");
  });
});

describe("points", () => {
  it.each([
    ["tricks", "2D 3D 4D 5D", 4, -20], ["hearts", "2D 3H KH 5D", 4, -40], ["queens", "QD QS 4D 5D", 4, -100], ["men", "KD JD QD KH", 4, -90],
    ["king", "KH 3H 4H 5H", 4, -160], ["last", "2D 3D 4D 5D", 11, 0], ["last", "2D 3D 4D 5D", 12, -90], ["last", "2D 3D 4D 5D", 13, -90], ["trumps", "2D 3D 4D 5D", 1, 25],
  ] as const)("in %s for %s as trick %i: %i", (kind, trick, number, points) => expect(trickPoints(plays(trick), kind, number)).toBe(points));

  it("add up as in the rules file", () => {
    const whole = { tricks: 13, hearts: 13, queens: 4, men: 8, king: 1, last: 2, trumps: 13 };
    const sums = HANDS.map((kind) => whole[kind] * POINTS[kind]);
    expect(sums).toEqual([-260, -260, -200, -240, -160, -180, 325, 325, 325, 325]);
    expect(sums.reduce((a, b) => a + b)).toBe(0);
  });
});
