import { seededRandom } from "@cards/core";
import { describe, expect, it } from "vitest";
import { type Action, DECK, HANDS, type State, king, nextSeat } from "../src/index.ts";
import { cards, playRandomGames } from "./helpers.ts";

const random = seededRandom(5);
const start = (change: Partial<State>): State => ({ ...king.create({}, random, 4), ...change });
function play(state: State, moves: string): State {
  for (const card of cards(moves)) {
    const next = king.apply(state, state.turn, { type: "play", card }, random);
    if (!next.ok) throw new Error(`${card}: ${next.code}`);
    state = next.value;
  }
  return state;
}
const codeOf = (state: State, seat: number, action: Action) => {
  const r = king.apply(state, seat, action, random);
  return r.ok ? null : r.code;
};

describe("a whole game", () => {
  it("has ten hands in order, every deal moves on, and the scores add up to 0", () => {
    const whole = { tricks: -260, hearts: -260, queens: -200, men: -240, king: -160, last: -180, trumps: 325 };
    let before: State | null = null;
    let over = 0;
    playRandomGames(60, (s) => {
      const played = [...s.tricks.flat(), ...s.trick].map((p) => p.card);
      expect(new Set([...s.hands.flat(), ...played]).size).toBe(DECK.length);
      if (before && before.deal !== s.deal && s.deal > 1) {
        expect(s.dealer).toBe(nextSeat(before.dealer));
        expect(s.turn).toBe(nextSeat(s.dealer));
        expect(s.phase).toBe(s.deal > 6 ? "trumps" : "playing");
      }
      if (s.phase === "handOver" || s.phase === "gameOver") {
        const last = s.results.at(-1)!;
        expect(last.points.reduce((a, b) => a + b)).toBe(whole[last.kind]);
      }
      if (s.phase === "gameOver") {
        over++;
        expect(s.results.map((r) => r.kind)).toEqual(HANDS);
        expect(s.scores.reduce((a, b) => a + b)).toBe(0);
        const { places } = king.outcome(s)!;
        s.scores.forEach((x, i) => s.scores.forEach((y, j) => { if (x > y) expect(places[i]!).toBeLessThan(places[j]!); if (x === y) expect(places[i]).toBe(places[j]); }));
        expect(Math.min(...places)).toBe(1);
      } else expect(king.outcome(s)).toBeNull();
      before = s;
    });
    expect(over).toBe(60);
  });

  it("lets everyone choose trumps exactly once", () => {
    const chose: number[] = [];
    playRandomGames(1, (s) => { if (s.phase === "trumps") chose.push(s.turn); });
    expect([...chose].sort()).toEqual([0, 1, 2, 3]);
  });

  it("gives each turn its own number, and choosing trumps and leading share one", () => {
    const seen = new Map<number, string>();
    playRandomGames(1, (s) => {
      if (king.toAct(s) === null) return;
      const who = `${s.deal} ${s.turn}`;
      const id = king.turnId(s);
      if (seen.has(id)) expect([seen.get(id), s.trick.length + s.tricks.length]).toEqual([who, 0]);
      seen.set(id, who);
    });
    expect(seen.size).toBeGreaterThan(200);
  });
});

describe("a hand", () => {
  it("is won trick by trick, and the winner leads", () => {
    const state = start({ deal: 3, dealer: 3, turn: 0, hands: [cards("5D QS 2C"), cards("KD 3S 4C"), cards("QD 4S QC"), cards("2D AS QH")] });
    const after = play(state, "5D KD QD 2D");
    expect(after).toMatchObject({ turn: 1, points: [0, -50, 0, 0], phase: "playing" });
    expect(king.viewFor(after, 2)).toMatchObject({ taken: [[], ["QD"], [], []], tricksWon: [0, 1, 0, 0] });
  });

  it("ends early once the last costly card has gone", () => {
    const state = start({ deal: 5, dealer: 3, turn: 0, hands: [cards("5D 2C"), cards("KD 4C"), cards("KH 3C"), cards("2D QC")] });
    const after = play(state, "5D KD KH 2D");
    expect(after).toMatchObject({ phase: "handOver", scores: [0, -160, 0, 0] });
    expect(king.toAct(after)).toBeNull();
  });

  it("refuses what the rules forbid", () => {
    const state = start({ deal: 5, dealer: 3, turn: 0, hands: [cards("5D 2H"), cards("KD 4C"), cards("KH 3C"), cards("2D QC")] });
    expect(codeOf(state, 1, { type: "play", card: "KD" })).toBe("notYourTurn");
    expect(codeOf(state, 0, { type: "play", card: "KD" })).toBe("cardNotInHand");
    expect(codeOf(state, 0, { type: "play", card: "2H" })).toBe("cardNotAllowed");
    expect(codeOf(state, 0, { type: "trumps", suit: "S" })).toBe("wrongPhase");
    expect(codeOf(state, 0, { type: "nextHand" })).toBe("wrongPhase");
  });

  it("with trumps starts by choosing them", () => {
    const state = start({ deal: 7, phase: "trumps" });
    expect(codeOf(state, nextSeat(state.turn), { type: "trumps", suit: "S" })).toBe("notYourTurn");
    expect(codeOf(state, state.turn, { type: "play", card: state.hands[state.turn]![0]! })).toBe("wrongPhase");
    const next = king.apply(state, state.turn, { type: "trumps", suit: "D" }, random);
    expect(next.ok && next.value).toMatchObject({ phase: "playing", trump: "D", turn: state.turn });
  });
});

describe("what comes in from outside", () => {
  it("is taken only in the right shape", () => {
    expect(king.parseAction({ type: "play", card: "TH", extra: 1 })).toEqual({ ok: true, value: { type: "play", card: "TH" } });
    expect(king.parseAction({ type: "trumps", suit: "C" })).toEqual({ ok: true, value: { type: "trumps", suit: "C" } });
    for (const bad of [null, [], "play", {}, { type: "play" }, { type: "play", card: "XX" }, { type: "play", card: "10H" }, { type: "trumps", suit: "N" }, { type: "trumps" }]) expect(king.parseAction(bad).ok).toBe(false);
    expect(king.parseOptions(undefined).ok && king.parseOptions({}).ok).toBe(true);
    for (const bad of [null, [], 3, { target: 3000 }]) expect(king.parseOptions(bad).ok).toBe(false);
  });
  it("never changes the state it is given", () => {
    const state = start({});
    const copy = structuredClone(state);
    king.apply(state, state.turn, { type: "play", card: state.hands[state.turn]!.find((c) => c[1] !== "H")! }, random);
    expect(state).toEqual(copy);
  });
});
