import { BOT_LEVELS, type BotLevel, seededRandom } from "@cards/core";
import { describe, expect, it } from "vitest";
import { type Card, type State, agonia } from "../src/index.ts";
import { table } from "./helpers.ts";

function game(levels: readonly BotLevel[], seed: number, look?: (state: State) => void) {
  const random = seededRandom(seed);
  let state = agonia.create({}, random, levels.length);
  while (state.phase !== "gameOver") {
    look?.(state);
    const seat = agonia.toAct(state);
    const next = agonia.apply(state, seat ?? 0, seat === null ? { type: "nextHand" } : agonia.botAction(state, seat, levels[seat]!, random)!, random);
    if (!next.ok) throw new Error(next.code);
    state = next.value;
  }
  return state.winner;
}
/** One `a` against `b` on all other seats. */
const wins = (a: BotLevel, b: BotLevel, seats: number, games: number) => {
  let won = 0;
  for (let g = 0; g < games; g++) if (game(Array.from({ length: seats }, (_, s) => (s === g % seats ? a : b)), g + 1) === g % seats) won++;
  return (won / games) * seats;
};

// 1 is what luck alone would bring.
describe.each([2, 4])("bots at a table for %i", (seats) => {
  it.each(BOT_LEVELS)("%s only makes legal moves", (level) => {
    for (let seed = 1; seed <= (level === "hard" ? 1 : 25); seed++) game(Array(seats).fill(level), seed);
  }, 60_000);
  it("medium beats easy", () => expect(wins("medium", "easy", seats, 240)).toBeGreaterThan(1.12), 60_000);
  it("hard beats medium", () => expect(wins("hard", "medium", seats, 28)).toBeGreaterThan(1.1), 60_000);
});

describe("hints", () => {
  it("are legal, and there is one whenever it is somebody's turn", () => {
    const random = seededRandom(2);
    let asked = 0;
    game(["medium", "medium", "easy"], 9, (state) => {
      const seat = agonia.toAct(state);
      if (seat === null || state.version % 4 !== 0) return;
      expect(agonia.apply(state, seat, agonia.hint(state, seat, random)!.action, random).ok).toBe(true);
      expect(agonia.hint(state, (seat + 1) % 3, random)).toBeNull();
      asked++;
    });
    expect(asked).toBeGreaterThan(25);
  }, 60_000);

  it.each([
    ["the last card", ["4H", "5C 6C"], "JH", {}, "4H", "wins"],
    ["nothing that fits", ["4S 5C 6D", "5S 6C"], "JH", {}, "draw", "nothingFits"],
    ["nothing after drawing", ["4S 5C 6D", "5S 6C"], "JH", { drew: true }, "pass", "stillNothing"],
    ["a special card as the only one", ["8H", "5S 6C"], "JH", {}, "draw", "cantFinish"],
    ["a 7 without an answer", ["4S 5C 6D", "5S 6C"], "7H", { due: 4 }, "draw", "takeSeven"],
    ["the only card that fits", ["4H 5C 6D", "5S 6C 2S 3S"], "JH", {}, "4H", "onlyFit"],
    ["an answer to a 7", ["7S 5S 6S", "5H 6C"], "7H", { due: 2 }, "7S", "answer"],
    ["only an ace", ["AS 5S 6S 4S", "5H 6C"], "JH", {}, "AS", "aceOnly"],
  ] as const)("explain %s", (_, hands, top, change, move, why) => {
    const hint = agonia.hint(table([...hands], top as Card, change), 0, seededRandom(1))!;
    expect(hint.action.type === "play" ? hint.action.card : hint.action.type).toBe(move);
    expect(hint.why.kind).toBe(why);
  });

  it("tell how many cards an answer passes on", () =>
    expect(agonia.hint(table(["7S 5S 6S", "5H 6C"], "7H", { due: 2 }), 0, seededRandom(1))!.why).toEqual({ kind: "answer", count: 4 }));
});
