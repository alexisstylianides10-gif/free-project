import { seededRandom } from "@cards/core";
import type { Card } from "@cards/kit";
import { botGame, checkSecrecy, playRandom } from "@cards/kit/testing";
import { expect, it } from "vitest";
import { TIMES, type State, counting, round, vida } from "../src/index.ts";

const cards = (text: string): Card[] => text.split(" ");
const options = { target: 1000 } as const;

for (const seats of vida.seats) {
  it(`plays whole games with ${seats} players`, () => {
    for (let seed = 1; seed <= 4; seed++) {
      const end = playRandom(vida, options, seats, seed, () => {});
      expect(vida.outcome(end)!.places).toContain(1);
      expect(vida.toAct(end)).toBeNull();
    }
  });

  it(`sends nobody what they may not know, with ${seats} players`, () => {
    const random = seededRandom(5);
    let states = 0;
    playRandom(vida, options, seats, 2, (s) => {
      if (states++ % 3 === 0) checkSecrecy(vida, s, random);
    });
    expect(states).toBeGreaterThan(40);
  });
}

it("bots of every level finish a game and hints have a reason", () => {
  for (const seats of vida.seats) for (const level of ["easy", "medium", "hard"]) botGame(vida, options, seats, [level, "medium"], 3);
  const random = seededRandom(4);
  playRandom(vida, options, vida.seats[0]!, 5, (s) => {
    const seat = vida.toAct(s);
    if (seat === null || random(12) > 0) return;
    const hint = vida.hint(s, seat, random)!;
    expect(vida.apply(s, seat, hint.action, random).ok).toBe(true);
    expect(hint.why.key).toBeTruthy();
  });
}, 60_000);

it("turns away moves out of turn, unknown settings and nonsense", () => {
  const state = vida.create(options, seededRandom(1), vida.seats[0]!);
  const move = vida.rules.legal(state)[0]!;
  expect(vida.apply(state, (state.turn + 1) % state.seats, move, seededRandom(1))).toEqual({ ok: false, code: "notYourTurn" });
  expect(vida.apply(state, state.turn, { type: "nextHand" }, seededRandom(1)).ok).toBe(false);
  for (const bad of [null, 5, {}, { type: "play" }, { type: "play", card: "1X" }, { type: "steal" }]) expect(vida.parseAction(bad).ok).toBe(false);
  expect(vida.parseOptions({ target: 3 }).ok).toBe(false);
  expect(vida.parseOptions({ other: 1 }).ok).toBe(false);
});

const step = (state: State, action: Parameters<typeof vida.apply>[2]) => {
  const next = vida.apply(state, state.turn, action, seededRandom(1));
  if (!next.ok) throw new Error(`${JSON.stringify(action)}: ${next.code}`);
  return next.value;
};
const start = () => vida.create(options, seededRandom(1), 4);

it("bids in tens from 80, and three passes end it", () => {
  let state = start();
  const first = state.turn;
  expect(vida.apply(state, first, { type: "bid", points: 70, suit: "S" }, seededRandom(1)).ok).toBe(false);
  state = step(state, { type: "bid", points: 90, suit: "S" });
  expect(vida.apply(state, state.turn, { type: "bid", points: 90, suit: "H" }, seededRandom(1)).ok).toBe(false);
  state = step(step(step(state, { type: "pass" }), { type: "pass" }), { type: "pass" });
  expect(state).toMatchObject({ phase: "playing", bid: { seat: first, points: 90, suit: "S" }, vida: 0, turn: (state.dealer + 1) % 4 });
});

it("answers a vida with a kontra, a third and a fourth, by the right side only", () => {
  let state = step(start(), { type: "bid", points: 80, suit: "H" });
  const buyer = state.bid!.seat;
  state = step(state, { type: "vida" });
  // The bidders are asked next, starting with the partner of the buyer.
  expect(state.turn % 2).toBe(buyer % 2);
  expect(vida.rules.legal(state).map((m) => m.type)).toEqual(["pass", "vida"]);
  state = step(state, { type: "vida" });
  expect(state.turn % 2).not.toBe(buyer % 2);
  state = step(step(state, { type: "vida" }), { type: "vida" });
  expect(state).toMatchObject({ phase: "playing", vida: 4 });
  expect(TIMES[4]).toBe(8);
});

it("counts only the side with the best run or four", () => {
  const count = (a: string, b: string) => counting([cards(a), cards(b), [], []], "D").map((m) => m.length);
  expect(count("9S 8S 7S KC QC JC", "AH KH QH")).toEqual([0, 1, 0, 0]);
  expect(count("9S 8S 7S KC QC JC TC", "AH KH QH")).toEqual([2, 0, 0, 0]);
  expect(count("KS QS JS", "KD QD JD")).toEqual([0, 1, 0, 0]);
  expect(count("KS QS JS", "KH QH JH")).toEqual([0, 0, 0, 0]);
  expect(count("JS JH JD JC", "AS AH AD AC")).toEqual([1, 0, 0, 0]);
  expect(count("8S 8H 8D 8C", "9S 8S 7S")).toEqual([0, 1, 0, 0]);
});

it("rounds to tens that add up to 160", () => {
  for (let points = 0; points <= 162; points++) expect(round(points, true) + round(162 - points, false)).toBe(160);
});

it("scores a kept bid, a lost one and a vida", () => {
  const seen = new Set<string>();
  for (let seed = 1; seed <= 30; seed++) {
    const states: State[] = [];
    playRandom(vida, options, 4, seed, (s) => void states.push(s));
    states.forEach((s, i) => {
      const result = s.results.at(-1);
      if (!result || states[i - 1]!.results.length === s.results.length) return;
      const bid = result.rows[0]!.values;
      const side = s.bid!.seat % 2;
      const winner = bid[0]! > 0 ? 0 : 1;
      expect(bid[winner]).toBe(s.bid!.points * TIMES[s.vida]!);
      const kept = winner === side;
      seen.add(`${kept} ${s.vida > 0}`);
      if (s.vida > 0) expect(result.gains[1 - winner]).toBe(0);
      if (!kept) expect(result.gains[side]! <= 20).toBe(true);
      if (kept && result.note!.key === "made") expect(result.note!.n).toBeGreaterThanOrEqual(s.bid!.points);
    });
  }
  expect(seen.size).toBe(4);
}, 20_000);
