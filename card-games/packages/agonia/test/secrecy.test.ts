import { seededRandom, shuffle } from "@cards/core";
import { expect, it } from "vitest";
import { hiddenFrom, imagine } from "../src/bot/memory.ts";
import { agonia, botInput } from "../src/index.ts";
import { play, playRandomGames, table } from "./helpers.ts";

it.each([2, 3, 4])("what a player or a bot is sent does not depend on hidden cards, with %i players", (seats) => {
  const random = seededRandom(7);
  let checked = 0;
  playRandomGames(4, seats, (state) => {
    if (state.phase !== "playing") return;
    for (let seat = 0; seat < seats; seat++) {
      const pool = shuffle([...state.deck, ...state.hands.flatMap((h, s) => (s === seat ? [] : h))], random);
      const hands = state.hands.map((h, s) => (s === seat ? h : pool.splice(0, h.length)));
      const drawn = state.turn === seat ? state.drawn : hands[state.turn]!.slice(0, state.drawn.length);
      if (JSON.stringify(botInput({ ...state, hands, deck: pool, drawn }, seat)) !== JSON.stringify(botInput(state, seat))) throw new Error(`seat ${seat} can tell`);
      checked++;
    }
  });
  expect(checked).toBeGreaterThan(1_000);
});

it("a view does not tell which cards lie deeper in the pile", () => {
  playRandomGames(12, 3, (state) => {
    // The hands of finished rounds are open.
    if (state.phase !== "playing" || state.deal > 1) return;
    const text = JSON.stringify(agonia.viewFor(state, 0));
    for (const card of [...state.pile.slice(0, -2), ...state.deck, ...state.hands[1]!, ...state.hands[2]!]) if (text.includes(`"${card}"`) && !(state.last?.type === "play" && state.last.card === card)) throw new Error(card);
  });
});

it("nobody can see from the table that the next player holds a 7", () => {
  const others = (hand: string) => JSON.stringify(agonia.viewFor(play(table(["7H KD 2D", hand], "JH", { deck: [] }), "7H"), 0));
  expect(others("7S 4C")).toBe(others("3S 4C"));
});

it("hands a bot imagines fit what it knows", () => {
  const random = seededRandom(3);
  playRandomGames(3, 4, (state) => {
    if (state.phase !== "playing") return;
    const input = botInput(state, state.turn);
    const { hands, deck } = imagine(input, hiddenFrom(input), random);
    if (JSON.stringify(hands.map((h) => h.length)) !== JSON.stringify(input.view.handSizes) || deck.length !== state.deck.length) throw new Error("wrong sizes");
    if (new Set([...hands.flat(), ...deck, ...state.pile]).size !== 52) throw new Error("a card twice");
  });
  // Whoever passed on hearts had none.
  const passed = botInput(play(table(["4H KD 2D", "5S 6S"], "JH"), "draw pass"), 1);
  for (let i = 0; i < 50; i++) expect(imagine(passed, hiddenFrom(passed), random).hands[0]!.join()).not.toMatch(/H|J|A/);
});
