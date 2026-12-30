import { type GameModule, type RandomInt, type Result, shuffle } from "@cards/core";
import { decide } from "./bot/decide.ts";
import { type Hint, explain } from "./bot/explain.ts";
import { type Card, DECK, JOKER, type Suit, isCard, suitOf, without } from "./cards.ts";
import type { Group, Lay } from "./groups.ts";
import { OPTION_VALUES, type Options, type TeamScore, scoreTeam } from "./scoring.ts";
import { type LayError, type Position, canDiscard, lay, takePile } from "./turn.ts";

export const HAND = 11;
/** Turns each player still gets once there is nothing left to draw. */
export const LATE_TURNS = 3;
/** How much of what just happened a view tells. */
const LOG = 16;

export type Team = 0 | 1;
export const teamOf = (seat: number) => (seat % 2) as Team;

export type Action =
  | { type: "draw" }
  /** Takes the whole discard pile. */
  | { type: "take" }
  | ({ type: "lay" } & Lay)
  | { type: "discard"; card: Card }
  /** Only when there is nothing left to draw. */
  | { type: "pass" }
  | { type: "nextHand" };

export type ErrorCode = LayError | "notYourTurn" | "wrongPhase" | "nothingToDraw" | "cannotTake" | "cannotPass" | "cannotDiscard";

export type Phase = "draw" | "play" | "handOver" | "gameOver";

/** What everybody at the table saw. */
export type Event =
  | { seat: number; type: "draw" }
  | { seat: number; type: "take"; count: number }
  | { seat: number; type: "lay"; at: number; cards: Card[]; isNew: boolean }
  | { seat: number; type: "biribaki" }
  | { seat: number; type: "discard"; card: Card }
  | { seat: number; type: "pass" };

interface Biribaki {
  seat: number;
  /** Taken with a discard, and its player has had no turn since. */
  fresh: boolean;
}

export interface HandResult {
  closer: number | null;
  sheet: [TeamScore, TeamScore];
  /** What was left in each hand. */
  left: Card[][];
}

/** Secret: holds every hand. Send players `viewFor` instead. */
export interface State {
  version: number;
  options: Options;
  phase: Phase;
  dealer: number;
  deal: number;
  turn: number;
  hands: Card[][];
  deck: Card[];
  packets: Card[][];
  pile: Card[];
  /** The card that was turned over. */
  turned: Card;
  groups: [Group[], Group[]];
  biribaki: [Biribaki | null, Biribaki | null];
  mustUse: Card[];
  barred: Card | null;
  /** The cards the player to move has just picked up. Only for their own eyes. */
  picked: Card[];
  /** Cards each player holds that everyone saw them take from the pile. */
  known: Card[][];
  /** Turns begun in this hand. */
  turns: number;
  /** Turns begun with nothing left to draw. */
  late: number;
  /** Passes in a row. */
  passes: number;
  events: Event[];
  /** Counts all events of this hand, so that a screen knows which ones are new. */
  eventCount: number;
  results: HandResult[];
  scores: [number, number];
  winner: Team | null;
}

export type Legal =
  | { phase: "draw"; draw: boolean; take: boolean; pass: boolean }
  /** `mustUse` and `barred` are as in Position. */
  | { phase: "play"; discard: boolean; mustUse: Card[]; barred: Card | null };

export interface View {
  version: number;
  options: Options;
  phase: Phase;
  seat: number;
  dealer: number;
  deal: number;
  turn: number;
  hand: Card[];
  handSizes: number[];
  /** Cards I have just picked up. */
  picked: Card[];
  deckLeft: number;
  /** Everyone may look through it. The last one is on top. */
  pile: Card[];
  turned: Card;
  kozi: Suit | null;
  groups: [Group[], Group[]];
  /** Who took the biribaki of each team. */
  biribaki: [number | null, number | null];
  /** Turns left in this hand once there is nothing to draw. Null before that. */
  turnsLeft: number | null;
  events: Event[];
  eventCount: number;
  legal: Legal | null;
  result: HandResult | null;
  sheet: Pick<HandResult, "closer" | "sheet">[];
  scores: [number, number];
  winner: Team | null;
}

const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
const fail = <C extends string>(code: C): Result<never, C> => ({ ok: false, code });

export const koziOf = (turned: Card): Suit | null => (turned === JOKER ? null : suitOf(turned));

function dealHand(dealer: number, seats: number, random: RandomInt) {
  const deck = shuffle(DECK, random);
  const hands = Array.from({ length: seats }, () => deck.splice(0, HAND));
  const packets = [deck.splice(0, HAND), deck.splice(0, HAND)];
  const turned = deck.pop()!;
  return {
    phase: "draw" as const,
    dealer,
    turn: (dealer + 1) % seats,
    hands,
    deck,
    packets,
    pile: [turned],
    turned,
    groups: [[], []] as [Group[], Group[]],
    biribaki: [null, null] as [null, null],
    mustUse: [],
    barred: null,
    picked: [],
    known: hands.map(() => []),
    turns: 0,
    late: 0,
    passes: 0,
    events: [],
    eventCount: 0,
  };
}

function log(state: State, event: Event) {
  state.events.push(event);
  if (state.events.length > LOG) state.events.shift();
  state.eventCount++;
}

/** With two players a pile can only be taken to put one of its cards down. */
const pileMustBeUsed = (seats: number) => seats === 2;

const positionOf = (state: State, seat: number): Position => ({
  hand: state.hands[seat]!,
  groups: state.groups[teamOf(seat)],
  sets: state.options.sets,
  hasBiribaki: state.biribaki[teamOf(seat)] !== null,
  mustUse: state.mustUse,
  barred: state.barred,
});

/** The same as the engine knows it, from what a player is sent. */
export const positionIn = (view: View): Position => ({
  hand: view.hand,
  groups: view.groups[teamOf(view.seat)],
  sets: view.options.sets,
  hasBiribaki: view.biribaki[teamOf(view.seat)] !== null,
  mustUse: view.legal?.phase === "play" ? view.legal.mustUse : [],
  barred: view.legal?.phase === "play" ? view.legal.barred : null,
});

/** The position after taking the pile that lies there. Null if it can't be taken. */
export const afterTaking = (view: View) => takePile(positionIn(view), view.pile, pileMustBeUsed(view.handSizes.length));

function finishHand(state: State, closer: number | null) {
  const sheet = ([0, 1] as const).map((team) => {
    const biribaki = state.biribaki[team];
    return scoreTeam({
      groups: state.groups[team],
      kozi: koziOf(state.turned),
      left: state.hands.flatMap((h, seat) => (teamOf(seat) === team && !(biribaki?.fresh && biribaki.seat === seat) ? h : [])),
      closed: closer !== null && teamOf(closer) === team,
      usedBiribaki: biribaki !== null && !biribaki.fresh,
    });
  }) as [TeamScore, TeamScore];
  state.results.push({ closer, sheet, left: state.hands });
  state.scores = [state.scores[0] + sheet[0].total, state.scores[1] + sheet[1].total];
  const [a, b] = state.scores;
  state.winner = Math.max(a, b) > state.options.target && a !== b ? (a > b ? 0 : 1) : null;
  state.phase = state.winner === null ? "handOver" : "gameOver";
  Object.assign(state, { mustUse: [], barred: null, picked: [] });
}

function endTurn(state: State) {
  const seats = state.hands.length;
  Object.assign(state, { phase: "draw", mustUse: [], barred: null, picked: [] });
  if (state.deck.length === 0 && (state.passes === seats || state.late === LATE_TURNS * seats)) return finishHand(state, null);
  state.turn = (state.turn + 1) % seats;
  state.turns++;
  if (state.deck.length === 0) state.late++;
  const biribaki = state.biribaki[teamOf(state.turn)];
  if (biribaki?.seat === state.turn) biribaki.fresh = false;
}

function pickUpBiribaki(state: State, seat: number, fresh: boolean) {
  state.hands[seat] = state.packets.pop()!;
  state.biribaki[teamOf(seat)] = { seat, fresh };
  state.known[seat] = [];
  log(state, { seat, type: "biribaki" });
}

/** Cards that leave a hand in the open are no longer in it. Of two copies, the one that was seen goes first. */
function forget(state: State, seat: number, cards: readonly Card[]) {
  for (const card of cards) state.known[seat] = without(state.known[seat]!, [card]) ?? state.known[seat]!;
}

function legalFor(state: State, seat: number): Legal | null {
  if (state.turn !== seat) return null;
  if (state.phase === "draw") {
    return {
      phase: "draw",
      draw: state.deck.length > 0,
      take: takePile(positionOf(state, seat), state.pile, pileMustBeUsed(state.hands.length)) !== null,
      pass: state.deck.length === 0,
    };
  }
  if (state.phase !== "play") return null;
  return {
    phase: "play",
    discard: state.mustUse.length === 0 && canDiscard(positionOf(state, seat)),
    mustUse: state.mustUse,
    barred: state.barred,
  };
}

/** Changes `state`, which `apply` has already copied. */
function perform(state: State, seat: number, action: Action, random: RandomInt): ErrorCode | null {
  if (action.type === "nextHand") {
    if (state.phase !== "handOver") return "wrongPhase";
    const seats = state.hands.length;
    Object.assign(state, dealHand((state.dealer + 1) % seats, seats, random), { deal: state.deal + 1 });
    return null;
  }
  const drawing = action.type === "draw" || action.type === "take" || action.type === "pass";
  if (state.phase !== (drawing ? "draw" : "play")) return "wrongPhase";
  if (state.turn !== seat) return "notYourTurn";
  const team = teamOf(seat);

  switch (action.type) {
    case "draw": {
      const card = state.deck.pop();
      if (!card) return "nothingToDraw";
      state.hands[seat]!.push(card);
      state.picked = [card];
      state.phase = "play";
      state.passes = 0;
      log(state, { seat, type: "draw" });
      return null;
    }

    case "take": {
      const next = takePile(positionOf(state, seat), state.pile, pileMustBeUsed(state.hands.length));
      if (!next) return "cannotTake";
      log(state, { seat, type: "take", count: state.pile.length });
      state.known[seat]!.push(...state.pile);
      Object.assign(state, { picked: state.pile, pile: [], barred: next.barred, mustUse: next.mustUse, phase: "play", passes: 0 });
      state.hands[seat] = next.hand;
      return null;
    }

    case "pass":
      if (state.deck.length > 0) return "cannotPass";
      state.passes++;
      log(state, { seat, type: "pass" });
      endTurn(state);
      return null;

    case "lay": {
      const next = lay(positionOf(state, seat), action);
      if (!next.ok) return next.code;
      const { hand, groups, mustUse, emptied, at } = next.value;
      state.hands[seat] = hand;
      state.groups[team] = groups;
      state.mustUse = mustUse;
      state.picked = state.picked.filter((c) => hand.includes(c));
      forget(state, seat, action.cards);
      log(state, { seat, type: "lay", at, cards: action.cards, isNew: action.to === null });
      if (emptied) pickUpBiribaki(state, seat, false);
      return null;
    }

    case "discard": {
      const position = positionOf(state, seat);
      const hand = without(position.hand, [action.card]);
      if (!hand) return "cardNotInHand";
      if (position.mustUse.length > 0) return "useThePile";
      if (action.card === position.barred || !canDiscard(position)) return "cannotDiscard";
      state.hands[seat] = hand;
      state.pile.push(action.card);
      forget(state, seat, [action.card]);
      log(state, { seat, type: "discard", card: action.card });
      if (hand.length === 0) {
        if (position.hasBiribaki) {
          finishHand(state, seat);
          return null;
        }
        pickUpBiribaki(state, seat, true);
      }
      endTurn(state);
      return null;
    }
  }
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

export const biriba: GameModule<State, Action, View, Options, Hint, never> = {
  id: "biriba",
  seats: [4, 2],
  teamOf,

  parseOptions(input) {
    const given = input === undefined ? {} : input;
    if (!isRecord(given)) return fail("badOptions");
    if (Object.keys(given).some((key) => !Object.hasOwn(OPTION_VALUES, key))) return fail("badOptions");
    const options: Record<string, unknown> = {};
    for (const [key, values] of Object.entries(OPTION_VALUES)) {
      const value = given[key] ?? values[0];
      if (!(values as readonly unknown[]).includes(value)) return fail("badOptions");
      options[key] = value;
    }
    return ok(options as unknown as Options);
  },

  // Builds a new object each time, so that unexpected fields are never stored
  // or passed on to other players.
  parseAction(input) {
    if (!isRecord(input)) return fail("badAction");
    const { type } = input;
    if (type === "draw" || type === "take" || type === "pass" || type === "nextHand") return ok({ type });
    if (type === "discard" && isCard(input.card)) return ok({ type, card: input.card });
    if (type === "lay") {
      const { to, cards, low } = input;
      const place = (x: unknown, max: number) => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= max;
      if (!Array.isArray(cards) || cards.length === 0 || cards.length > 13 || !cards.every(isCard)) return fail("badAction");
      if ((to !== null && !place(to, 40)) || (low !== undefined && !place(low, 14))) return fail("badAction");
      return ok({ type, to: to as number | null, cards: [...cards], ...(low === undefined ? {} : { low: low as number }) });
    }
    return fail("badAction");
  },

  create(options, random, seats) {
    return { version: 0, options, deal: 1, ...dealHand(random(seats), seats, random), results: [], scores: [0, 0], winner: null };
  },

  apply(state, seat, action, random) {
    // Finished hands never change, so they are shared instead of copied.
    const next = { ...structuredClone({ ...state, results: [] }), results: [...state.results] };
    const error = perform(next, seat, action, random);
    if (error) return fail(error);
    next.version++;
    return ok(next);
  },

  // Lists every field by hand. Do not spread `state` here: a field added to it
  // later would reach every player.
  viewFor(state, seat) {
    const over = state.phase === "handOver" || state.phase === "gameOver";
    return structuredClone({
      version: state.version,
      options: state.options,
      phase: state.phase,
      seat,
      dealer: state.dealer,
      deal: state.deal,
      turn: state.turn,
      hand: state.hands[seat]!,
      handSizes: state.hands.map((h) => h.length),
      picked: state.turn === seat ? state.picked : [],
      deckLeft: state.deck.length,
      pile: state.pile,
      turned: state.turned,
      kozi: koziOf(state.turned),
      groups: state.groups,
      biribaki: [state.biribaki[0]?.seat ?? null, state.biribaki[1]?.seat ?? null] as [number | null, number | null],
      turnsLeft: state.deck.length > 0 || over ? null : LATE_TURNS * state.hands.length - state.late + 1,
      events: state.events,
      eventCount: state.eventCount,
      legal: legalFor(state, seat),
      result: over ? state.results.at(-1)! : null,
      sheet: state.results.map(({ closer, sheet }) => ({ closer, sheet })),
      scores: state.scores,
      winner: state.winner,
    });
  },

  outcome({ winner, scores, hands }) {
    if (winner === null) return null;
    const teams = hands.map((_, seat) => teamOf(seat));
    return { places: teams.map((team) => (team === winner ? 1 : 2)), scores: teams.map((team) => scores[team]) };
  },

  toAct: (state) => (state.phase === "handOver" || state.phase === "gameOver" ? null : state.turn),

  turnId: ({ deal, turns }) => deal * 1000 + turns,

  // Long enough to see what was put down, taken or thrown.
  pause(state) {
    const last = state.events.at(-1);
    if (last?.type === "lay" || last?.type === "biribaki") return 1100;
    return last?.type === "take" ? 1000 : last?.type === "draw" ? 600 : 750;
  },

  botAction: (state, seat, level, random) => decide(botInput(state, seat), level, random),

  hint: (state, seat, random) => explain(botInput(state, seat), random),

  // Going through a finished hand comes with the learning phase.
  review: () => null,
};

/** The only place where secret state is turned into something a bot can read. */
export const botInput = (state: State, seat: number) => ({ view: biriba.viewFor(state, seat), known: structuredClone(state.known) });
export type BotInput = ReturnType<typeof botInput>;
