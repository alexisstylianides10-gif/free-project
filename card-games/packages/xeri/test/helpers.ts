import { seededRandom } from "@cards/core";
import { type Card, DECK, type State, xeri } from "../src/index.ts";

export const cards = (text: string) => (text ? (text.split(" ") as Card[]) : []);

/** A table in the middle of a round. Cards that are not named were played and taken before. */
export function table(change: Partial<State> & { hands: Card[][]; pile: Card[] }): State {
  const named = [...change.hands.flat(), ...change.pile, ...(change.deck ?? [])];
  const gone = DECK.filter((c) => !named.includes(c));
  return { ...xeri.create({}, seededRandom(1), change.hands.length), dealer: change.hands.length - 1, turn: 0, deck: [], taken: [gone, []], lastTaker: 0, ...change };
}

export function play(state: State, moves: string): State {
  for (const card of cards(moves)) {
    const next = xeri.apply(state, state.turn, { type: "play", card }, seededRandom(1));
    if (!next.ok) throw new Error(`${card}: ${next.code}`);
    state = next.value;
  }
  return state;
}

/** Plays whole games with random cards and shows every state on the way. */
export function playRandomGames(games: number, seats: number, look: (state: State) => void) {
  for (let seed = 1; seed <= games; seed++) {
    const random = seededRandom(seed);
    let state = xeri.create({}, random, seats);
    look(state);
    while (state.phase !== "gameOver") {
      const hand = state.hands[state.turn]!;
      const next = xeri.apply(state, state.turn, state.phase === "handOver" ? { type: "nextHand" } : { type: "play", card: hand[random(hand.length)]! }, random);
      if (!next.ok) throw new Error(next.code);
      state = next.value;
      look(state);
    }
  }
}
