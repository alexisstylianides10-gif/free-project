import { seededRandom } from "@cards/core";
import type { Card } from "@cards/kit";
import { botGame, checkSecrecy, playRandom } from "@cards/kit/testing";
import { expect, it } from "vitest";
import { type Action, type State, koumkan } from "../src/index.ts";

const cards = (text: string): Card[] => text.split(" ");
const options = { target: 100 } as const;

for (const seats of koumkan.seats) {
  it(`plays whole games with ${seats} players`, () => {
    for (let seed = 1; seed <= 4; seed++) {
      const end = playRandom(koumkan, options, seats, seed, () => {});
      expect(koumkan.outcome(end)!.places).toContain(1);
      expect(koumkan.toAct(end)).toBeNull();
    }
  });

  it(`sends nobody what they may not know, with ${seats} players`, () => {
    const random = seededRandom(5);
    let states = 0;
    playRandom(koumkan, options, seats, 2, (s) => {
      if (states++ % 3 === 0) checkSecrecy(koumkan, s, random);
    });
    expect(states).toBeGreaterThan(40);
  });
}

it("bots of every level finish a game and hints have a reason", () => {
  for (const seats of koumkan.seats) for (const level of ["easy", "medium", "hard"]) botGame(koumkan, options, seats, [level, "medium"], 3);
  const random = seededRandom(4);
  playRandom(koumkan, options, koumkan.seats[0]!, 5, (s) => {
    const seat = koumkan.toAct(s);
    if (seat === null || random(12) > 0) return;
    const hint = koumkan.hint(s, seat, random)!;
    expect(koumkan.apply(s, seat, hint.action, random).ok).toBe(true);
    expect(hint.why.key).toBeTruthy();
  });
}, 60_000);

it("turns away moves out of turn, unknown settings and nonsense", () => {
  const state = koumkan.create(options, seededRandom(1), koumkan.seats[0]!);
  const move = koumkan.rules.legal(state)[0]!;
  expect(koumkan.apply(state, (state.turn + 1) % state.seats, move, seededRandom(1))).toEqual({ ok: false, code: "notYourTurn" });
  expect(koumkan.apply(state, state.turn, { type: "nextHand" }, seededRandom(1)).ok).toBe(false);
  for (const bad of [null, 5, {}, { type: "play" }, { type: "play", card: "1X" }, { type: "steal" }]) expect(koumkan.parseAction(bad).ok).toBe(false);
  expect(koumkan.parseOptions({ target: 3 }).ok).toBe(false);
  expect(koumkan.parseOptions({ other: 1 }).ok).toBe(false);
});

const table = (hands: string[], pile: string, change: Partial<State> = {}): State => ({ ...koumkan.create(options, seededRandom(1), hands.length), turn: 0, phase: "playing", hands: hands.map(cards), pile: cards(pile), ...change });
const step = (state: State, action: Action) => {
  const next = koumkan.apply(state, state.turn, action, seededRandom(1));
  if (!next.ok) throw new Error(`${JSON.stringify(action)}: ${next.code}`);
  return next.value;
};
const can = (state: State, action: Action) => koumkan.apply(state, state.turn, action, seededRandom(1)).ok;

it("draws first, lays groups, adds to groups once it has its own, and throws a card", () => {
  let state = table(["5H 5S 5D 8H KC 2S", "3C 4C"], "9D", { phase: "drawing", groups: [{ kind: "run", cards: cards("5H 6H 7H"), wild: null, seat: 1 }] });
  expect(can(state, { type: "lay", cards: cards("5D 5H 5S") })).toBe(false);
  state = step(state, { type: "pick" });
  expect(state.hands[0]).toContain("9D");
  expect(can(state, { type: "discard", card: "9D" })).toBe(false);
  expect(can(state, { type: "add", card: "8H", to: 0 })).toBe(false);
  expect(can(state, { type: "lay", cards: cards("5H 5S 8H") })).toBe(false);
  state = step(step(state, { type: "lay", cards: cards("5D 5H 5S") }), { type: "add", card: "8H", to: 0 });
  expect(state.groups[0]!.cards).toEqual(cards("5H 6H 7H 8H"));
  state = step(state, { type: "discard", card: "KC" });
  expect(state).toMatchObject({ turn: 1, phase: "drawing" });
});

it("ends when a hand is empty, and the others pay for all their cards", () => {
  const state = step(table(["5H 5S 5D", "AC KC XX 4D"], "9D"), { type: "lay", cards: cards("5D 5H 5S") });
  expect(state.results[0]).toMatchObject({ gains: [0, 35], note: { key: "closed", side: 0 } });
});

it("turns the pile over once, and then the hand is over", () => {
  let state = step(table(["5H KS", "3C 4C"], "9D 8D 7D", { deck: [] }), { type: "discard", card: "KS" });
  expect(state).toMatchObject({ turnedOver: true, pile: ["KS"] });
  expect(state.deck).toHaveLength(3);
  state = step(table(["5H KS", "3C 4C"], "9D", { deck: [], turnedOver: true }), { type: "discard", card: "KS" });
  expect(state.results[0]).toMatchObject({ gains: [5, 7], note: { key: "empty" } });
});

it("uses all 106 cards", () => {
  playRandom(koumkan, options, 3, 1, (s) => expect(s.hands.flat().length + s.deck.length + s.pile.length + s.groups.flatMap((g) => g.cards).length).toBe(106));
});

it("the hard bot does better than the medium one", () => {
  let wins = 0;
  for (let seed = 1; seed <= 120; seed++) wins += botGame(koumkan, options, 2, ["hard", "medium"], seed).place === 1 ? 1 : 0;
  expect(wins).toBeGreaterThan(62);
}, 60_000);
