import { type RandomInt, seededRandom } from "@cards/core";
import { type Action, type Card, DECK, type State, type Suit, agonia, isSuit, suitOf } from "../src/index.ts";

export const cards = (text: string) => (text ? (text.split(" ") as Card[]) : []);

/** A table in the middle of a round. Seat 0 moves. Cards that are not named lie under the pile, unless `deck` is given. */
export function table(hands: string[], top: Card, change: Partial<State> = {}): State {
  const dealt = hands.map(cards);
  const named = [...dealt.flat(), top];
  const rest = DECK.filter((c) => !named.includes(c));
  const deck = change.deck ?? rest;
  const under = rest.filter((c) => !deck.includes(c));
  return { ...agonia.create({}, seededRandom(1), hands.length), dealer: hands.length - 1, turn: 0, hands: dealt, pile: [...under, top], suit: suitOf(top), ...change, deck: [...deck] };
}

/** "7S" plays a card, "AS>H" an ace with a suit, "draw" and "pass" are themselves. */
export function toAction(text: string): Action {
  if (text === "draw" || text === "pass") return { type: text };
  const [card, suit] = text.split(">") as [Card, string | undefined];
  return isSuit(suit) ? { type: "play", card, suit: suit as Suit } : { type: "play", card };
}
export const attempt = (state: State, move: string, seat = state.turn) => agonia.apply(state, seat, toAction(move), seededRandom(1));
export function play(state: State, moves: string): State {
  for (const move of moves.split(" ")) {
    const next = attempt(state, move);
    if (!next.ok) throw new Error(`${move}: ${next.code}`);
    state = next.value;
  }
  return state;
}

/** Something legal, chosen at random. */
export function randomAction(state: State, random: RandomInt): Action {
  if (state.phase === "handOver") return { type: "nextHand" };
  const { cards: may, draw, pass } = agonia.viewFor(state, state.turn).legal!;
  const all: Action[] = [
    ...may.map((card): Action => (card[0] === "A" ? { type: "play", card, suit: "SHDC"[random(4)] as Suit } : { type: "play", card })),
    ...(draw === null ? [] : [{ type: "draw" } as const]),
    ...(pass ? [{ type: "pass" } as const] : []),
  ];
  return all[random(all.length)]!;
}

/** Plays whole games with random moves and shows every state on the way. */
export function playRandomGames(games: number, seats: number, look: (state: State) => void) {
  for (let seed = 1; seed <= games; seed++) {
    const random = seededRandom(seed);
    let state = agonia.create({}, random, seats);
    look(state);
    while (state.phase !== "gameOver") {
      const next = agonia.apply(state, state.turn, randomAction(state, random), random);
      if (!next.ok) throw new Error(next.code);
      state = next.value;
      look(state);
    }
  }
}
