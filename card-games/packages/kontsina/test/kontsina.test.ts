import { seededRandom } from "@cards/core";
import type { Card } from "@cards/kit";
import { botGame, checkSecrecy, playRandom } from "@cards/kit/testing";
import { expect, it } from "vitest";
import { captures, count, kontsina } from "../src/index.ts";

const cards = (text: string): Card[] => text.split(" ");
const options = { target: 11 } as const;

for (const seats of kontsina.seats) {
  it(`plays whole games with ${seats} players`, () => {
    for (let seed = 1; seed <= 4; seed++) {
      const end = playRandom(kontsina, options, seats, seed, () => {});
      expect(kontsina.outcome(end)!.places).toContain(1);
      expect(kontsina.toAct(end)).toBeNull();
    }
  });

  it(`sends nobody what they may not know, with ${seats} players`, () => {
    const random = seededRandom(5);
    let states = 0;
    playRandom(kontsina, options, seats, 2, (s) => {
      if (states++ % 3 === 0) checkSecrecy(kontsina, s, random);
    });
    expect(states).toBeGreaterThan(40);
  });
}

it("bots of every level finish a game and hints have a reason", () => {
  for (const seats of kontsina.seats) for (const level of ["easy", "medium", "hard"]) botGame(kontsina, options, seats, [level, "medium"], 3);
  const random = seededRandom(4);
  playRandom(kontsina, options, kontsina.seats[0]!, 5, (s) => {
    const seat = kontsina.toAct(s);
    if (seat === null || random(12) > 0) return;
    const hint = kontsina.hint(s, seat, random)!;
    expect(kontsina.apply(s, seat, hint.action, random).ok).toBe(true);
    expect(hint.why.key).toBeTruthy();
  });
}, 60_000);

it("turns away moves out of turn, unknown settings and nonsense", () => {
  const state = kontsina.create(options, seededRandom(1), kontsina.seats[0]!);
  const move = kontsina.rules.legal(state)[0]!;
  expect(kontsina.apply(state, (state.turn + 1) % state.seats, move, seededRandom(1))).toEqual({ ok: false, code: "notYourTurn" });
  expect(kontsina.apply(state, state.turn, { type: "nextHand" }, seededRandom(1)).ok).toBe(false);
  for (const bad of [null, 5, {}, { type: "play" }, { type: "play", card: "1X" }, { type: "steal" }]) expect(kontsina.parseAction(bad).ok).toBe(false);
  expect(kontsina.parseOptions({ target: 3 }).ok).toBe(false);
  expect(kontsina.parseOptions({ other: 1 }).ok).toBe(false);
});

it("takes one equal card, or numbers that add up to it", () => {
  const takes = (card: Card, table: string) => captures(card, cards(table)).map((g) => g.join(" ")).sort();
  expect(takes("8S", "3H 5D")).toEqual(["3H 5D"]);
  expect(takes("6S", "2H 4D 6C")).toEqual(["2H 4D", "6C"]);
  expect(takes("TS", "AH 2D 3C 6H 7D")).toEqual(["2D 7D AH", "3C 6H AH", "3C 7D"]);
  expect(takes("QS", "QH QD KD")).toEqual(["QD", "QH"]);
  expect(takes("KS", "TH 3D")).toEqual([]);
});

it("counts most cards, most clubs, the good 2 and the good 10", () => {
  expect(count([cards("2C 3C 4H"), cards("TD KC")]).map((r) => r.values)).toEqual([[2, 0], [1, 0], [1, 0], [0, 1]]);
  expect(count([cards("2C"), cards("TD")])[0]!.values).toEqual([0, 0]);
});

it("all 52 cards are taken by the end of a round", () => {
  playRandom(kontsina, options, 2, 7, (s) => expect(new Set([...s.hands.flat(), ...s.deck, ...s.table, ...s.taken.flat()]).size).toBe(52));
});
