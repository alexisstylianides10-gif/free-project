import { seededRandom } from "@cards/core";
import { type Action, type Card, DECK, type Options, type Seat, type State, pilotta } from "../src/index.ts";

export const cards = (text: string) => (text === "" ? [] : text.split(" ")) as Card[];

export const defaults = (extra: Partial<Options> = {}): Options => {
  const parsed = pilotta.parseOptions(extra);
  if (!parsed.ok) throw new Error(parsed.code);
  return parsed.value;
};

export const newGame = (seed = 1, options: Partial<Options> = {}) =>
  pilotta.create(defaults(options), seededRandom(seed), 4);

/** Applies an action that must be legal. */
export function act(state: State, seat: number, action: Action, seed = 99): State {
  const result = pilotta.apply(state, seat, action, seededRandom(seed));
  if (!result.ok) throw new Error(`${result.code}: seat ${seat} ${JSON.stringify(action)}`);
  return result.value;
}

export function codeOf(state: State, seat: number, action: Action): string {
  const result = pilotta.apply(state, seat, action, seededRandom(99));
  return result.ok ? "ok" : result.code;
}

/** A game waiting for its first bid, with chosen hands. Seat 0 speaks first. */
export function withHands(hands: string[], options: Partial<Options> = {}): State {
  const parsed = hands.map(cards);
  if (new Set(parsed.flat()).size !== 32 || parsed.some((h) => h.length !== 8)) throw new Error("bad hands");
  return { ...newGame(1, options), dealer: 3, turn: 0, hands: parsed };
}

export const bid = (points: number, trump: "S" | "H" | "D" | "C" = "S"): Action => ({ type: "bid", points, trump });
export const pass: Action = { type: "pass" };
export const close: Action = { type: "close" };
export const reopen: Action = { type: "reopen" };
export const play = (card: string): Action => ({ type: "play", card: card as Card });

/** Each call is made by whoever's turn it is. */
export const calls = (state: State, ...actions: Action[]) => actions.reduce((s, a) => act(s, s.turn, a), state);

/** Plays cards in turn order. */
export const playAll = (state: State, text: string) => calls(state, ...cards(text).map((card): Action => ({ type: "play", card })));

/** Picks a random legal action for the player whose turn it is. */
export function randomAction(state: State, random: (max: number) => number): { seat: Seat; action: Action } {
  if (state.phase === "handOver") return { seat: random(4) as Seat, action: { type: "nextHand" } };
  const seat = state.turn;
  const legal = pilotta.viewFor(state, seat).legal!;
  if (legal.phase === "bidding") {
    if (legal.canClose && random(5) === 0) return { seat, action: close };
    if (legal.minBid && legal.minBid < 200 && random(3) === 0) {
      return { seat, action: { type: "bid", points: legal.minBid, trump: "SHDC"[random(4)] as "S" } };
    }
    return { seat, action: pass };
  }
  if (legal.phase === "closed") return { seat, action: random(2) ? pass : reopen };
  if (legal.declarations.length > 0 && random(4) > 0) {
    return { seat, action: { type: "declare", picks: legal.declarations.map((_, i) => i) } };
  }
  return { seat, action: { type: "play", card: legal.cards[random(legal.cards.length)]! } };
}

/** Plays random legal games, calling `visit` on every state along the way. */
export function playRandomGames(count: number, visit: (state: State) => void, options: Partial<Options> = {}) {
  for (let seed = 1; seed <= count; seed++) {
    const random = seededRandom(seed);
    let state = pilotta.create(defaults({ target: 151, ...options }), random, 4);
    visit(state);
    for (let steps = 0; state.phase !== "gameOver"; steps++) {
      if (steps > 20_000) throw new Error("game does not end");
      const { seat, action } = randomAction(state, random);
      const result = pilotta.apply(state, seat, action, random);
      if (!result.ok) throw new Error(`offered as legal but refused: ${result.code}`);
      state = result.value;
      visit(state);
    }
  }
}

export { DECK };
