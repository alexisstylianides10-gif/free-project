import { BOT_LEVELS, type BotLevel, seededRandom } from "@cards/core";
import { describe, expect, it } from "vitest";
import { type State, teamOf, xeri } from "../src/index.ts";
import { cards, table } from "./helpers.ts";

function game(levels: readonly BotLevel[], seats: number, seed: number, look?: (state: State) => void) {
  const random = seededRandom(seed);
  let state = xeri.create({}, random, seats);
  while (state.phase !== "gameOver") {
    look?.(state);
    const seat = xeri.toAct(state);
    const next = xeri.apply(state, seat ?? 0, seat === null ? { type: "nextHand" } : xeri.botAction(state, seat, levels[teamOf(seat)]!, random)!, random);
    if (!next.ok) throw new Error(next.code);
    state = next.value;
  }
  return state.winner;
}
const wins = (a: BotLevel, b: BotLevel, seats: number, games: number) => {
  let won = 0;
  for (let g = 0; g < games; g++) if (game(g % 2 ? [b, a] : [a, b], seats, g + 1) === g % 2) won++;
  return won / games;
};

describe.each([2, 4])("bots at a table for %i", (seats) => {
  it.each(BOT_LEVELS)("%s only makes legal moves", (level) => {
    for (let seed = 1; seed <= (level === "hard" ? 2 : 30); seed++) game([level, level], seats, seed);
  }, 60_000);
  it("medium clearly beats easy", () => expect(wins("medium", "easy", seats, 200)).toBeGreaterThan(0.65), 60_000);
  it("hard beats medium", () => expect(wins("hard", "medium", seats, 20)).toBeGreaterThan(0.55), 60_000);
});

describe("hints", () => {
  it("are legal, and there is one whenever it is somebody's turn", () => {
    const random = seededRandom(2);
    let asked = 0;
    game(["medium", "medium"], 4, 9, (state) => {
      const seat = xeri.toAct(state);
      if (seat === null || state.version % 3 !== 0) return;
      expect(xeri.apply(state, seat, xeri.hint(state, seat, random)!.action, random).ok).toBe(true);
      expect(xeri.hint(state, (seat + 1) % 4, random)).toBeNull();
      asked++;
    });
    expect(asked).toBeGreaterThan(30);
  }, 60_000);

  /** In these the round goes on from its first four cards, so that memory and table agree. */
  const at = (hands: string[], opening: string, plays = ""): State => {
    const played = cards(plays).map((card, i) => ({ seat: i % 2, card }));
    let state = table({ hands: hands.map((h, s) => [...cards(h), ...played.filter((p) => p.seat === s).map((p) => p.card)]), pile: cards(opening), opening: cards(opening), taken: [[], []], lastTaker: null });
    for (const { seat, card } of played) {
      const next = xeri.apply(state, seat, { type: "play", card }, seededRandom(1));
      if (!next.ok) throw new Error(next.code);
      state = next.value;
    }
    return state;
  };
  it.each([
    ["a xeri", at(["8S 3H KD", "5C 6C 9D"], "2S 3S 4S 9S", "9H 8D"), "8S", "xeri"],
    ["a match", at(["9H 3H KD", "5C 6C 7D"], "2S KS QS 9S"), "9H", "match"],
    ["a jack on a rich pile", at(["JH 3H 5D", "5C 6C 7D"], "TD KS QS 9S"), "JH", "jack"],
    ["the only card", at(["3H", "5C"], "2S 3S 4S 9S"), "3H", "onlyCard"],
  ] as const)("name %s", (_, state, card, why) => {
    const hint = xeri.hint(state, 0, seededRandom(1))!;
    expect(hint.action).toEqual({ type: "play", card });
    expect(hint.why.kind).toBe(why);
  });
});
