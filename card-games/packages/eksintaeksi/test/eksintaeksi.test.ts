import { seededRandom } from "@cards/core";
import type { Card } from "@cards/kit";
import { botGame, checkSecrecy, playRandom } from "@cards/kit/testing";
import { expect, it } from "vitest";
import { type State, eksintaeksi, playable, totalOf } from "../src/index.ts";

const cards = (text: string): Card[] => text.split(" ");
const options = { target: 7 } as const;

for (const seats of eksintaeksi.seats) {
  it(`plays whole games with ${seats} players`, () => {
    for (let seed = 1; seed <= 4; seed++) {
      const end = playRandom(eksintaeksi, options, seats, seed, () => {});
      expect(eksintaeksi.outcome(end)!.places).toContain(1);
      expect(eksintaeksi.toAct(end)).toBeNull();
    }
  });

  it(`sends nobody what they may not know, with ${seats} players`, () => {
    const random = seededRandom(5);
    let states = 0;
    playRandom(eksintaeksi, options, seats, 2, (s) => {
      if (states++ % 3 === 0) checkSecrecy(eksintaeksi, s, random);
    });
    expect(states).toBeGreaterThan(40);
  });
}

it("bots of every level finish a game and hints have a reason", () => {
  for (const seats of eksintaeksi.seats) for (const level of ["easy", "medium", "hard"]) botGame(eksintaeksi, options, seats, [level, "medium"], 3);
  const random = seededRandom(4);
  playRandom(eksintaeksi, options, eksintaeksi.seats[0]!, 5, (s) => {
    const seat = eksintaeksi.toAct(s);
    if (seat === null || random(12) > 0) return;
    const hint = eksintaeksi.hint(s, seat, random)!;
    expect(eksintaeksi.apply(s, seat, hint.action, random).ok).toBe(true);
    expect(hint.why.key).toBeTruthy();
  });
}, 60_000);

it("turns away moves out of turn, unknown settings and nonsense", () => {
  const state = eksintaeksi.create(options, seededRandom(1), eksintaeksi.seats[0]!);
  const move = eksintaeksi.rules.legal(state)[0]!;
  expect(eksintaeksi.apply(state, (state.turn + 1) % state.seats, move, seededRandom(1))).toEqual({ ok: false, code: "notYourTurn" });
  expect(eksintaeksi.apply(state, state.turn, { type: "nextHand" }, seededRandom(1)).ok).toBe(false);
  for (const bad of [null, 5, {}, { type: "play" }, { type: "play", card: "1X" }, { type: "steal" }]) expect(eksintaeksi.parseAction(bad).ok).toBe(false);
  expect(eksintaeksi.parseOptions({ target: 3 }).ok).toBe(false);
  expect(eksintaeksi.parseOptions({ other: 1 }).ok).toBe(false);
});

const step = (state: State, action: Parameters<typeof eksintaeksi.apply>[2]) => {
  const next = eksintaeksi.apply(state, state.turn, action, seededRandom(1));
  if (!next.ok) throw new Error(`${JSON.stringify(action)}: ${next.code}`);
  return next.value;
};
const table = (mine: string, theirs: string, change: Partial<State> = {}): State => ({ ...eksintaeksi.create(options, seededRandom(1), 2), turn: 0, dealer: 1, hands: [cards(mine), cards(theirs)], trump: "H", turned: "TH", deck: cards("9S 9D 9C"), ...change });

it("asks for nothing while there is a pack, and for everything after it", () => {
  const led = [{ seat: 1, card: "KS" }];
  expect(playable(cards("9S AS TH JD"), led, "H", false)).toHaveLength(4);
  expect(playable(cards("9S AS TH JD"), led, "H", true)).toEqual(["AS"]);
  expect(playable(cards("9S JS TH JD"), led, "H", true)).toEqual(["9S", "JS"]);
  expect(playable(cards("TH JD"), led, "H", true)).toEqual(["TH"]);
});

it("counts a pair once its owner has a trick, and stops at 66", () => {
  let state = step(table("KS QS AH", "AS 9H JD"), { type: "play", card: "KS" });
  expect(state).toMatchObject({ pairs: [[20], []], said: { seat: 0, n: 20 } });
  state = step(state, { type: "play", card: "AS" });
  expect([totalOf(state, 0), totalOf(state, 1)]).toEqual([0, 15]);
  const last = step(table("KH QH AH", "AS 9H JD", { won: [1, 1], points: [30, 5] }), { type: "play", card: "QH" });
  expect(last.results[0]).toMatchObject({ gains: [2, 0], note: { key: "out", side: 0 } });
});

it("swaps the nine of trumps, only with a trick and the lead", () => {
  const state = table("9H AS KS", "JS QS KD");
  expect(eksintaeksi.apply(state, 0, { type: "swap" }, seededRandom(1)).ok).toBe(false);
  const after = step({ ...state, won: [1, 0] }, { type: "swap" });
  expect(after.hands[0]).toContain("TH");
  expect(after).toMatchObject({ turned: "9H", turn: 0 });
});

it("gives 3 points against someone who closes at once and does not get there", () => {
  let state = step(table("9S", "AS"), { type: "close" });
  expect(eksintaeksi.rules.legal(state)).toHaveLength(1);
  state = step(step(state, { type: "play", card: "9S" }), { type: "play", card: "AS" });
  expect(state.results[0]).toMatchObject({ gains: [0, 3], note: { key: "closedFailed", side: 1 } });
});

it("the winner of a trick draws first and the loser gets the turned card", () => {
  let state = step(table("AS 9C", "9D KD", { deck: cards("QD") }), { type: "play", card: "AS" });
  state = step(state, { type: "play", card: "9D" });
  expect(state.hands[0]).toContain("QD");
  expect(state.hands[1]).toContain("TH");
  expect(state).toMatchObject({ turned: null, turn: 0 });
});
