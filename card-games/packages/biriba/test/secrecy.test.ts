import { seededRandom, shuffle } from "@cards/core";
import { describe, expect, it } from "vitest";
import { type State, biriba, botInput } from "../src/index.ts";
import { playRandomGames } from "./helpers.ts";

/** Everything a player can't see, dealt out again: other hands (but what they were seen to take stays), the deck and the packets. */
function mixed(state: State, seat: number, random: (max: number) => number): State {
  const secret = state.hands.map((h, s) => (s === seat ? [] : h.length - state.known[s]!.length));
  const pool = shuffle(
    [...state.hands.flatMap((h, s) => {
      if (s === seat) return [];
      const rest = [...h];
      for (const c of state.known[s]!) rest.splice(rest.indexOf(c), 1);
      return rest;
    }), ...state.deck, ...state.packets.flat()],
    random,
  );
  const hands = state.hands.map((h, s) => (s === seat ? h : [...state.known[s]!, ...pool.splice(0, Number(secret[s]))]));
  const packets = state.packets.map((p) => pool.splice(0, p.length));
  return { ...state, hands, packets, deck: pool };
}

describe("what a player is sent", () => {
  it.each([4, 2])("does not depend in any way on hidden cards, with %i players", (seats) => {
    const random = seededRandom(7);
    let checked = 0;
    playRandomGames(3, seats, (state) => {
      if (state.phase === "handOver" || state.phase === "gameOver") return;
      for (let seat = 0; seat < seats; seat++) {
        const other = mixed(state, seat, random);
        // What the player to move has just drawn is theirs alone.
        if (state.turn !== seat) other.picked = [];
        if (JSON.stringify(biriba.viewFor(other, seat)) !== JSON.stringify(biriba.viewFor(state, seat))) throw new Error(`seat ${seat} can tell`);
        if (JSON.stringify(botInput(other, seat)) !== JSON.stringify(botInput(state, seat))) throw new Error(`a bot in seat ${seat} can tell`);
        checked++;
      }
    });
    expect(checked).toBeGreaterThan(1_000);
  });

  it("has no field for secrets", () => {
    const view = biriba.viewFor(biriba.create({ target: 3000, sets: true }, seededRandom(1), 4), 0);
    for (const key of ["deck", "hands", "packets", "known"]) expect(view).not.toHaveProperty(key);
  });

  it("shows the hands once the hand is over", () => {
    playRandomGames(1, 4, (state) => {
      if (state.phase === "handOver") expect(biriba.viewFor(state, 0).result!.left).toEqual(state.hands);
    });
  });
});
