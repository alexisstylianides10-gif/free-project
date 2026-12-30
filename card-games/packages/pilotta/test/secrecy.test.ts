import { seededRandom, shuffle } from "@cards/core";
import { describe, expect, it } from "vitest";
import { type State, findDeclarations, pilotta } from "../src/index.ts";
import { playRandomGames } from "./helpers.ts";

const SEATS = [0, 1, 2, 3];
const cardsIn = (value: unknown) => new Set(JSON.stringify(value).match(/(?<=")[789TJQKA][SHDC](?=")/g) ?? []);

describe("what a player is sent", () => {
  it("names no card that the player has not legally seen", () => {
    let checked = 0;
    playRandomGames(15, (state) => {
      for (const seat of SEATS) {
        const view = pilotta.viewFor(state, seat);
        const seen = cardsIn([
          state.hands[seat], state.trick, state.tricks,
          view.shown.map((s) => s.declaration),
        ]);
        for (const card of cardsIn(view)) if (!seen.has(card)) throw new Error(`seat ${seat} was sent ${card}`);
        checked++;
      }
    });
    expect(checked).toBeGreaterThan(5_000);
  });

  it("shows declared cards only from the second trick, only for the team that won them", () => {
    let shown = 0;
    playRandomGames(15, (state) => {
      const { shown: list } = pilotta.viewFor(state, 0);
      if (state.tricks.length === 0) expect(list).toEqual([]);
      expect(new Set(list.map((s) => s.seat % 2)).size).toBeLessThan(2);
      for (const { seat, declaration } of list) expect(state.announced[seat]).toContainEqual(declaration);
      shown += list.length;
    });
    expect(shown).toBeGreaterThan(0);
  });

  // The strongest check: if the other three players' unseen cards are mixed
  // up, nothing at all may change on this player's screen.
  it("does not depend in any way on the other players' hidden cards", () => {
    const random = seededRandom(7);
    let mixed = 0;
    playRandomGames(15, (state) => {
      for (const seat of SEATS) {
        const others = SEATS.filter((s) => s !== seat);
        const pool = shuffle(others.flatMap((s) => state.hands[s]!), random);
        const hands = state.hands.map((h, s) => (s === seat ? h : pool.splice(0, h.length)));
        const other: State = { ...state, hands };
        // Losing or not-yet-shown declarations and an unspoken pilotta are hidden too.
        const view = pilotta.viewFor(state, seat);
        if (view.pilotta === null) other.pilottaSeat = null;
        if (JSON.stringify(hands) !== JSON.stringify(state.hands)) mixed++;
        if (JSON.stringify(pilotta.viewFor(other, seat)) !== JSON.stringify(view)) throw new Error(`seat ${seat} can tell`);
      }
    });
    expect(mixed).toBeGreaterThan(4_000);
  });

  it("does not reveal which cards are behind an announcement", () => {
    playRandomGames(15, (state) => {
      if (state.phase !== "playing" || state.tricks.length > 0) return;
      const viewer = state.turn;
      const view = pilotta.viewFor(state, viewer);
      const blanked = state.announced.map((list) => list.map((d) => ({ ...d, cards: [], kind: "run" as const })));
      expect(pilotta.viewFor({ ...state, announced: blanked }, viewer)).toEqual(view);
    });
  });

  it("offers declarations only from the player's own hand", () => {
    playRandomGames(15, (state) => {
      const { legal, hand } = pilotta.viewFor(state, state.turn);
      if (legal?.phase === "playing" && legal.declarations.length > 0) expect(legal.declarations).toEqual(findDeclarations(hand));
      for (const seat of SEATS) if (seat !== state.turn) expect(pilotta.viewFor(state, seat).legal).toBe(null);
    });
  });

  it("is a copy, so changing it cannot change the game", () => {
    playRandomGames(1, (state) => {
      const before = JSON.stringify(state);
      const view = pilotta.viewFor(state, 0);
      view.hand.length = 0;
      view.scores[0] = 999;
      expect(JSON.stringify(state)).toBe(before);
    });
  });
});
