import { type GameModule, type RandomInt, type Result, shuffle } from "@cards/core";
import { decide } from "./bot/decide.ts";
import type { BotInput } from "./bot/imagine.ts";
import { type Hint, judge } from "./coach/explain.ts";
import { type Review, reviewHand } from "./coach/review.ts";
import { type Card, DECK, type Suit, cardPoints, isCard, isSuit, rankOf, suitOf } from "./cards.ts";
import { type Declaration, declarationPoints, declarationWinner, findDeclarations } from "./declarations.ts";
import { type Play, type Seat, type Team, legalCards, nextSeat, teamOf, trickWinner } from "./play.ts";
import { type HandScore, type Multiplier, OPTION_VALUES, type Options, gameWinner, scoreHand } from "./scoring.ts";

export const MIN_BID = 80;
export const MAX_BID = 820;

export type Action =
  | { type: "bid"; points: number; trump: Suit }
  | { type: "pass" }
  | { type: "close" }
  | { type: "reopen" }
  /** Positions in the list of declarations the player was offered. */
  | { type: "declare"; picks: number[] }
  | { type: "play"; card: Card }
  | { type: "nextHand" };

export type ErrorCode =
  | "notYourTurn"
  | "wrongPhase"
  | "bidTooLow"
  | "bidInvalid"
  | "cannotClose"
  | "cannotDeclare"
  | "cardNotInHand"
  | "cardNotAllowed";

export type Phase =
  | "bidding"
  /** The game was closed; the bidders may reopen it. */
  | "closed"
  | "playing"
  | "handOver"
  | "gameOver";

export interface Call {
  seat: Seat;
  action: Extract<Action, { type: "bid" | "pass" | "close" | "reopen" }>;
}

export interface Contract {
  seat: Seat;
  points: number;
  trump: Suit;
  multiplier: Multiplier;
}

export interface HandResult extends HandScore {
  contract: Contract;
  tricks: Play[][];
  trickPoints: [number, number];
  /** What a review needs to go through the hand again. All of it is public by now. */
  dealer: Seat;
  calls: Call[];
  announced: Declaration[][];
}

/** Secret: holds every hand. Send players `viewFor` instead. */
export interface State {
  version: number;
  options: Options;
  phase: Phase;
  dealer: Seat;
  /** Counts deals, including ones thrown in because everybody passed. */
  deal: number;
  turn: Seat;
  hands: Card[][];
  calls: Call[];
  contract: Contract | null;
  tricks: Play[][];
  trick: Play[];
  /** What each seat announced in the first trick. */
  announced: Declaration[][];
  /** Who was dealt the K and Q of trumps. */
  pilottaSeat: Seat | null;
  results: HandResult[];
  scores: [number, number];
  winner: Team | null;
}

export type Legal =
  | { phase: "bidding"; minBid: number | null; canClose: boolean }
  | { phase: "closed" }
  | { phase: "playing"; cards: Card[]; declarations: Declaration[] };

export interface View {
  version: number;
  options: Options;
  phase: Phase;
  seat: Seat;
  dealer: Seat;
  deal: number;
  turn: Seat;
  hand: Card[];
  handSizes: number[];
  calls: Call[];
  contract: Contract | null;
  trick: Play[];
  /** Older tricks are not sent: at the table you may not look back at them. */
  lastTrick: Play[] | null;
  tricksWon: [number, number];
  /** Points each seat announced. The cards behind them stay hidden. */
  announced: number[][];
  /** The winning team's cards, shown from the second trick on. */
  shown: { seat: Seat; declaration: Declaration }[];
  /** Appears once the first of the two cards is played. */
  pilotta: { seat: Seat; said: "pilotta" | "rePilotta" } | null;
  /** What you may do now. Null when it is not your turn. */
  legal: Legal | null;
  /** The hand that just ended, with every trick. Null while a hand is on. */
  result: HandResult | null;
  /** The score sheet: one line for each finished hand. */
  sheet: Pick<HandResult, "contract" | "made" | "capot" | "sheet">[];
  scores: [number, number];
  winner: Team | null;
}

const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
const fail = <C extends string>(code: C): Result<never, C> => ({ ok: false, code });

function dealHand(dealer: Seat, random: RandomInt) {
  // The 3-2-3 order of a physical deal does not change the odds after a fair
  // shuffle, but it is kept so that the deal can be animated as it happens.
  const deck = shuffle(DECK, random);
  const hands: Card[][] = [[], [], [], []];
  for (const size of [3, 2, 3]) {
    let seat = dealer;
    for (let i = 0; i < 4; i++) {
      seat = nextSeat(seat);
      hands[seat]!.push(...deck.splice(0, size));
    }
  }
  return {
    phase: "bidding" as const,
    dealer,
    turn: nextSeat(dealer),
    hands,
    calls: [],
    contract: null,
    tricks: [],
    trick: [],
    announced: [[], [], [], []],
    pilottaSeat: null,
  };
}

function startPlay(state: State) {
  const { trump } = state.contract!;
  const holder = state.hands.findIndex((h) => h.includes(`K${trump}`) && h.includes(`Q${trump}`));
  state.phase = "playing";
  state.turn = nextSeat(state.dealer);
  state.pilottaSeat = holder === -1 ? null : (holder as Seat);
}

const count = (tricks: Play[][], trump: Suit) => {
  const won: [number, number] = [0, 0];
  const points: [number, number] = [0, 0];
  let trumpJack: Team = 0;
  tricks.forEach((plays, i) => {
    const team = teamOf(trickWinner(plays, trump));
    won[team]++;
    points[team] += plays.reduce((sum, p) => sum + cardPoints(p.card, trump), i === 7 ? 10 : 0);
    if (plays.some((p) => p.card === `J${trump}`)) trumpJack = team;
  });
  return { won, points, trumpJack };
};

const teamDeclarations = (state: State): [Declaration[], Declaration[]] => [
  [...state.announced[0]!, ...state.announced[2]!],
  [...state.announced[1]!, ...state.announced[3]!],
];

function finishHand(state: State) {
  const contract = state.contract!;
  const { won, points, trumpJack } = count(state.tricks, contract.trump);
  const byTeam = teamDeclarations(state);
  const winner = declarationWinner(byTeam, contract.trump);
  const score = scoreHand(
    {
      bidders: teamOf(contract.seat),
      bid: contract.points,
      multiplier: contract.multiplier,
      trickPoints: points,
      tricksWon: won,
      declarations: [winner === 0 ? declarationPoints(byTeam[0]) : 0, winner === 1 ? declarationPoints(byTeam[1]) : 0],
      pilotta: state.pilottaSeat === null ? null : teamOf(state.pilottaSeat),
      trumpJack,
    },
    state.options,
  );
  const { tricks, dealer, calls, announced } = state;
  state.results.push({ ...score, contract, tricks, trickPoints: points, dealer, calls, announced });
  state.scores = [state.scores[0] + score.sheet[0].total, state.scores[1] + score.sheet[1].total];
  state.winner = score.winsGame ?? gameWinner(state.scores, state.options.target);
  state.phase = state.winner === null ? "handOver" : "gameOver";
}

function lastBid(state: State) {
  return state.contract?.points ?? MIN_BID - 10;
}

function legalFor(state: State, seat: Seat): Legal | null {
  if (state.turn !== seat) return null;
  switch (state.phase) {
    case "bidding":
      return {
        phase: "bidding",
        minBid: lastBid(state) < MAX_BID ? lastBid(state) + 10 : null,
        canClose: state.contract !== null && teamOf(state.contract.seat) !== teamOf(seat),
      };
    case "closed":
      return { phase: "closed" };
    case "playing": {
      const hand = state.hands[seat]!;
      const mayDeclare = state.tricks.length === 0 && state.announced[seat]!.length === 0;
      return {
        phase: "playing",
        cards: legalCards(hand, state.trick, state.contract!.trump),
        declarations: mayDeclare ? findDeclarations(hand) : [],
      };
    }
    default:
      return null;
  }
}

/** Changes `state`, which `apply` has already copied. */
function perform(state: State, seat: Seat, action: Action, random: RandomInt): ErrorCode | null {
  if (action.type === "nextHand") {
    if (state.phase !== "handOver") return "wrongPhase";
    Object.assign(state, dealHand(nextSeat(state.dealer), random), { deal: state.deal + 1 });
    return null;
  }

  const phases: Record<typeof action.type, Phase[]> = {
    bid: ["bidding"],
    pass: ["bidding", "closed"],
    close: ["bidding"],
    reopen: ["closed"],
    declare: ["playing"],
    play: ["playing"],
  };
  if (!phases[action.type].includes(state.phase)) return "wrongPhase";
  const legal = legalFor(state, seat);
  if (!legal) return "notYourTurn";

  switch (action.type) {
    case "bid":
      if (action.points % 10 !== 0 || action.points < MIN_BID || action.points > MAX_BID) return "bidInvalid";
      if (action.points <= lastBid(state)) return "bidTooLow";
      state.contract = { seat, points: action.points, trump: action.trump, multiplier: 1 };
      state.calls.push({ seat, action });
      state.turn = nextSeat(seat);
      return null;

    case "close":
      if (legal.phase !== "bidding" || !legal.canClose) return "cannotClose";
      state.contract!.multiplier = 2;
      state.calls.push({ seat, action });
      state.phase = "closed";
      state.turn = state.contract!.seat;
      return null;

    case "reopen":
      state.contract!.multiplier = 4;
      state.calls.push({ seat, action });
      startPlay(state);
      return null;

    case "pass": {
      state.calls.push({ seat, action });
      if (state.phase === "closed") {
        // The bidder answers first, then their partner.
        if (seat === state.contract!.seat) state.turn = nextSeat(nextSeat(seat));
        else startPlay(state);
        return null;
      }
      state.turn = nextSeat(seat);
      if (state.contract && state.turn === state.contract.seat) startPlay(state);
      else if (!state.contract && state.calls.length === 4) {
        Object.assign(state, dealHand(nextSeat(state.dealer), random), { deal: state.deal + 1 });
      }
      return null;
    }

    case "declare": {
      const offered = legal.phase === "playing" ? legal.declarations : [];
      const picks = new Set(action.picks);
      if (picks.size === 0 || picks.size !== action.picks.length || action.picks.some((i) => !offered[i])) {
        return "cannotDeclare";
      }
      state.announced[seat] = offered.filter((_, i) => picks.has(i));
      return null;
    }

    case "play": {
      const hand = state.hands[seat]!;
      if (!hand.includes(action.card)) return "cardNotInHand";
      if (legal.phase !== "playing" || !legal.cards.includes(action.card)) return "cardNotAllowed";
      state.hands[seat] = hand.filter((c) => c !== action.card);
      state.trick.push({ seat, card: action.card });
      if (state.trick.length < 4) {
        state.turn = nextSeat(seat);
        return null;
      }
      state.turn = trickWinner(state.trick, state.contract!.trump);
      state.tricks.push(state.trick);
      state.trick = [];
      if (state.tricks.length === 8) finishHand(state);
      return null;
    }
  }
}

function pilottaView(state: State): View["pilotta"] {
  if (state.pilottaSeat === null) return null;
  const seat = state.pilottaSeat;
  const { trump } = state.contract!;
  const played = [...state.tricks.flat(), ...state.trick].filter(
    ({ card }) => suitOf(card) === trump && "KQ".includes(rankOf(card)),
  ).length;
  return played === 0 ? null : { seat, said: played === 1 ? "pilotta" : "rePilotta" };
}

function shownDeclarations(state: State): View["shown"] {
  if (state.tricks.length === 0) return [];
  const winner = declarationWinner(teamDeclarations(state), state.contract!.trump);
  return state.announced.flatMap((list, i) =>
    teamOf(i as Seat) === winner ? list.map((declaration) => ({ seat: i as Seat, declaration })) : [],
  );
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

export const pilotta: GameModule<State, Action, View, Options, Hint, Review> = {
  id: "pilotta",
  seats: [4],
  teamOf: (seat) => teamOf(seat as Seat),

  parseOptions(input) {
    const given = input === undefined ? {} : input;
    if (!isRecord(given)) return fail("badOptions");
    const options: Record<string, unknown> = {};
    for (const [key, values] of Object.entries(OPTION_VALUES)) {
      const value = given[key] ?? values[0];
      if (!(values as readonly unknown[]).includes(value)) return fail("badOptions");
      options[key] = value;
    }
    if (Object.keys(given).some((key) => !Object.hasOwn(OPTION_VALUES, key))) return fail("badOptions");
    return ok(options as unknown as Options);
  },

  // Builds a new object each time, so that unexpected fields are never stored
  // or passed on to other players.
  parseAction(input) {
    if (!isRecord(input)) return fail("badAction");
    const { type } = input;
    if (type === "pass" || type === "close" || type === "reopen" || type === "nextHand") return ok({ type });
    if (type === "bid" && Number.isInteger(input.points) && isSuit(input.trump)) {
      return ok({ type, points: input.points as number, trump: input.trump });
    }
    if (type === "play" && isCard(input.card)) return ok({ type, card: input.card });
    if (type === "declare" && Array.isArray(input.picks) && input.picks.length <= 8 && input.picks.every(Number.isInteger)) {
      return ok({ type, picks: [...input.picks] });
    }
    return fail("badAction");
  },

  create(options, random) {
    return {
      version: 0,
      options,
      deal: 1,
      ...dealHand(random(4) as Seat, random),
      results: [],
      scores: [0, 0],
      winner: null,
    };
  },

  apply(state, seat, action, random) {
    // Finished hands never change, so they are shared instead of copied.
    const next = { ...structuredClone({ ...state, results: [] }), results: [...state.results] };
    const error = perform(next, seat as Seat, action, random);
    if (error) return fail(error);
    next.version++;
    return ok(next);
  },

  // Lists every field by hand. Do not spread `state` here: a field added to it
  // later would reach every player.
  viewFor(state, seat) {
    return structuredClone({
      version: state.version,
      options: state.options,
      phase: state.phase,
      seat: seat as Seat,
      dealer: state.dealer,
      deal: state.deal,
      turn: state.turn,
      hand: state.hands[seat]!,
      handSizes: state.hands.map((h) => h.length),
      calls: state.calls,
      contract: state.contract,
      trick: state.trick,
      lastTrick: state.tricks.at(-1) ?? null,
      tricksWon: state.contract ? count(state.tricks, state.contract.trump).won : [0, 0],
      announced: state.announced.map((list) => list.map((d) => d.points)),
      shown: shownDeclarations(state),
      pilotta: pilottaView(state),
      legal: legalFor(state, seat as Seat),
      result: state.phase === "handOver" || state.phase === "gameOver" ? state.results.at(-1)! : null,
      sheet: state.results.map(({ contract, made, capot, sheet }) => ({ contract, made, capot, sheet })),
      scores: state.scores,
      winner: state.winner,
    });
  },

  outcome({ winner, scores }) {
    if (winner === null) return null;
    const teams = ([0, 1, 2, 3] as const).map(teamOf);
    return { places: teams.map((team) => (team === winner ? 1 : 2)), scores: teams.map((team) => scores[team]) };
  },

  toAct: (state) => (state.phase === "handOver" || state.phase === "gameOver" ? null : state.turn),

  // A declaration and the card after it are one turn.
  turnId: ({ deal, calls, tricks, trick }) => deal * 1000 + calls.length * 40 + tricks.length * 4 + trick.length,

  // A finished trick stays on the table for a moment.
  pause: (state) => (state.phase === "playing" && state.trick.length === 0 && state.tricks.length > 0 ? 1900 : 900),

  botAction: (state, seat, level, random) => decide(botInput(state, seat), level, random),

  hint(state, seat, random) {
    const judged = judge(botInput(state, seat), random);
    return judged && { action: judged.action, why: judged.why };
  },

  review: (state, seat, hand) => (state.results[hand] ? reviewHand(state.results[hand], state.options, seat as Seat, hand) : null),
};

/** The only place where secret state is turned into something a bot can read. */
export const botInput = (state: State, seat: number): BotInput => ({
  view: pilotta.viewFor(state, seat),
  tricks: structuredClone(state.tricks),
});
