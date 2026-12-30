import { describe, expect, it } from "vitest";
import { type HandFacts, type Options, gameWinner, scoreHand } from "../src/index.ts";
import { defaults } from "./helpers.ts";

/** Team 0 bids. Totals are given as [bidders, defenders]. */
function score(bid: number, bidderTricks: number, facts: Partial<HandFacts> = {}, options: Partial<Options> = {}) {
  return scoreHand(
    {
      bidders: 0, bid, multiplier: 1, trickPoints: [bidderTricks, 162 - bidderTricks], tricksWon: [4, 4],
      declarations: [0, 0], pilotta: null, trumpJack: 0, ...facts,
    },
    defaults(options),
  );
}
const totals = (...args: Parameters<typeof score>) => score(...args).sheet.map((row) => row.total);

describe("examples in RULES.md section 10", () => {
  it("1: made", () => expect(totals(100, 112)).toEqual([21, 5]));
  it("2: failed", () => expect(totals(100, 98)).toEqual([0, 26]));
  it("3: rounding cannot save a bid", () => {
    expect(totals(120, 96, { declarations: [20, 0] })).toEqual([0, 30]);
  });
  it("4: defenders' pilotta", () => expect(totals(90, 101, { pilotta: 1 })).toEqual([19, 8]));
  it("5: both end in 6", () => expect(totals(110, 126)).toEqual([24, 3]));
  it("6: capot", () => {
    expect(totals(100, 162, { tricksWon: [8, 0], declarations: [50, 0] })).toEqual([40, 0]);
  });
  it("7: closed and made", () => expect(totals(100, 112, { multiplier: 2 })).toEqual([36, 0]));
  it("8: reopened and failed", () => expect(totals(100, 98, { multiplier: 4 })).toEqual([0, 56]));
});

describe("making the bid (section 9)", () => {
  it("needs the bid exactly or more", () => {
    expect(score(80, 80).made).toBe(true);
    expect(score(80, 79).made).toBe(false);
  });
  it("counts declarations and pilotta", () => {
    expect(score(130, 80, { declarations: [50, 0] }).made).toBe(true);
    expect(score(100, 80, { pilotta: 0 }).made).toBe(true);
  });
  it("does not count the defenders' declarations or pilotta", () => {
    expect(score(100, 80, { declarations: [0, 50], pilotta: 1 }).made).toBe(false);
  });
  it("does not need more than the defenders (Q10)", () => {
    expect(score(80, 80, { declarations: [0, 100] }).made).toBe(true);
    expect(score(80, 80, { declarations: [0, 100] }, { contract: "reachAndOutscore" }).made).toBe(false);
    expect(score(80, 81, {}, { contract: "reachAndOutscore" }).made).toBe(false);
    expect(score(80, 82, {}, { contract: "reachAndOutscore" }).made).toBe(true);
  });
});

describe("what a failed or closed hand is worth (section 9)", () => {
  it("gives a failed bidder's declarations and pilotta to the defenders (Q9)", () => {
    expect(totals(200, 90, { declarations: [50, 0], pilotta: 0 })).toEqual([0, 20 + 16 + 5 + 2]);
  });
  it("can leave pilotta with its holder (Q9)", () => {
    expect(totals(200, 90, { pilotta: 0 }, { failedPilotta: "holder" })).toEqual([2, 36]);
    expect(totals(200, 90, { pilotta: 1 }, { failedPilotta: "holder" })).toEqual([0, 38]);
  });
  it("gives the winner of a closed hand everything", () => {
    expect(totals(80, 90, { multiplier: 2, declarations: [0, 50], pilotta: 1 })).toEqual([16 + 16 + 5 + 2, 0]);
    expect(totals(80, 60, { multiplier: 2, declarations: [0, 50] })).toEqual([0, 16 + 16 + 5]);
  });
  it("makes a reopened bid count four times", () => {
    expect(totals(80, 90, { multiplier: 4 })).toEqual([32 + 16, 0]);
  });
});

describe("rounding (section 9)", () => {
  it("rounds 0 to 5 down and 7 to 9 up", () => {
    const written = (points: number) => score(80, points).sheet[0].tricks;
    expect([100, 101, 102, 103, 104, 105].map(written)).toEqual([10, 10, 10, 10, 10, 10]);
    expect([107, 108, 109].map(written)).toEqual([11, 11, 11]);
  });
  it("always writes 16 in total, whoever rounds the 6 up", () => {
    for (const sixes of ["bidders", "trumpJack"] as const) {
      for (const trumpJack of [0, 1] as const) {
        for (let points = 80; points <= 162; points++) {
          const { sheet } = score(80, points, { trumpJack }, { sixes });
          expect(sheet[0].tricks + sheet[1].tricks).toBe(16);
        }
      }
    }
  });
  it("can give the 6 to the team that won the J of trumps (Q11)", () => {
    expect(totals(110, 126, { trumpJack: 1 }, { sixes: "trumpJack" })).toEqual([11 + 12, 4]);
    expect(totals(110, 126, { trumpJack: 0 }, { sixes: "trumpJack" })).toEqual([11 + 13, 3]);
  });
});

describe("capot (section 9)", () => {
  const all = { tricksWon: [8, 0] } as const;
  const none = { trickPoints: [0, 162], tricksWon: [0, 8] } as const;

  it("counts 250 towards the bid", () => {
    expect(score(250, 162, all).made).toBe(true);
    expect(score(260, 162, all).made).toBe(false);
  });
  it("needs all eight tricks, not just all the points", () => {
    expect(totals(80, 162, { tricksWon: [7, 1] })).toEqual([8 + 16, 0]);
  });
  it("leaves the defenders their declarations and pilotta", () => {
    expect(totals(80, 162, { ...all, declarations: [0, 50], pilotta: 1 })).toEqual([8 + 25, 7]);
  });
  it("fails bidders without a trick, even if their declarations reach the bid", () => {
    const hand = score(80, 0, { tricksWon: [0, 8], declarations: [100, 0] });
    expect(hand).toMatchObject({ made: false, capot: 1 });
    expect(hand.sheet.map((r) => r.total)).toEqual([0, 8 + 25 + 10]);
  });
  it("gives 25 to the defenders if a capot still misses the bid", () => {
    expect(totals(260, 162, all)).toEqual([0, 26 + 25]);
  });
  it("gives defenders who win every trick 25 (Q12)", () => {
    expect(totals(80, 0, { ...none, declarations: [20, 0] })).toEqual([0, 8 + 25 + 2]);
    expect(score(80, 0, none).winsGame).toBe(null);
  });
  it("can let defenders win the game with it (Q12)", () => {
    expect(score(80, 0, none, { defenderCapot: "winsGame" }).winsGame).toBe(1);
    expect(score(80, 162, all, { defenderCapot: "winsGame" }).winsGame).toBe(null);
  });
  it("replaces 16 in a closed game too (Q13)", () => {
    expect(totals(80, 162, { ...all, multiplier: 2 })).toEqual([16 + 25, 0]);
  });
});

describe("winning the game (section 11)", () => {
  it("needs the target", () => {
    expect(gameWinner([300, 10], 301)).toBe(null);
    expect(gameWinner([301, 10], 301)).toBe(0);
  });
  it("goes to the higher total when both pass it (Q15)", () => expect(gameWinner([305, 312], 301)).toBe(1));
  it("continues on a tie", () => expect(gameWinner([305, 305], 301)).toBe(null));
});
