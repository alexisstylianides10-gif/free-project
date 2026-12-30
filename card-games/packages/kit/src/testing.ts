import { type RandomInt, seededRandom, shuffle } from "@cards/core";
import { UNKNOWN } from "./cards.ts";
import { type BaseState, type Module, type Rules, hide, imagine, isOver } from "./game.ts";

// Checks that every game has to pass. Each throws when something is wrong.

/** Plays whole games with random moves and shows every state on the way. */
export function playRandom<S extends BaseState<O>, A extends { type: string }, V extends object, O>(game: Module<S, A, V, O>, options: O, seats: number, seed: number, look: (state: S) => void, limit = 40_000): S {
  const random = seededRandom(seed);
  let state = game.create(options, random, seats);
  look(state);
  for (let i = 0; state.phase !== "gameOver"; i++) {
    if (i > limit) throw new Error("the game does not end");
    let action: A | { type: "nextHand" } = { type: "nextHand" };
    if (!isOver(state)) {
      const moves = game.rules.legal(state);
      if (moves.length === 0) throw new Error(`no move in ${state.phase}`);
      // Half of the moves are sensible, so that hands come to an end in every game.
      action = random(2) ? game.rules.simple(hide(game.rules, state, state.turn).state, random) : moves[random(moves.length)]!;
    }
    const parsed = game.parseAction(JSON.parse(JSON.stringify(action)));
    if (!parsed.ok) throw new Error(`does not parse: ${JSON.stringify(action)}`);
    const before = JSON.stringify(state);
    const next = game.apply(state, state.turn, parsed.value, random);
    if (!next.ok) throw new Error(`${next.code}: ${JSON.stringify(action)}`);
    if (JSON.stringify(state) !== before) throw new Error("apply changed the state it was given");
    state = next.value;
    look(state);
  }
  return state;
}

/** Deals the cards that `seat` cannot see again. Nothing that seat is sent, or a bot there uses, may change. */
export function checkSecrecy<S extends BaseState<O>, A extends { type: string }, V extends object, O>(game: Module<S, A, V, O>, state: S, random: RandomInt) {
  for (let seat = 0; seat < state.seats; seat++) {
    const known = hide(game.rules, state, seat);
    const free: Rules<S, A, V, O> = { ...game.rules, hidden: (s, who) => game.rules.hidden(s, who).map(({ no: _, ...slot }) => slot) };
    const other = imagine(free, { ...known, pool: shuffle(known.pool, random) }, seat, random);
    if (JSON.stringify(game.viewFor(other, seat)) !== JSON.stringify(game.viewFor(state, seat))) throw new Error(`seat ${seat} can tell in ${state.phase}`);
    if (JSON.stringify(hide(game.rules, other, seat)) !== JSON.stringify(known)) throw new Error(`a bot in seat ${seat} can tell in ${state.phase}`);
    if (JSON.stringify(game.viewFor(state, seat)).includes(UNKNOWN)) throw new Error("a hidden card in a view");
    // What is said about suits that a player lacks must be true.
    for (const { cards, known: sure = [], no = [] } of game.rules.hidden(state, seat)) {
      if (cards.some((c) => no.some((s) => c[1] === s))) throw new Error("wrong about a suit");
      if (sure.some((c) => !cards.includes(c))) throw new Error("wrong about a known card");
    }
  }
}

/** One game with a bot of the first level against others of the second. Returns the place of the first. */
export function botGame<S extends BaseState<O>, A extends { type: string }, V extends object, O>(game: Module<S, A, V, O>, options: O, seats: number, levels: [string, string], seed: number, time?: { most: number; all: number; moves: number }) {
  const random = seededRandom(seed);
  const side = game.teamOf(seed % seats, seats);
  let state = game.create(options, random, seats);
  while (state.phase !== "gameOver") {
    const seat = game.toAct(state);
    const start = performance.now();
    const mine = seat !== null && game.teamOf(seat, seats) === side;
    const action = seat === null ? ({ type: "nextHand" } as const) : game.botAction(state, seat, (mine ? levels[0] : levels[1]) as "easy", random)!;
    if (time && mine) {
      const spent = performance.now() - start;
      time.most = Math.max(time.most, spent);
      time.all += spent;
      time.moves++;
    }
    const next = game.apply(state, seat ?? 0, action, random);
    if (!next.ok) throw new Error(`${next.code}: ${JSON.stringify(action)}`);
    state = next.value;
  }
  return { place: game.outcome(state)!.places[state.hands.findIndex((_, s) => game.teamOf(s, seats) === side)]!, hands: state.results.length };
}
