import { seededRandom } from "@cards/core";
import type { Card } from "@cards/kit";
import { botGame, checkSecrecy, playRandom } from "@cards/kit/testing";
import { expect, it } from "vitest";
import { type State, bourloto, cardPoints, meldPoints } from "../src/index.ts";

const cards = (text: string): Card[] => text.split(" ");
const options = { target: 500 } as const;

for (const seats of bourloto.seats) {
  it(`plays whole games with ${seats} players`, () => {
    for (let seed = 1; seed <= 4; seed++) {
      const end = playRandom(bourloto, options, seats, seed, () => {});
      expect(bourloto.outcome(end)!.places).toContain(1);
      expect(bourloto.toAct(end)).toBeNull();
    }
  });

  it(`sends nobody what they may not know, with ${seats} players`, () => {
    const random = seededRandom(5);
    let states = 0;
    playRandom(bourloto, options, seats, 2, (s) => {
      if (states++ % 3 === 0) checkSecrecy(bourloto, s, random);
    });
    expect(states).toBeGreaterThan(40);
  });
}

it("bots of every level finish a game and hints have a reason", () => {
  for (const seats of bourloto.seats) for (const level of ["easy", "medium", "hard"]) botGame(bourloto, options, seats, [level, "medium"], 3);
  const random = seededRandom(4);
  playRandom(bourloto, options, bourloto.seats[0]!, 5, (s) => {
    const seat = bourloto.toAct(s);
    if (seat === null || random(12) > 0) return;
    const hint = bourloto.hint(s, seat, random)!;
    expect(bourloto.apply(s, seat, hint.action, random).ok).toBe(true);
    expect(hint.why.key).toBeTruthy();
  });
}, 60_000);

it("turns away moves out of turn, unknown settings and nonsense", () => {
  const state = bourloto.create(options, seededRandom(1), bourloto.seats[0]!);
  const move = bourloto.rules.legal(state)[0]!;
  expect(bourloto.apply(state, (state.turn + 1) % state.seats, move, seededRandom(1))).toEqual({ ok: false, code: "notYourTurn" });
  expect(bourloto.apply(state, state.turn, { type: "nextHand" }, seededRandom(1)).ok).toBe(false);
  for (const bad of [null, 5, {}, { type: "play" }, { type: "play", card: "1X" }, { type: "steal" }]) expect(bourloto.parseAction(bad).ok).toBe(false);
  expect(bourloto.parseOptions({ target: 3 }).ok).toBe(false);
  expect(bourloto.parseOptions({ other: 1 }).ok).toBe(false);
});

const step = (state: State, action: Parameters<typeof bourloto.apply>[2]) => {
  const next = bourloto.apply(state, state.turn, action, seededRandom(1));
  if (!next.ok) throw new Error(next.code);
  return next.value;
};

it("gives everyone eight cards, and the turned card to the dealer or to the seven", () => {
  let swapped = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const state = bourloto.create(options, seededRandom(seed), 4);
    const suit = state.turned[1] as "S";
    const holder = state.hands.findIndex((h) => h.includes(`7${suit}`));
    const after = step(state, { type: "take", suit });
    expect(after.hands.map((h) => h.length)).toEqual([8, 8, 8, 8]);
    expect(after.hands[holder === -1 ? after.dealer : holder]).toContain(after.turned);
    if (holder !== -1) {
      swapped++;
      expect(after.hands[after.dealer]).toContain(`7${suit}`);
    }
  }
  expect(swapped).toBeGreaterThan(5);
});

it("lets any suit be taken in the second round, and deals again after eight passes", () => {
  let state = bourloto.create(options, seededRandom(2), 4);
  expect(bourloto.rules.legal(state)).toHaveLength(2);
  for (let i = 0; i < 4; i++) state = step(state, { type: "pass" });
  expect(bourloto.rules.legal(state)).toHaveLength(5);
  const { dealer } = state;
  for (let i = 0; i < 4; i++) state = step(state, { type: "pass" });
  expect(state).toMatchObject({ dealer: (dealer + 1) % 4, thrownIn: true, phase: "choosing", scores: [0, 0] });
});

it("gives everything to the others when the takers do not have more", () => {
  let mesa = 0;
  for (let seed = 1; seed <= 5; seed++) {
    const end = playRandom(bourloto, options, 4, seed, () => {});
    for (const { gains, rows, note } of end.results) {
      const all = rows.reduce((sum, r) => sum + r.values[0]! + r.values[1]!, 0);
      expect(gains[0]! + gains[1]!).toBe(all);
      expect([162, 242]).toContain(rows[0]!.values[0]! + rows[0]!.values[1]!);
      if (note!.key === "mesa") {
        mesa++;
        expect(gains[note!.side!]).toBe(0);
      } else if (note!.key === "made") expect(gains[note!.side!]).toBeGreaterThan(gains[1 - note!.side!]!);
    }
  }
  expect(mesa).toBeGreaterThan(0);
});

it("counts runs, fours and points", () => {
  expect(meldPoints({ kind: "four", cards: cards("7S 7H 7D 7C") })).toBe(100);
  expect([3, 4, 5, 6].map((n) => meldPoints({ kind: "run", cards: cards("AS KS QS JS TS 9S").slice(0, n) }))).toEqual([20, 50, 100, 100]);
  expect(cardPoints({ trump: "S", tricks: [cards("AH 7S TH KH").map((card, seat) => ({ seat, card }))] })).toEqual([0, 25]);
});
