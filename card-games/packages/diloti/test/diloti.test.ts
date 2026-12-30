import { seededRandom } from "@cards/core";
import type { Card } from "@cards/kit";
import { botGame, checkSecrecy, playRandom } from "@cards/kit/testing";
import { expect, it } from "vitest";
import { type Action, type State, count, diloti, moves } from "../src/index.ts";

const cards = (text: string): Card[] => text.split(" ");
const options = { target: 61 } as const;

for (const seats of diloti.seats) {
  it(`plays whole games with ${seats} players`, () => {
    for (let seed = 1; seed <= 4; seed++) {
      const end = playRandom(diloti, options, seats, seed, () => {});
      expect(diloti.outcome(end)!.places).toContain(1);
      expect(diloti.toAct(end)).toBeNull();
    }
  });

  it(`sends nobody what they may not know, with ${seats} players`, () => {
    const random = seededRandom(5);
    let states = 0;
    playRandom(diloti, options, seats, 2, (s) => {
      if (states++ % 3 === 0) checkSecrecy(diloti, s, random);
    });
    expect(states).toBeGreaterThan(40);
  });
}

it("bots of every level finish a game and hints have a reason", () => {
  for (const seats of diloti.seats) for (const level of ["easy", "medium", "hard"]) botGame(diloti, options, seats, [level, "medium"], 3);
  const random = seededRandom(4);
  playRandom(diloti, options, diloti.seats[0]!, 5, (s) => {
    const seat = diloti.toAct(s);
    if (seat === null || random(12) > 0) return;
    const hint = diloti.hint(s, seat, random)!;
    expect(diloti.apply(s, seat, hint.action, random).ok).toBe(true);
    expect(hint.why.key).toBeTruthy();
  });
}, 60_000);

it("turns away moves out of turn, unknown settings and nonsense", () => {
  const state = diloti.create(options, seededRandom(1), diloti.seats[0]!);
  const move = diloti.rules.legal(state)[0]!;
  expect(diloti.apply(state, (state.turn + 1) % state.seats, move, seededRandom(1))).toEqual({ ok: false, code: "notYourTurn" });
  expect(diloti.apply(state, state.turn, { type: "nextHand" }, seededRandom(1)).ok).toBe(false);
  for (const bad of [null, 5, {}, { type: "play" }, { type: "play", card: "1X" }, { type: "steal" }]) expect(diloti.parseAction(bad).ok).toBe(false);
  expect(diloti.parseOptions({ target: 3 }).ok).toBe(false);
  expect(diloti.parseOptions({ other: 1 }).ok).toBe(false);
});

const table = (hands: string[], loose: string, change: Partial<State> = {}): State => ({
  ...diloti.create(options, seededRandom(1), hands.length), turn: 0, dealer: hands.length - 1, hands: hands.map(cards), loose: loose ? cards(loose) : [], deck: [], played: 9, ...change,
});
const step = (state: State, action: Action) => {
  const next = diloti.apply(state, state.turn, action, seededRandom(1));
  if (!next.ok) throw new Error(`${JSON.stringify(action)}: ${next.code}`);
  return next.value;
};
const takes = (state: State) => moves(state).flatMap((m) => (m.type === "take" ? [m.items.join(" ")] : [])).sort();
const declares = (state: State) => moves(state).flatMap((m) => (m.type === "declare" ? [`${m.value}: ${m.items.join(" ")}`] : [])).sort();

it("takes several sums at once, but only one picture", () => {
  expect(takes(table(["9S", "2S"], "AH 4H 5H 8H"))).toEqual(["4H 5H", "4H 5H 8H AH", "8H AH"]);
  expect(takes(table(["KS", "2S"], "KH KD"))).toEqual(["KD", "KH"]);
  expect(moves(table(["KS", "2S"], "KH 3D")).map((m) => m.type)).toEqual(["take"]);
});

it("declares only a number that is still in the hand", () => {
  expect(declares(table(["3S 8S", "2S"], "5H"))).toEqual(["8: 5H"]);
  expect(declares(table(["3S 9S", "2S"], "5H"))).toEqual([]);
  // A group: two fives, or 6 with 6 and 4 + 2.
  expect(declares(table(["5S 5D", "2S"], "5H"))).toEqual(["5: 5H", "5: 5H"]);
  expect(declares(table(["6S 6D", "2S"], "6H 4H 2H"))).toContain("6: 2H 4H 6H");
});

it("lets opponents raise a plain declaration, but not a group", () => {
  let state = step(table(["3S 4S KS", "2D 6D KD"], "AH"), { type: "declare", card: "3S", items: ["AH"], value: 4 });
  expect(state.declared[0]).toMatchObject({ value: 4, group: false, seat: 0 });
  expect(declares(state)).toEqual(["6: d9"]);
  state = step(state, { type: "declare", card: "2D", items: ["d9"], value: 6 });
  expect(state.declared[0]).toMatchObject({ value: 6, seat: 1 });
  const group = step(table(["5S 5D KS", "AD 6D KD"], "5H"), { type: "declare", card: "5S", items: ["5H"], value: 5 });
  expect(group.declared[0]!.group).toBe(true);
  expect(declares(group)).toEqual([]);
});

it("keeps a declarer to their word", () => {
  const state = table(["8S 2S KS", "2D"], "2H", { declared: [{ id: "d1", cards: cards("5H 3H"), value: 8, group: false, seat: 0 }] });
  const allowed = moves(state).map((m) => `${m.type} ${m.card}`);
  expect(allowed).not.toContain("lay KS");
  expect(allowed).toContain("take 2S");
  expect(allowed).toContain("take 8S");
  // The only 8 may not go elsewhere.
  expect(takes({ ...state, loose: cards("8H") })).toEqual(["8H d1", "d1"]);
});

it("counts a xeri, but not with the first card of a round", () => {
  expect(step(table(["7S 2S", "2D 3D"], "3H 4H"), { type: "take", card: "7S", items: ["3H", "4H"] }).xeris).toEqual([1, 0]);
  expect(step(table(["7S 2S", "2D 3D"], "3H 4H", { played: 0 }), { type: "take", card: "7S", items: ["3H", "4H"] }).xeris).toEqual([0, 0]);
});

it("counts eleven points next to the xeris", () => {
  expect(count([cards("AS AH TD 2C"), cards("AD AC")], [1, 0]).map((r) => r.values)).toEqual([[10, 0], [4, 0], [2, 2], [2, 0], [1, 0]]);
});

it("all 52 cards are taken, and a declarer always holds the number", () => {
  for (const seats of [2, 4])
    playRandom(diloti, options, seats, 7, (s) => {
      expect(new Set([...s.hands.flat(), ...s.deck, ...s.loose, ...s.declared.flatMap((d) => d.cards), ...s.taken.flat()]).size).toBe(52);
      for (const d of s.declared) expect(s.hands[d.seat]!.some((c) => c[0] === (d.value === 1 ? "A" : d.value === 10 ? "T" : String(d.value)))).toBe(true);
    });
});
