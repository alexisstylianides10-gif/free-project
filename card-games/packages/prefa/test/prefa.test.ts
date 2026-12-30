import { seededRandom } from "@cards/core";
import type { Card } from "@cards/kit";
import { botGame, checkSecrecy, playRandom } from "@cards/kit/testing";
import { expect, it } from "vitest";
import { CONTRACTS, type State, prefa, settle, tricksOf, trumpOf, worthOf } from "../src/index.ts";

const cards = (text: string): Card[] => text.split(" ");
const options = { kasa: 5 } as const;

for (const seats of prefa.seats) {
  it(`plays whole games with ${seats} players`, () => {
    for (let seed = 1; seed <= 4; seed++) {
      const end = playRandom(prefa, options, seats, seed, () => {});
      expect(prefa.outcome(end)!.places).toContain(1);
      expect(prefa.toAct(end)).toBeNull();
    }
  });

  it(`sends nobody what they may not know, with ${seats} players`, () => {
    const random = seededRandom(5);
    let states = 0;
    playRandom(prefa, options, seats, 2, (s) => {
      if (states++ % 3 === 0) checkSecrecy(prefa, s, random);
    });
    expect(states).toBeGreaterThan(40);
  });
}

it("bots of every level finish a game and hints have a reason", () => {
  for (const seats of prefa.seats) for (const level of ["easy", "medium", "hard"]) botGame(prefa, options, seats, [level, "medium"], 3);
  const random = seededRandom(4);
  playRandom(prefa, options, prefa.seats[0]!, 5, (s) => {
    const seat = prefa.toAct(s);
    if (seat === null || random(12) > 0) return;
    const hint = prefa.hint(s, seat, random)!;
    expect(prefa.apply(s, seat, hint.action, random).ok).toBe(true);
    expect(hint.why.key).toBeTruthy();
  });
}, 60_000);

it("turns away moves out of turn, unknown settings and nonsense", () => {
  const state = prefa.create(options, seededRandom(1), prefa.seats[0]!);
  const move = prefa.rules.legal(state)[0]!;
  expect(prefa.apply(state, (state.turn + 1) % state.seats, move, seededRandom(1))).toEqual({ ok: false, code: "notYourTurn" });
  expect(prefa.apply(state, state.turn, { type: "nextHand" }, seededRandom(1)).ok).toBe(false);
  for (const bad of [null, 5, {}, { type: "play" }, { type: "play", card: "1X" }, { type: "steal" }]) expect(prefa.parseAction(bad).ok).toBe(false);
  expect(prefa.parseOptions({ target: 3 }).ok).toBe(false);
  expect(prefa.parseOptions({ other: 1 }).ok).toBe(false);
});

const step = (state: State, action: Parameters<typeof prefa.apply>[2]) => {
  const next = prefa.apply(state, state.turn, action, seededRandom(1));
  if (!next.ok) throw new Error(`${JSON.stringify(action)}: ${next.code}`);
  return next.value;
};

it("knows its 25 contracts and what they are worth", () => {
  expect(CONTRACTS).toBe(25);
  expect(Array.from({ length: 25 }, (_, c) => worthOf(c))).toEqual([2, 3, 4, 5, 6, 7, 7, 7, 7, 8, 8, 8, 8, 8, 9, 9, 9, 9, 9, 10, 10, 10, 10, 10, 10]);
  expect([tricksOf(7), trumpOf(7), trumpOf(4)]).toEqual([7, "D", null]);
});

it("bids step by step, lets the first speaker hold a bid, and gives the buyer the two cards", () => {
  let state = prefa.create(options, seededRandom(1), 3);
  const first = state.turn;
  state = step(state, { type: "bid", contract: 0 });
  expect(prefa.apply(state, state.turn, { type: "bid", contract: 2 }, seededRandom(1)).ok).toBe(false);
  state = step(step(state, { type: "bid", contract: 1 }), { type: "pass" });
  // The first speaker may stay at the same height.
  state = step(state, { type: "bid", contract: 1 });
  expect(state.bid).toEqual({ seat: first, contract: 1 });
  state = step(state, { type: "pass" });
  expect(state).toMatchObject({ phase: "discarding", turn: first });
  expect(state.hands[first]).toHaveLength(12);
  for (let i = 0; i < 2; i++) state = step(state, { type: "discard", card: state.hands[first]![0]! });
  expect(prefa.apply(state, first, { type: "name", contract: 0 }, seededRandom(1)).ok).toBe(false);
  state = step(state, { type: "name", contract: 3 });
  expect(prefa.viewFor(state, first).discards).toHaveLength(2);
  expect(prefa.viewFor(state, (first + 1) % 3).discards).toHaveLength(0);
  state = step(step(state, { type: "out" }), { type: "out" });
  expect(state).toMatchObject({ phase: "handOver", pot: 10 });
  expect(state.results[0]!.gains[first]).toBe(50);
});

it("deals again when everybody passes", () => {
  let state = prefa.create(options, seededRandom(1), 3);
  for (let i = 0; i < 3; i++) state = step(state, { type: "pass" });
  expect(state).toMatchObject({ thrownIn: true, phase: "bidding", pot: 15, results: [] });
});

const both = { buyer: 0, answers: [null, true, true], caller: null, pot: 90 };
it("settles as the tables in the rules say", () => {
  // Kept: 6 hearts are worth 5. The others made 1 and 3.
  expect(settle({ ...both, contract: 3, won: [6, 1, 3] })).toEqual({ gains: [30, 5, 15], pot: 85, note: "made" });
  // One trick short, and two short.
  expect(settle({ ...both, contract: 3, won: [5, 2, 3] })).toEqual({ gains: [-75, 10, 15], pot: 95, note: "in" });
  expect(settle({ ...both, contract: 3, won: [4, 3, 3] })).toEqual({ gains: [-160, 30, 30], pot: 100, note: "solo" });
  // The first defender makes one instead of two.
  expect(settle({ ...both, contract: 0, won: [8, 1, 1] })).toEqual({ gains: [36, -18, -18], pot: 90, note: "defenceIn" });
  expect(settle({ ...both, contract: 5, won: [8, 1, 1] })).toEqual({ gains: [56, -63, 7], pot: 90, note: "defenceIn" });
  expect(settle({ ...both, contract: 5, won: [7, 1, 2] }).note).toBe("made");
  // Two short pays double and gets nothing for tricks.
  expect(settle({ ...both, contract: 5, won: [9, 0, 1] }).gains).toEqual([133, -140, 7]);
  // One who called the other answers for both.
  expect(settle({ ...both, answers: [null, true, false], caller: 1, contract: 10, won: [9, 0, 1] }).gains).toEqual([72, -72, 0]);
  expect(settle({ ...both, answers: [null, true, false], caller: 1, contract: 10, won: [10, 0, 0] }).gains).toEqual([160, -160, 0]);
  // Nobody plays, and the pot has less than the contract is worth.
  expect(settle({ ...both, answers: [null, false, false], contract: 5, won: [0, 0, 0], pot: 3 })).toEqual({ gains: [30, 0, 0], pot: 0, note: "unplayed" });
});

it("uses all 32 cards", () => {
  playRandom(prefa, options, 3, 1, (s) => expect(new Set([...s.hands.flat(), ...s.talon, ...s.trick.map((p) => p.card), ...s.tricks.flat().map((p) => p.card)]).size).toBe(32));
  expect(cards("7S 8S")).toHaveLength(2);
});
