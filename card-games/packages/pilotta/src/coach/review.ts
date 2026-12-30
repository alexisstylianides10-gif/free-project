import { seededRandom } from "@cards/core";
import { type Card, type Suit } from "../cards.ts";
import { type Declaration, declarationPoints } from "../declarations.ts";
import { type Action, type Contract, type HandResult, type State, botInput, pilotta } from "../game.ts";
import { type Play, type Seat, nextSeat } from "../play.ts";
import type { Options } from "../scoring.ts";
import { type Why, judge } from "./explain.ts";

/** A choice counts as a mistake only when it costs at least this many score-sheet points on average. */
const CARD_COST = 1;
/** Bidding is judged more loosely: the players after you may still change the contract. */
const BID_COST = 5;
/** And only when it is this many standard errors away from chance. */
const SURE = 3;

export interface Mistake {
  /** The table as it was. */
  hand: Card[];
  trick: Play[];
  /** Tricks finished before this one. Null during the bidding. */
  tricksDone: number | null;
  contract: Contract | null;
  did: Action;
  better: Action;
  why: Why;
  /** Average cost in score-sheet points. Null for declarations left unsaid. */
  cost: number | null;
}

export interface Review {
  hand: number;
  trump: Suit;
  /** Decisions with more than one possible move. */
  choices: number;
  mistakes: Mistake[];
}

/**
 * Goes through a finished hand again and judges each choice of one player by
 * what they knew at that moment, not by how the cards turned out to lie.
 */
export function reviewHand(result: HandResult, options: Options, me: Seat, index: number): Review {
  const plays = result.tricks.flat();
  let state: State = {
    version: 0,
    options,
    phase: "bidding",
    dealer: result.dealer,
    deal: 1,
    turn: nextSeat(result.dealer),
    hands: [0, 1, 2, 3].map((seat) => plays.filter((p) => p.seat === seat).map((p) => p.card)),
    calls: [],
    contract: null,
    tricks: [],
    trick: [],
    announced: [[], [], [], []],
    pilottaSeat: null,
    results: [],
    scores: [0, 0],
    winner: null,
  };
  // The same hand always gets the same review.
  const random = seededRandom(index + 1);
  const review: Review = { hand: index, trump: result.contract.trump, choices: 0, mistakes: [] };

  const step = (seat: Seat, action: Action) => {
    const next = pilotta.apply(state, seat, action, random);
    if (!next.ok) throw new Error(`cannot replay the hand: ${next.code}`);
    state = next.value;
  };
  const consider = (did: Action) => {
    const input = botInput(state, me);
    const { view } = input;
    if (view.legal?.phase === "playing" && view.legal.cards.length === 1) return;
    review.choices++;
    const judged = judge(input, random, did);
    if (!judged || judged.loss < (did.type === "play" ? CARD_COST : BID_COST) || judged.loss < SURE * judged.error) return;
    // Our estimate for closing is too rosy to blame anyone for not doing it.
    if (judged.action.type === "close") return;
    review.mistakes.push(note(did, judged.action, judged.why, judged.loss));
  };
  const note = (did: Action, better: Action, why: Why, cost: number | null): Mistake => ({
    hand: state.hands[me]!,
    trick: state.trick,
    tricksDone: state.contract && state.phase === "playing" ? state.tricks.length : null,
    contract: state.contract,
    did,
    better,
    why,
    cost,
  });

  for (const { seat, action } of result.calls) {
    if (seat === me) consider(action);
    step(seat, action);
  }
  plays.forEach(({ seat, card }, i) => {
    if (i < 4) declare(seat, result.announced[seat]!);
    if (seat === me) consider({ type: "play", card });
    step(seat, { type: "play", card });
  });
  return review;

  function declare(seat: Seat, said: Declaration[]) {
    const { legal } = pilotta.viewFor(state, seat);
    const offered = legal?.phase === "playing" ? legal.declarations : [];
    // The hand is no longer in the order it was dealt, so neither are the cards of a four.
    const key = (d: Declaration) => [...d.cards].sort().join();
    const picks = offered.flatMap((d, i) => (said.some((s) => key(s) === key(d)) ? [i] : []));
    if (seat === me && picks.length < offered.length) {
      const all: Action = { type: "declare", picks: offered.map((_, i) => i) };
      const missed = declarationPoints(offered) - declarationPoints(said);
      review.mistakes.push(note({ type: "declare", picks }, all, { kind: "declare", points: missed }, null));
    }
    if (picks.length > 0) step(seat, { type: "declare", picks });
  }
}
