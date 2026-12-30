import { seededRandom } from "@cards/core";
import { type Card, type State, king } from "../src/index.ts";

export const cards = (text: string) => (text ? (text.split(" ") as Card[]) : []);

/** Plays whole games with random legal moves and shows every state on the way. */
export function playRandomGames(games: number, look: (state: State) => void) {
  for (let seed = 1; seed <= games; seed++) {
    const random = seededRandom(seed);
    let state = king.create({}, random, 4);
    look(state);
    while (state.phase !== "gameOver") {
      const legal = king.viewFor(state, state.turn).legal;
      const action =
        state.phase === "handOver" ? ({ type: "nextHand" } as const)
        : legal?.phase === "trumps" ? ({ type: "trumps", suit: (["S", "H", "D", "C"] as const)[random(4)]! } as const)
        : legal?.phase === "playing" ? ({ type: "play", card: legal.cards[random(legal.cards.length)]! } as const)
        : null;
      const next = king.apply(state, state.turn, action!, random);
      if (!next.ok) throw new Error(next.code);
      state = next.value;
      look(state);
    }
  }
}
