import { seededRandom, shuffle } from "@cards/core";
import { expect, it } from "vitest";
import { botInput, king } from "../src/index.ts";
import { deduce, imagine } from "../src/bot/imagine.ts";
import { playRandomGames } from "./helpers.ts";

it("what a player or a bot is sent does not depend in any way on hidden cards", () => {
  const random = seededRandom(7);
  let checked = 0;
  playRandomGames(3, (state) => {
    for (let seat = 0; seat < 4; seat++) {
      const pool = shuffle(state.hands.flatMap((h, s) => (s === seat ? [] : h)), random);
      const other = { ...state, hands: state.hands.map((h, s) => (s === seat ? h : pool.splice(0, h.length))) };
      if (JSON.stringify(botInput(other, seat)) !== JSON.stringify(botInput(state, seat))) throw new Error(`seat ${seat} can tell`);
      checked++;
    }
  });
  expect(checked).toBeGreaterThan(4_000);
});

it("has no field for secrets", () => {
  expect(king.viewFor(king.create({}, seededRandom(1), 4), 0)).not.toHaveProperty("hands");
});

it("what bots work out from the play is always true, and the hands they imagine fit it", () => {
  const random = seededRandom(3);
  let ruledOut = 0;
  playRandomGames(4, (state) => {
    if (state.phase !== "playing") return;
    const input = botInput(state, state.turn);
    const known = deduce(input);
    expect([...known.hidden].sort()).toEqual(state.hands.flatMap((h, s) => (s === state.turn ? [] : h)).sort());
    state.hands.forEach((hand, seat) => {
      if (seat === state.turn) return;
      for (const card of hand) if (!known.may(seat, card)) throw new Error(`seat ${seat} holds ${card} in ${input.view.kind}`);
      ruledOut += known.hidden.filter((c) => !known.may(seat, c)).length;
    });
    const imagined = imagine(input, known, random);
    expect(imagined.map((h) => h.length)).toEqual(input.view.handSizes);
    expect(imagined.flat().sort()).toEqual([...known.hidden, ...input.view.hand].sort());
  });
  expect(ruledOut).toBeGreaterThan(1_000);
});
