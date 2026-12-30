import { BOT_LEVELS, seededRandom } from "@cards/core";
import { describe, expect, it } from "vitest";
import { type State, biriba } from "../src/index.ts";
import { options, position, run } from "./helpers.ts";

const random = seededRandom(9);
const hint = (state: State) => biriba.hint(state, state.turn, random)!;
const REST = ["4D 6H 9H", "5D 7H TH", "4C 6S 9S"];
const BIRIBA_H = "4H 5H 6H 7H 8H 9H TH";

describe("bots", () => {
  it.each(BOT_LEVELS.flatMap((level) => [4, 2].map((seats) => [level, seats] as const)))("play whole games by the rules: %s, %i players", (level, seats) => {
    const dice = seededRandom(11);
    let state = biriba.create(options({ target: 1000 }), dice, seats);
    let hints = 0;
    for (let i = 0; state.phase !== "gameOver"; i++) {
      if (i > 8000) throw new Error("endless");
      const seat = biriba.toAct(state);
      if (seat !== null && i % 9 === 0) {
        const { action } = biriba.hint(state, seat, dice)!;
        if (!biriba.apply(state, seat, action, dice).ok) throw new Error(`bad hint ${JSON.stringify(action)}`);
        hints++;
      }
      const next = biriba.apply(state, seat ?? 0, seat === null ? { type: "nextHand" } : biriba.botAction(state, seat, level, dice)!, dice);
      if (!next.ok) throw new Error(next.code);
      state = next.value;
    }
    expect(hints).toBeGreaterThan(5);
  });

  it("wait for their turn", () => {
    const state = biriba.create(options(), random, 4);
    const other = (state.turn + 1) % 4;
    expect(biriba.botAction(state, other, "hard", random)).toBe(null);
    expect(biriba.hint(state, other, random)).toBe(null);
  });
});

describe("hints", () => {
  it("take a pile that completes a biriba", () => {
    const state = position({ hands: ["4S 5S 6S 8S 9S TS KD 3C", ...REST], pile: "9C 7S" });
    expect(hint(state)).toEqual({ action: { type: "take" }, why: { kind: "pileFits", cards: expect.arrayContaining(["7S"]) } });
  });
  it("make the biriba", () => {
    const state = run(position({ hands: ["4S 5S 6S 8S 9S TS KD 3C QC", ...REST], pile: "7S" }), { type: "take" });
    expect(hint(state)).toMatchObject({ action: { type: "lay", to: null }, why: { kind: "biriba", clean: true } });
  });
  it("close when they can", () => {
    const state = run(position({ hands: ["JH", ...REST], deck: "3C 3C", groups: [[BIRIBA_H], []], extra: { biribaki: [{ seat: 0, fresh: false }, null] } }), { type: "draw" });
    const first = hint(state);
    expect(first).toMatchObject({ action: { type: "lay", to: 0, cards: ["JH"] }, why: { kind: "emptying" } });
    expect(hint(run(state, first.action))).toMatchObject({ action: { type: "discard", card: "3C" }, why: { kind: "closes" } });
  });
  it("keep a card the others are waiting for", () => {
    const state = run(position({ hands: ["JS JD 5C 8H", ...REST], deck: "QC", groups: [[], ["5S 6S 7S 8S 9S TS"]] }), { type: "draw" });
    const { action, why } = hint(state);
    expect(action).not.toEqual({ type: "discard", card: "JS" });
    expect(why).toEqual({ kind: "safe", instead: "JS" });
  });
});
