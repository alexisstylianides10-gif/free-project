import { BOT_LEVELS, type BotLevel, seededRandom } from "@cards/core";
import { describe, expect, it } from "vitest";
import { DECK, type State, king } from "../src/index.ts";
import { cards } from "./helpers.ts";

function game(levels: readonly BotLevel[], seed: number, look?: (state: State) => void) {
  const random = seededRandom(seed);
  let state = king.create({}, random, 4);
  while (state.phase !== "gameOver") {
    look?.(state);
    const seat = king.toAct(state);
    const next = king.apply(state, seat ?? 0, seat === null ? { type: "nextHand" } : king.botAction(state, seat, levels[seat]!, random)!, random);
    if (!next.ok) throw new Error(next.code);
    state = next.value;
  }
  return state.scores;
}

describe("bots", () => {
  it.each(BOT_LEVELS)("%s only makes legal moves", (level) => {
    for (let seed = 1; seed <= (level === "hard" ? 1 : 20); seed++) game([level, level, level, level], seed);
  }, 60_000);
  it("medium clearly beats easy", () => {
    let sum = 0;
    for (let seed = 1; seed <= 120; seed++) sum += game([0, 1, 2, 3].map((s) => (s === seed % 4 ? "medium" : "easy")), seed)[seed % 4]!;
    expect(sum / 120).toBeGreaterThan(50);
  }, 60_000);
  it("hard beats medium", () => {
    let sum = 0;
    for (let seed = 1; seed <= 12; seed++) sum += game([0, 1, 2, 3].map((s) => (s === seed % 4 ? "hard" : "medium")), seed)[seed % 4]!;
    expect(sum / 12).toBeGreaterThan(0);
  }, 60_000);
});

describe("hints", () => {
  it("are legal, and there is one whenever it is somebody's turn", () => {
    const random = seededRandom(2);
    let asked = 0;
    game(["medium", "medium", "medium", "medium"], 9, (state) => {
      const seat = king.toAct(state);
      if (seat === null || (state.version % 5 !== 0 && state.phase !== "trumps")) return;
      expect(king.apply(state, seat, king.hint(state, seat, random)!.action, random).ok).toBe(true);
      expect(king.hint(state, (seat + 1) % 4, random)).toBeNull();
      asked++;
    });
    expect(asked).toBeGreaterThan(60);
  }, 60_000);

  /** The first cards named are mine. Every card not named was played before. */
  const at = (deal: number, hand: string, trick: string, others: string[]): State => {
    const hands = [cards(hand), ...others.map(cards)];
    const rest = DECK.filter((c) => !hands.flat().includes(c) && !cards(trick).includes(c));
    const tricks = Array.from({ length: rest.length / 4 }, (_, t) => rest.slice(t * 4, t * 4 + 4).map((card, seat) => ({ seat, card })));
    return {
      ...king.create({}, seededRandom(1), 4), deal, dealer: 3, phase: "playing", trump: deal > 6 ? "S" : null, turn: 0, hands, tricks,
      trick: cards(trick).map((card, i, all) => ({ seat: 4 - all.length + i, card })),
    };
  };
  it.each([
    ["the only card", at(1, "2D", "5D", ["3C", "4C", ""]), "2D", "onlyCard"],
    ["a queen for someone else", at(3, "QS QH 2C", "KD", ["3C 4C 5C", "6C 7C 8C", "9C TC"]), null, "giveAway"],
    ["the certain last trick", at(7, "AD 3D", "5D 6D 9D", ["7D", "8D", "TD"]), "AD", "takeLast"],
  ] as const)("name %s", (_, state, card, why) => {
    const hint = king.hint(state, 0, seededRandom(1))!;
    if (card) expect(hint.action).toEqual({ type: "play", card });
    expect(hint.why.kind).toBe(why);
  });
});
