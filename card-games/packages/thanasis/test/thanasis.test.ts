import { seededRandom } from "@cards/core";
import type { Card } from "@cards/kit";
import { botGame, checkSecrecy, playRandom } from "@cards/kit/testing";
import { expect, it } from "vitest";
import { type State, thanasis } from "../src/index.ts";

const cards = (text: string): Card[] => text.split(" ");
const options = { target: 100 } as const;

for (const seats of thanasis.seats) {
  it(`plays whole games with ${seats} players`, () => {
    for (let seed = 1; seed <= 4; seed++) {
      const end = playRandom(thanasis, options, seats, seed, () => {});
      expect(thanasis.outcome(end)!.places).toContain(1);
      expect(thanasis.toAct(end)).toBeNull();
    }
  });

  it(`sends nobody what they may not know, with ${seats} players`, () => {
    const random = seededRandom(5);
    let states = 0;
    playRandom(thanasis, options, seats, 2, (s) => {
      if (states++ % 3 === 0) checkSecrecy(thanasis, s, random);
    });
    expect(states).toBeGreaterThan(40);
  });
}

it("bots of every level finish a game and hints have a reason", () => {
  for (const seats of thanasis.seats) for (const level of ["easy", "medium", "hard"]) botGame(thanasis, options, seats, [level, "medium"], 3);
  const random = seededRandom(4);
  playRandom(thanasis, options, thanasis.seats[0]!, 5, (s) => {
    const seat = thanasis.toAct(s);
    if (seat === null || random(12) > 0) return;
    const hint = thanasis.hint(s, seat, random)!;
    expect(thanasis.apply(s, seat, hint.action, random).ok).toBe(true);
    expect(hint.why.key).toBeTruthy();
  });
}, 60_000);

it("turns away moves out of turn, unknown settings and nonsense", () => {
  const state = thanasis.create(options, seededRandom(1), thanasis.seats[0]!);
  const move = thanasis.rules.legal(state)[0]!;
  expect(thanasis.apply(state, (state.turn + 1) % state.seats, move, seededRandom(1))).toEqual({ ok: false, code: "notYourTurn" });
  expect(thanasis.apply(state, state.turn, { type: "nextHand" }, seededRandom(1)).ok).toBe(false);
  for (const bad of [null, 5, {}, { type: "play" }, { type: "play", card: "1X" }, { type: "steal" }]) expect(thanasis.parseAction(bad).ok).toBe(false);
  expect(thanasis.parseOptions({ target: 3 }).ok).toBe(false);
  expect(thanasis.parseOptions({ other: 1 }).ok).toBe(false);
});

it("closes with ten cards in groups, and the others pay for the rest", () => {
  const state: State = { ...thanasis.create(options, seededRandom(1), 2), turn: 0, turned: "9C", drew: "KD", hands: [cards("2H 3H 4H 5H 7S 7D 7C KS KH 9H KD"), cards("AS AD AC 4S 5S QD JC TC 2D 3C")] };
  // The nine is wild and can take the place of whatever goes.
  expect(thanasis.rules.legal(state).filter((m) => m.type === "close")).toHaveLength(11);
  const end = thanasis.apply(state, 0, { type: "close", card: "KD" }, seededRandom(1));
  if (!end.ok) throw new Error(end.code);
  // Left over: 4, 5, queen, jack, 10, 2 and 3.
  expect(end.value.results[0]).toMatchObject({ gains: [0, 44], note: { key: "closed", side: 0 } });
  expect(thanasis.viewFor(end.value, 0).shown![1]!.cost).toBe(44);
});

it("does not let a hand close too early", () => {
  const state: State = { ...thanasis.create(options, seededRandom(1), 2), turn: 0, turned: "9C", drew: "KD", hands: [cards("2H 3H 4H 5H 7S 7D 8C KS QH JD KD"), cards("AS")] };
  expect(thanasis.rules.legal(state).some((m) => m.type === "close")).toBe(false);
});

it("the hard bot does better than the medium one", () => {
  let wins = 0;
  for (let seed = 1; seed <= 120; seed++) wins += botGame(thanasis, options, 2, ["hard", "medium"], seed).place === 1 ? 1 : 0;
  expect(wins).toBeGreaterThan(62);
}, 60_000);
