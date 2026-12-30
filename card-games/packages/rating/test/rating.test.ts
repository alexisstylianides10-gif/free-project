import { describe, expect, it } from "vitest";
import { DAY, START, isProvisional, newcomer, pausedUntil, rateGame, rested, settle, update, walkover } from "../src/index.ts";

const p = (rating: number, rd = 60) => ({ rating, rd, vol: 0.06 });
const nobody = [false, false, false, false];
const change = (players: ReturnType<typeof p>[], teams: number[], places: number[], left = nobody.slice(0, players.length)) =>
  rateGame(players, teams, places, left).map((r, i) => Math.round(r.rating - players[i]!.rating));

describe("Glicko-2", () => {
  it("gives the results of the example in Glickman's paper", () => {
    const duels = [[1400, 30, 1], [1550, 100, 0], [1700, 300, 0]].map(([r, rd, score]) => ({ ahead: (1500 - r!) / 173.7178, phi: rd! / 173.7178, score: score!, share: 1, weight: 1 }));
    const after = update(p(1500, 200), duels);
    expect(after.rating).toBeCloseTo(1464.05, 1);
    expect(after.rd).toBeCloseTo(151.52, 1);
    expect(after.vol).toBeCloseTo(0.06, 4);
  });

  it.each([
    ["two new players", p(1500, 350), p(1500, 350), [162, -162]],
    ["equals", p(1600), p(1600), [10, -10]],
    ["the favourite wins", p(1600), p(1400), [5, -5]],
    ["the outsider wins", p(1400), p(1600), [16, -16]],
    ["a new player beats a known one", p(1500, 350), p(1600), [232, -8]],
  ])("moves as promised in RATINGS.md: %s", (_, winner, loser, expected) => {
    expect(change([winner, loser], [0, 1], [1, 2])).toEqual(expected);
  });

  it("rates partners by their average, and both the same when they are equally certain", () => {
    expect(change([p(1700), p(1600), p(1500), p(1600)], [0, 1, 0, 1], [1, 2, 1, 2])).toEqual([7, -7, 7, -7]);
  });

  it("rates four players by their order", () => {
    const four = [p(1700), p(1600), p(1500), p(1400)];
    expect(change(four, [0, 1, 2, 3], [1, 2, 3, 4])).toEqual([8, 2, -2, -8]);
    expect(change(four, [0, 1, 2, 3], [4, 3, 2, 1])).toEqual([-23, -8, 8, 23]);
    expect(change(four.map(() => p(1500)), [0, 1, 2, 3], [1, 1, 1, 1])).toEqual([0, 0, 0, 0]);
  });

  it("never goes below 100 or above the first uncertainty", () => {
    const [low] = rateGame([p(101, 350), p(100, 350)], [0, 1], [2, 1], [false, false]);
    expect(low!.rating).toBe(100);
    expect(low!.rd).toBeLessThan(350);
  });
});

describe("leaving", () => {
  it("puts whoever left last, and keeps the order of the rest", () => {
    expect(settle([1, 2, 3, 4], [0, 1, 2, 3], [true, false, false, false])).toEqual([4, 1, 2, 3]);
    expect(settle([2, 1, 3], [0, 1, 2], [false, true, true])).toEqual([1, 2, 2]);
    expect(settle([1, 2, 1, 2], [0, 1, 0, 1], [true, false, false, false])).toEqual([2, 2, 1, 2]);
  });

  it("ends the game once only one side is left", () => {
    expect(walkover([0, 1], [true, false])).toEqual([2, 1]);
    expect(walkover([0, 1, 2], [true, false, false])).toBeNull();
    expect(walkover([0, 1, 2], [true, false, true])).toEqual([2, 1, 2]);
    expect(walkover([0, 1, 0, 1], [true, false, false, false])).toBeNull();
    expect(walkover([0, 1, 0, 1], [true, false, true, false])).toEqual([2, 1, 2, 1]);
    expect(walkover([0, 1, 0, 1], [true, true, false, true])).toEqual([2, 2, 1, 2]);
  });

  it("costs the one who left, even if their side wins, and never their partner", () => {
    const four = [p(1500), p(1500), p(1500), p(1500)];
    const left = [true, false, false, false];
    const lost = change(four, [0, 1, 0, 1], [2, 1, 2, 1], left);
    expect(lost[0]).toBeLessThan(0);
    expect(lost[2]).toBe(0);
    expect(lost[1]).toBeGreaterThan(0);
    const won = change(four, [0, 1, 0, 1], [1, 2, 1, 2], left);
    expect(won[0]).toBeLessThan(0);
    expect(won[2]).toBeGreaterThan(0);
    expect(won[1]).toBeLessThan(0);
    // Settled places give the same.
    for (const places of [[1, 2, 1, 2], [2, 1, 2, 1]]) expect(change(four, [0, 1, 0, 1], settle(places, [0, 1, 0, 1], left), left)).toEqual(change(four, [0, 1, 0, 1], places, left));
  });

  it("gives longer and longer pauses", () => {
    const now = 10 * DAY;
    const minutes = (n: number) => (pausedUntil(Array.from({ length: n }, (_, i) => now - i * 1000), now) - now) / 60_000;
    expect([0, 1, 2, 3, 4, 9].map((n) => Math.max(0, minutes(n)))).toEqual([0, 0, 10, 60, 1440, 1440]);
    expect(pausedUntil([now - 2 * DAY, now - 3 * DAY], now)).toBe(0);
  });
});

describe("certainty", () => {
  it("fades with time and never passes the start", () => {
    const player = { ...p(1600), rivals: 9, at: 0 };
    expect(Math.round(rested(player, 365 * DAY).rd)).toBe(107);
    expect(rested(player, 100_000 * DAY).rd).toBe(START.rd);
    expect(rested(player, -DAY).rd).toBeCloseTo(60);
  });

  it("is provisional until sure, against five opponents", () => {
    expect(isProvisional(newcomer(0), 0)).toBe(true);
    expect(isProvisional({ ...p(1600), rivals: 4, at: 0 }, 0)).toBe(true);
    expect(isProvisional({ ...p(1600), rivals: 5, at: 0 }, 0)).toBe(false);
    expect(isProvisional({ ...p(1600), rivals: 5, at: 0 }, 500 * DAY)).toBe(true);
  });
});
