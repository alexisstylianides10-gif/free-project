import { seededRandom } from "@cards/core";
import type { Card } from "@cards/kit";
import { botGame, checkSecrecy, playRandom } from "@cards/kit/testing";
import { expect, it } from "vitest";
import { type State, koupes, playable, pointsIn, stepOf } from "../src/index.ts";

const cards = (text: string): Card[] => text.split(" ");
const trick = (text: string) => cards(text).map((card, seat) => ({ seat, card }));

it("plays whole games, keeps all cards in play and shares out 26 points a hand", () => {
  for (let seed = 1; seed <= 6; seed++) {
    const end = playRandom(koupes, { target: 100 }, 4, seed, (s) => {
      const all = [...s.hands.flat(), ...(s.phase === "passing" ? s.given.flat() : []), ...s.trick.map((p) => p.card), ...s.tricks.flat().map((p) => p.card)];
      expect(new Set(all).size).toBe(52);
    });
    expect(Math.max(...end.scores)).toBeGreaterThanOrEqual(100);
    for (const { gains, note } of end.results) expect(gains.reduce((a, b) => a + b)).toBe(note ? 78 : 26);
  }
});

it("sends nobody what they may not know", () => {
  const random = seededRandom(5);
  playRandom(koupes, { target: 50 }, 4, 3, (s) => checkSecrecy(koupes, s, random));
});

it("follows suit, keeps points out of the first trick and hearts from being led too early", () => {
  expect(playable(cards("2C 5H"), [], true, false)).toEqual(["2C"]);
  expect(playable(cards("3H 5S QS"), [], false, false)).toEqual(["5S", "QS"]);
  expect(playable(cards("3H 5S"), [], false, true)).toEqual(["3H", "5S"]);
  expect(playable(cards("3H 4H"), [], false, false)).toEqual(["3H", "4H"]);
  expect(playable(cards("3H 5D QS"), trick("9D"), false, false)).toEqual(["5D"]);
  expect(playable(cards("3H 5D QS"), trick("2C"), true, false)).toEqual(["5D"]);
  expect(playable(cards("3H QS"), trick("2C"), true, false)).toEqual(["3H", "QS"]);
  expect(pointsIn(cards("QS 2H AH KS TD"))).toBe(15);
});

it("passes three cards right, left, across and then not at all", () => {
  expect([1, 2, 3, 4, 5].map(stepOf)).toEqual([1, 3, 2, 0, 1]);
  const random = seededRandom(9);
  let state = koupes.create({ target: 100 }, random, 4);
  const first = state.turn;
  const chosen = state.hands[first]!.slice(0, 3);
  while (state.phase === "passing") {
    const next = koupes.apply(state, state.turn, { type: "pass", card: state.hands[state.turn]![0]! }, random);
    if (!next.ok) throw new Error(next.code);
    state = next.value;
  }
  expect(state.hands[(first + 1) % 4]).toEqual(expect.arrayContaining(chosen));
  expect(koupes.viewFor(state, (first + 1) % 4).received).toEqual(chosen);
  expect(state.hands[state.turn]).toContain("2C");
});

it("gives everyone else 26 when one player takes it all", () => {
  const one: State = { ...koupes.create({ target: 100 }, seededRandom(1), 4), phase: "playing", turn: 0, hands: [["AH"], ["2H"], ["3H"], ["4H"]], tricks: Array(12).fill([]), broken: true, taken: [22, 0, 0, 0] };
  let state = one;
  for (const card of cards("AH 2H 3H 4H")) {
    const next = koupes.apply(state, state.turn, { type: "play", card }, seededRandom(1));
    if (!next.ok) throw new Error(next.code);
    state = next.value;
  }
  expect(state.results[0]).toMatchObject({ gains: [0, 26, 26, 26], note: { key: "moon", side: 0 } });
});

it("bots of every level finish a game, and the hard one does better than even", () => {
  botGame(koupes, { target: 50 }, 4, ["easy", "medium"], 1);
  let places = 0;
  for (let seed = 1; seed <= 12; seed++) places += botGame(koupes, { target: 50 }, 4, ["hard", "easy"], seed).place;
  // Four equal players would come 2.5th on average.
  expect(places / 12).toBeLessThan(2.4);
}, 60_000);
