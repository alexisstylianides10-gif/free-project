import { seededRandom, shuffle } from "@cards/core";
import { expect, it } from "vitest";
import { imagine, remember } from "../src/bot/memory.ts";
import { botInput, xeri } from "../src/index.ts";
import { playRandomGames } from "./helpers.ts";

it.each([2, 4])("what a player or a bot is sent does not depend on hidden cards, with %i players", (seats) => {
  const random = seededRandom(7);
  let checked = 0;
  playRandomGames(8, seats, (state) => {
    for (let seat = 0; seat < seats; seat++) {
      const pool = shuffle([...state.deck, ...state.hands.flatMap((h, s) => (s === seat ? [] : h))], random);
      const hands = state.hands.map((h, s) => (s === seat ? h : pool.splice(0, h.length)));
      if (JSON.stringify(botInput({ ...state, hands, deck: pool }, seat)) !== JSON.stringify(botInput(state, seat))) throw new Error(`seat ${seat} can tell`);
      checked++;
    }
  });
  expect(checked).toBeGreaterThan(2_000);
});

it("a view does not tell which cards lie in the pile or were taken", () => {
  let checked = 0;
  playRandomGames(5, 2, (state) => {
    if (state.phase !== "playing" || state.plays.length === 0) return;
    const text = JSON.stringify(xeri.viewFor(state, 0));
    // The last card played shows, with the one it was played on.
    const shown = [state.pile.at(-1), state.last!.card, state.last!.on];
    for (const card of [...state.taken.flat(), ...state.pile, ...state.deck, ...state.hands[1]!]) if (!shown.includes(card) && text.includes(`"${card}"`)) throw new Error(card);
    checked++;
  });
  expect(checked).toBeGreaterThan(500);
});

it("what bots remember is true, and the hands they imagine fit it", () => {
  const random = seededRandom(3);
  playRandomGames(6, 4, (state) => {
    if (state.phase !== "playing") return;
    const input = botInput(state, state.turn);
    const memory = remember(input);
    expect(memory.pile).toEqual(state.pile);
    expect(memory.lastTaker === null ? null : memory.lastTaker % 2).toBe(state.lastTaker);
    expect([...memory.hidden].sort()).toEqual([...state.deck, ...state.hands.flatMap((h, s) => (s === state.turn ? [] : h))].sort());
    const imagined = imagine(input, memory, random);
    expect(imagined.map((h) => h.length)).toEqual(input.view.handSizes);
    expect(new Set(imagined.flat()).size).toBe(imagined.flat().length);
  });
});
