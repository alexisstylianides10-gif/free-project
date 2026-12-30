import { type BotLevel, BOT_LEVELS, seededRandom, shuffle } from "@cards/core";
import { describe, expect, it } from "vitest";
import { DECK, type State, botInput, legalCards, pilotta, suitOf } from "../src/index.ts";
import { imagine } from "../src/bot/imagine.ts";
import { defaults } from "./helpers.ts";

/** Four bots play whole games. `visit` sees each state before a bot moves. */
function botGames(levels: BotLevel[], games: number, visit: (state: State, seat: number) => void = () => {}, firstSeed = 1) {
  const wins = [0, 0];
  for (let seed = firstSeed; seed < firstSeed + games; seed++) {
    const random = seededRandom(seed);
    let state = pilotta.create(defaults({ target: 151 }), random, 4);
    while (state.phase !== "gameOver") {
      const seat = pilotta.toAct(state);
      if (seat !== null) visit(state, seat);
      const action = seat === null ? ({ type: "nextHand" } as const) : pilotta.botAction(state, seat, levels[seat]!, random)!;
      const next = pilotta.apply(state, seat ?? 0, action, random);
      if (!next.ok) throw new Error(`${levels[seat ?? 0]} bot: ${next.code} ${JSON.stringify(action)}`);
      state = next.value;
    }
    wins[state.winner!]!++;
  }
  return wins as [number, number];
}

const slow = { timeout: 60_000 };

describe("bots", () => {
  it("only ever make legal moves, at every level", slow, () => {
    botGames(["easy", "easy", "easy", "easy"], 20);
    botGames(["medium", "medium", "medium", "medium"], 20);
    botGames(["hard", "easy", "medium", "hard"], 2);
  });

  it("do nothing when it is not their turn", () => {
    const state = pilotta.create(defaults(), seededRandom(1), 4);
    for (const level of BOT_LEVELS) {
      expect(pilotta.botAction(state, (state.turn + 1) % 4, level, seededRandom(1))).toBe(null);
    }
  });

  // If a bot could peek, mixing up the hidden cards would change what it does.
  it("choose the same move whatever the hidden cards are", slow, () => {
    const mix = seededRandom(3);
    let checked = 0;
    const check = (state: State, seat: number) => {
      const pool = shuffle([0, 1, 2, 3].filter((s) => s !== seat).flatMap((s) => state.hands[s]!), mix);
      const hands = state.hands.map((h, s) => (s === seat ? h : pool.splice(0, h.length)));
      const mixed = { ...state, hands };
      if (pilotta.viewFor(state, seat).pilotta === null) mixed.pilottaSeat = null;
      for (const level of ["easy", "medium", "hard"] as const) {
        if (level === "hard" && checked % 12 !== 0) continue;
        expect(pilotta.botAction(mixed, seat, level, seededRandom(checked))).toEqual(
          pilotta.botAction(state, seat, level, seededRandom(checked)),
        );
      }
      checked++;
    };
    botGames(["medium", "easy", "medium", "easy"], 5, check);
    expect(checked).toBeGreaterThan(500);
  });

  it("imagine only deals that fit what everyone has seen", slow, () => {
    const random = seededRandom(11);
    let ruledOut = 0;
    botGames(["medium", "medium", "medium", "medium"], 6, (state, seat) => {
      const input = botInput(state, seat);
      const hands = imagine(input, random)();
      const played = [...state.tricks.flat(), ...state.trick];
      expect(hands[seat]).toEqual(state.hands[seat]);
      expect(hands.map((h) => h.length)).toEqual(state.hands.map((h) => h.length));
      expect(new Set([...hands.flat(), ...played.map((p) => p.card)]).size).toBe(DECK.length);
      if (!state.contract || state.phase !== "playing") return;
      // Every card already played must have been legal from the imagined hand.
      const { trump } = state.contract;
      const later = new Map(hands.map((h, s) => [s, [...h]]));
      for (const plays of [...state.tricks, state.trick].reverse()) {
        [...plays].reverse().forEach((p, back) => {
          const hand = later.get(p.seat)!;
          hand.push(p.card);
          const before = plays.slice(0, plays.length - 1 - back);
          if (!legalCards(hand, before, trump).includes(p.card)) throw new Error("impossible deal imagined");
          if (before.length > 0 && suitOf(p.card) !== suitOf(before[0]!.card)) ruledOut++;
        });
      }
    });
    expect(ruledOut).toBeGreaterThan(100);
  });

  it("medium beats easy", slow, () => {
    const [medium] = botGames(["medium", "easy", "medium", "easy"], 100);
    expect(medium).toBeGreaterThan(60);
  });

  it("hard beats medium", slow, () => {
    const [hard] = botGames(["hard", "medium", "hard", "medium"], 12);
    expect(hard).toBeGreaterThan(6);
  });
});
