import { seededRandom, shuffle } from "@cards/core";
import { describe, expect, it } from "vitest";
import { type Action, type Card, type State, pilotta } from "../src/index.ts";
import { explainCard } from "../src/coach/explain.ts";
import type { Position } from "../src/bot/policy.ts";
import { legalCards } from "../src/play.ts";
import { defaults } from "./helpers.ts";

const cards = (text: string) => text.split(" ") as Card[];

/** Plays a game with one bot level everywhere, calling `visit` before each move. */
function play(level: "easy" | "medium" | "hard", seed: number, visit: (state: State, seat: number) => void = () => {}) {
  const random = seededRandom(seed);
  let state = pilotta.create(defaults({ target: 151 }), random, 4);
  while (state.phase !== "gameOver") {
    const seat = pilotta.toAct(state);
    if (seat !== null) visit(state, seat);
    const action: Action = seat === null ? { type: "nextHand" } : pilotta.botAction(state, seat, level, random)!;
    const next = pilotta.apply(state, seat ?? 0, action, random);
    if (!next.ok) throw new Error(next.code);
    state = next.value;
  }
  return state;
}

const why = (hand: string, trick: string, card: string, more: Partial<Position> = {}) => {
  // The trick is written in playing order and we play next, as seat 0.
  const list = trick ? cards(trick) : [];
  const plays = list.map((c, i) => ({ seat: ((4 - list.length + i) % 4) as 0 | 1 | 2 | 3, card: c }));
  const p: Position = { seat: 0, hand: cards(hand), trick: plays, trump: "H", bidders: 0, gone: new Set(list), ...more };
  const legal = legalCards(p.hand, plays, p.trump);
  expect(legal).toContain(card);
  return explainCard(p, legal, card as Card);
};

describe("reasons for a card", () => {
  it("says what is true of the table", () => {
    expect(why("JH 9H 7S", "", "JH")).toEqual({ kind: "drawTrumps", left: 6 });
    expect(why("JH AS 7S", "", "AS")).toEqual({ kind: "surePoint", trumpsLeft: 7 });
    expect(why("KS 7S 8C", "", "7S")).toEqual({ kind: "leadCheap" });
    // Partner (seat 2) leads the ace and is winning.
    expect(why("TS 7S 8C", "AS 8S", "TS")).toEqual({ kind: "feedPartner", points: 10 });
    expect(why("TS 7S 8C", "AS 8S", "7S")).toEqual({ kind: "partnerHasIt" });
    // Last to play: 10 + 4 + 3 + 0 plus our ace.
    expect(why("AS 7S 8C", "TS QS 8S", "AS")).toEqual({ kind: "takeLast", points: 24 });
    expect(why("AS 7S 8C", "KS QS 8S", "7S")).toEqual({ kind: "throwCheap", points: 0 });
    expect(why("9S 8S 8C", "AS KS", "8S")).toEqual({ kind: "allSame" });
    expect(why("7H 8C 9C", "KS", "7H")).toEqual({ kind: "onlyCard" });
    expect(why("7H 8H 9C", "KS", "7H")).toEqual({ kind: "trumpIn", led: "S" });
    expect(why("JH 8H 9C", "KS", "JH")).toEqual({ kind: "takeSure" });
    expect(why("AS TS 9C", "KS", "TS")).toEqual({ kind: "goHigher" });
  });
});

const slow = { timeout: 60_000 };

describe("hints", () => {
  it("can always be played, and never depend on hidden cards", slow, () => {
    const mix = seededRandom(9);
    let n = 0;
    play("medium", 4, (state, seat) => {
      if (n++ % 3 !== 0) return;
      const hint = pilotta.hint(state, seat, seededRandom(n))!;
      expect(pilotta.apply(state, seat, hint.action, seededRandom(1)).ok).toBe(true);
      const pool = shuffle([0, 1, 2, 3].filter((s) => s !== seat).flatMap((s) => state.hands[s]!), mix);
      const mixed = { ...state, hands: state.hands.map((h, s) => (s === seat ? h : pool.splice(0, h.length))) };
      if (pilotta.viewFor(state, seat).pilotta === null) mixed.pilottaSeat = null;
      expect(pilotta.hint(mixed, seat, seededRandom(n))).toEqual(hint);
    });
    expect(n).toBeGreaterThan(100);
  });

  it("are only for the player whose turn it is", () => {
    const state = pilotta.create(defaults(), seededRandom(1), 4);
    expect(pilotta.hint(state, (state.turn + 1) % 4, seededRandom(1))).toBe(null);
  });
});

describe("the review", () => {
  it("replays every hand of a game, the same way each time", slow, () => {
    const state = play("easy", 2);
    state.results.forEach((result, hand) => {
      const review = pilotta.review(state, 0, hand)!;
      expect(review).toEqual(pilotta.review(state, 0, hand));
      for (const m of review.mistakes) {
        expect(m.better).not.toEqual(m.did);
        if (m.did.type === "play") {
          const legal = legalCards(m.hand, m.trick, result.contract.trump);
          expect(legal).toContain(m.did.card);
          expect(legal).toContain((m.better as { card: Card }).card);
          expect(m.cost).toBeGreaterThanOrEqual(1);
        }
      }
    });
    expect(pilotta.review(state, 0, state.results.length)).toBe(null);
  });

  it("finds far more to say about easy play than about hard play", slow, () => {
    const mistakes = (level: "easy" | "hard") => {
      let found = 0;
      let hands = 0;
      const state = play(level, 7);
      state.results.slice(0, 7).forEach((_, hand) => {
        for (const seat of [0, 1, 2, 3]) found += pilotta.review(state, seat, hand)!.mistakes.length;
        hands += 4;
      });
      return found / hands;
    };
    const [easy, hard] = [mistakes("easy"), mistakes("hard")];
    expect(easy).toBeGreaterThan(0.3);
    expect(hard).toBeLessThan(easy / 4);
  });

  it("points out a declaration left unsaid", slow, () => {
    // Everybody keeps quiet about everything.
    for (let seed = 1; ; seed++) {
      const random = seededRandom(seed);
      let state = pilotta.create(defaults(), random, 4);
      let offered = [false, false, false, false];
      let deal = 1;
      while (state.phase !== "handOver" && state.phase !== "gameOver") {
        if (state.deal !== deal) [offered, deal] = [[false, false, false, false], state.deal];
        const { legal } = pilotta.viewFor(state, state.turn);
        let action = pilotta.botAction(state, state.turn, "medium", random)!;
        if (legal?.phase === "playing") {
          if (legal.declarations.length > 0) offered[state.turn] = true;
          action = { type: "play", card: legal.cards[0]! };
        }
        const next = pilotta.apply(state, state.turn, action, random);
        if (!next.ok) throw new Error(next.code);
        state = next.value;
      }
      const seat = offered.indexOf(true);
      if (seat === -1) continue;
      const kinds = [0, 1, 2, 3].map((s) => pilotta.review(state, s, 0)!.mistakes.some((m) => m.why.kind === "declare"));
      expect(kinds).toEqual(offered);
      break;
    }
  });

  it("never blames a player who declared everything", slow, () => {
    // Bots always declare. Look for hands with four of a kind, whose card order can differ.
    const bid = (seed: number) => {
      const random = seededRandom(seed);
      let state = pilotta.create(defaults(), random, 4);
      while (state.phase !== "handOver" && state.phase !== "gameOver") {
        const next = pilotta.apply(state, state.turn, pilotta.botAction(state, state.turn, "medium", random)!, random);
        if (!next.ok) throw new Error(next.code);
        state = next.value;
      }
      return state;
    };
    let fours = 0;
    for (let seed = 1; fours < 6; seed++) {
      const state = bid(seed);
      state.results[0]!.announced.forEach((list, seat) => {
        if (!list.some((d) => d.kind !== "run")) return;
        fours++;
        expect(pilotta.review(state, seat, 0)!.mistakes.filter((m) => m.why.kind === "declare")).toEqual([]);
      });
    }
  });
});
