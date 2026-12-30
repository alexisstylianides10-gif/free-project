import { seededRandom } from "@cards/core";
import { describe, expect, it } from "vitest";
import { type Action, DECK, type State, mustRedeal, teamOf, xeri } from "../src/index.ts";
import { cards, play, playRandomGames, table } from "./helpers.ts";

const codeOf = (state: State, seat: number, action: Action) => {
  const r = xeri.apply(state, seat, action, seededRandom(1));
  return r.ok ? null : r.code;
};

describe.each([2, 4])("whole games for %i", (seats) => {
  it("keep every card, deal six each until the pack is empty, and count to 101", () => {
    let before: State | null = null;
    let over = 0;
    const turns = new Set<number>();
    playRandomGames(150, seats, (s) => {
      const all = [...s.hands.flat(), ...s.deck, ...s.pile, ...s.taken.flat()];
      if (all.length !== 52 || new Set(all).size !== 52) throw new Error("cards were lost");
      if (s.plays.length === 0) {
        expect(mustRedeal(s.opening)).toBe(false);
        expect(s.hands.map((h) => h.length)).toEqual(Array(seats).fill(6));
        expect(s.turn).toBe((s.dealer + 1) % seats);
        if (before) expect(s.dealer).toBe((before.dealer + 1) % seats);
      }
      if (s.phase === "playing") {
        expect(s.hands[s.turn]!.length).toBeGreaterThan(0);
        expect(turns.has(xeri.turnId(s))).toBe(false);
        turns.add(xeri.turnId(s));
      } else {
        expect(s.plays).toHaveLength(48);
        expect(s.deck).toHaveLength(0);
        const { sheet, left } = s.results.at(-1)!;
        expect(sheet[0].cards + sheet[1].cards).toBe(left ? 52 : 52 - s.pile.length);
        if (sheet[0].cards !== 26) expect(sheet[0].total + sheet[1].total - sheet[0].xeris - sheet[1].xeris).toBe(25);
        expect(s.scores).toEqual([0, 1].map((t) => s.results.reduce((n, r) => n + r.sheet[t]!.total, 0)));
      }
      if (s.phase === "handOver") expect(Math.max(...s.scores) < 101 || s.scores[0] === s.scores[1]).toBe(true);
      if (s.phase === "gameOver") {
        over++;
        expect(Math.max(...s.scores)).toBeGreaterThanOrEqual(101);
        const { places, scores } = xeri.outcome(s)!;
        expect(places).toEqual(places.map((_, i) => (scores[i] === Math.max(...scores) ? 1 : 2)));
        turns.clear();
        before = null;
      } else {
        expect(xeri.outcome(s)).toBeNull();
        before = s;
      }
    });
    expect(over).toBe(150);
  });
});

describe("playing a card", () => {
  const start = () => table({ hands: [cards("7S JS 2D"), cards("7H 9C JD")], pile: cards("KD 7D") });
  it("takes the whole pile by matching, and it is no xeri", () => {
    const s = play(start(), "7S");
    expect(s.pile).toEqual([]);
    expect(s.taken[0]).toEqual(expect.arrayContaining(cards("KD 7D 7S")));
    expect(s.last).toEqual({ seat: 0, card: "7S", on: "7D", took: 3, xeri: 0 });
  });
  it("leaves a card that does not match, and the next player goes", () => {
    const s = play(start(), "2D");
    expect(s.pile).toEqual(cards("KD 7D 2D"));
    expect([s.turn, s.last!.took]).toEqual([1, 0]);
  });
  it("leaves a jack on an empty table, where another jack makes 20", () => {
    const s = play(play(start(), "7S 9C JS"), "JD");
    // The 9 lay alone, so the jack took it without a xeri. Then the other jack fell on an empty table.
    expect(s.xeris).toEqual([[], []]);
    expect(s.pile).toEqual(["JD"]);
    const t = play(table({ hands: [cards("JS 3S"), cards("JD 4S")], pile: [] }), "JS JD");
    expect(t.xeris).toEqual([[], [20]]);
  });
  it("makes a xeri of 10 with one lone card", () => {
    const s = play(table({ hands: [cards("8S 3S"), cards("8D 4S")], pile: [] }), "8S 8D");
    expect(s.xeris).toEqual([[], [10]]);
    expect(s.last).toMatchObject({ took: 2, xeri: 10 });
  });
  it("is refused out of turn, without the card, or in the wrong phase", () => {
    expect(codeOf(start(), 1, { type: "play", card: "7H" })).toBe("notYourTurn");
    expect(codeOf(start(), 0, { type: "play", card: "7H" })).toBe("cardNotInHand");
    expect(codeOf(start(), 0, { type: "nextHand" })).toBe("wrongPhase");
  });
  it("never changes the state it was given", () => {
    const s = start();
    const copy = structuredClone(s);
    play(s, "7S");
    expect(s).toEqual(copy);
  });
});

describe("the end of a round", () => {
  it("gives the cards that are left to whoever took last, and that is no xeri", () => {
    const s = play(table({ hands: [cards("8S"), cards("9D")], pile: [], lastTaker: 1 }), "8S 9D");
    expect(s.phase).toBe("handOver");
    expect(s.results[0]!.left).toEqual({ count: 2, team: 1 });
    expect(s.results[0]!.sheet[1]).toMatchObject({ cards: 2, xeris: 0 });
  });
  it("counts a xeri with the very last card", () => {
    const s = play(table({ hands: [cards("8S"), cards("8D")], pile: [] }), "8S 8D");
    expect(s.results[0]!.sheet[1].xeris).toBe(10);
    expect(s.results[0]!.left).toBeNull();
  });
  it("deals new hands without touching the table", () => {
    const deck = cards("2S 3S 4S 5S 6S 9S 2H 3H 4H 5H 6H 9H");
    const s = play(table({ hands: [cards("8S"), cards("9D")], pile: cards("KD"), deck }), "8S 9D");
    expect(s.pile).toEqual(cards("KD 8S 9D"));
    expect(s.hands.map((h) => h.length)).toEqual([6, 6]);
    expect([s.turn, s.deck.length]).toEqual([0, 0]);
  });
  // The named seat took everything before, so side 0 gets 22 or so in each of these.
  const end = (scores: [number, number]) => play(table({ hands: [cards("8S"), cards("9D")], pile: [], scores }), "8S 9D");
  it("ends the game at 101, for the higher score", () => {
    expect(end([75, 0]).phase).toBe("handOver");
    expect(end([76, 0])).toMatchObject({ phase: "gameOver", winner: 0, scores: [101, 0] });
    expect(end([80, 110])).toMatchObject({ phase: "gameOver", winner: 1 });
  });
  it("goes on when both have the same", () => {
    const s = end([85, 110]);
    expect(s).toMatchObject({ phase: "handOver", winner: null, scores: [110, 110] });
    expect(codeOf(s, 1, { type: "nextHand" })).toBeNull();
  });
});

it("partners sit opposite each other", () => expect([0, 1, 2, 3].map(teamOf)).toEqual([0, 1, 0, 1]));

it.each([null, 1, "play", [], {}, { type: "play" }, { type: "play", card: "1S" }, { type: "play", card: ["7S"] }, { type: "draw" }])("rejects the action %j", (input) => {
  expect(xeri.parseAction(input).ok).toBe(false);
});
it("drops unknown fields and settings", () => {
  expect(xeri.parseAction({ type: "play", card: "7S", extra: 1 })).toEqual({ ok: true, value: { type: "play", card: "7S" } });
  expect(xeri.parseOptions({ target: 5 }).ok).toBe(false);
  expect(xeri.parseOptions(undefined).ok).toBe(true);
  expect(DECK).toHaveLength(52);
});
