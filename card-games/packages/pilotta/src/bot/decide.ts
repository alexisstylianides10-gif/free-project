import type { BotLevel, RandomInt } from "@cards/core";
import { type Card, type Suit, SUITS, suitOf } from "../cards.ts";
import { type Declaration, declarationPoints, declarationWinner, findDeclarations } from "../declarations.ts";
import { type Action, type Contract, MAX_BID, type View } from "../game.ts";
import { type Seat, nextSeat, otherTeam, teamOf } from "../play.ts";
import { type HandScore, type Multiplier, scoreHand } from "../scoring.ts";
import { expectedPoints } from "./evaluate.ts";
import { type BotInput, dealtHands, imagine } from "./imagine.ts";
import { sensibleCard } from "./policy.ts";
import { type Outcome, playOut } from "./simulate.ts";

const BID_DEALS = 80;
const PLAY_DEALS = 60;

/** Medium: points a hand must promise to open, and how far below its promise it bids. */
const OPENING = 86;
const MARGIN = 15;

const pass: Action = { type: "pass" };

/** Chooses a legal action. It sees `input` and nothing else. */
export function decide(input: BotInput, level: BotLevel, random: RandomInt): Action | null {
  const { legal } = input.view;
  if (!legal) return null;
  if (legal.phase === "playing") {
    if (legal.declarations.length > 0) return { type: "declare", picks: legal.declarations.map((_, i) => i) };
    return { type: "play", card: chooseCard(input, legal.cards, level, random) };
  }
  if (level === "hard") return bestCall(weighCalls(input, random)).action;
  if (legal.phase === "closed") return pass;
  return level === "easy" ? easyBid(input.view, random) : mediumBid(input.view);
}

// ---------------------------------------------------------------- bidding

/** Points this hand promises in a suit, declarations included. */
export function promise(hand: readonly Card[], trump: Suit) {
  const extra = findDeclarations(hand).reduce((sum, d) => sum + (d.points === 20 ? 8 : d.points === 50 ? 38 : d.points), 0);
  const pilotta = hand.includes(`K${trump}`) && hand.includes(`Q${trump}`) ? 20 : 0;
  return expectedPoints(hand, trump) + extra + pilotta;
}

export const bestSuit = (hand: readonly Card[]) =>
  SUITS.map((trump) => ({ trump, points: promise(hand, trump) })).reduce((a, b) => (b.points > a.points ? b : a));

const downToTen = (points: number) => Math.min(MAX_BID, Math.floor(points / 10) * 10);

const minBid = (view: View) => (view.legal?.phase === "bidding" ? view.legal.minBid : null) ?? Infinity;

/** Bids the least it can on a good hand, never far, and misjudges a little. */
function easyBid(view: View, random: RandomInt): Action {
  const { trump, points } = bestSuit(view.hand);
  const ours = view.contract && teamOf(view.contract.seat) === teamOf(view.seat);
  const min = minBid(view);
  if (ours || min > 100 || points + random(21) - 14 < min) return pass;
  return { type: "bid", points: min, trump };
}

/** Follows the common Cypriot way of answering a partner: 10 for each missing top trump and side ace. */
function mediumBid(view: View): Action {
  const { hand, seat, calls } = view;
  const min = minBid(view);
  const partner = calls.findLast((c) => c.seat === (seat + 2) % 4 && c.action.type === "bid")?.action;
  const spoken = calls.some((c) => c.seat === seat && c.action.type === "bid");

  if (partner?.type === "bid") {
    if (!spoken) {
      const { trump } = partner;
      const help =
        hand.filter((c) => c === `J${trump}` || c === `9${trump}` || (c[0] === "A" && suitOf(c) !== trump)).length * 10 +
        findDeclarations(hand).reduce((sum, d) => sum + (d.points > 20 ? d.points : 0), 0);
      const points = downToTen(partner.points + help);
      if (help > 0 && points >= min) return { type: "bid", points, trump };
    }
  } else {
    const best = bestSuit(hand);
    // Leaves room for partner to add what they hold.
    const points = best.points >= OPENING ? Math.max(80, downToTen(best.points - MARGIN)) : 0;
    if (points >= min) return { type: "bid", points, trump: best.trump };
  }

  // It never closes: in trials, closing on simple rules lost about seven times in ten.
  return pass;
}

/** One possible move, and what it did in each imagined deal. */
export interface Weighed<A extends Action = Action> {
  action: A;
  /** Our score-sheet points minus theirs, deal by deal. */
  gains: number[];
  /** Share of the deals in which the contract was made. Null if there is no contract. */
  made: number | null;
}

export const mean = (list: readonly number[]) => list.reduce((a, b) => a + b, 0) / list.length;

/** Imagines many deals and plays each out for every sensible call. Passing comes first. `also` is weighed too. */
export function weighCalls(input: BotInput, random: RandomInt, count = BID_DEALS, also?: Action): Weighed[] {
  const { view } = input;
  const us = teamOf(view.seat);
  const deal = imagine(input, random);
  const leader = nextSeat(view.dealer);
  const deals = Array.from({ length: count }, () => {
    const hands = deal();
    const found = hands.map(findDeclarations);
    return { hands, byTeam: [[...found[0]!, ...found[2]!], [...found[1]!, ...found[3]!]] as [Declaration[], Declaration[]] };
  });

  /** Plays the same suit once in every deal, and scores it at each price. */
  const weigh = (seat: Seat, trump: Suit, prices: { action: Action; points: number; multiplier: Multiplier }[]): Weighed[] => {
    const out = prices.map(({ action }) => ({ action, gains: [] as number[], made: 0 }));
    for (const { hands, byTeam } of deals) {
      const outcome = playOut(hands, [], [], leader, trump, teamOf(seat));
      prices.forEach(({ points, multiplier }, i) => {
        const score = scoreOutcome(view, { seat, trump, points, multiplier }, outcome, byTeam, hands);
        out[i]!.gains.push(score.sheet[us].total - score.sheet[otherTeam(us)].total);
        if (score.made) out[i]!.made += 1 / count;
      });
    }
    return out;
  };

  const { contract, legal } = view;
  if (legal?.phase === "closed") {
    return weigh(contract!.seat, contract!.trump, [
      { action: pass, points: contract!.points, multiplier: 2 },
      { action: { type: "reopen" }, points: contract!.points, multiplier: 4 },
    ]);
  }

  const calls: Weighed[] = contract
    ? weigh(contract.seat, contract.trump, [
        { action: pass, points: contract.points, multiplier: 1 },
        { action: { type: "close" }, points: contract.points, multiplier: 2 },
      ]).filter(({ action }) => action.type === "pass" || (legal?.phase === "bidding" && legal.canClose))
    : [{ action: pass, gains: deals.map(() => 0), made: null }];

  const min = minBid(view);
  const length = (s: Suit) => view.hand.filter((c) => suitOf(c) === s).length;
  // Nobody names a suit they hardly have, except when all four are that short.
  const longEnough = SUITS.some((s) => length(s) >= 3) ? 3 : 2;
  for (const trump of SUITS) {
    const partnerSuit = view.calls.some((c) => c.seat === (view.seat + 2) % 4 && c.action.type === "bid" && c.action.trump === trump);
    const wanted = also?.type === "bid" && also.trump === trump ? also.points : 0;
    if (min > MAX_BID || !(partnerSuit || wanted || length(trump) >= longEnough)) continue;
    const steps = Math.max(Math.min(12, (MAX_BID - min) / 10 + 1), (wanted - min) / 10 + 1);
    calls.push(
      ...weigh(view.seat, trump, Array.from({ length: steps }, (_, i) => {
        const points = min + i * 10;
        return { action: { type: "bid", points, trump }, points, multiplier: 1 };
      })),
    );
  }
  return calls;
}

/** The call to make. Doing more than passing has to be clearly worth it. */
export function bestCall(calls: Weighed[]): Weighed {
  let best = calls[0]!;
  const passing = mean(best.gains);
  let bar = passing + 1;
  for (const call of calls.slice(1)) {
    const gain = mean(call.gains);
    // Imagined deals flatter us, so closing needs a clear edge.
    const needed = call.action.type === "close" ? passing + 20 : call.action.type === "reopen" ? passing + 3 : bar;
    if (gain > needed) [best, bar] = [call, gain];
  }
  return best;
}

// ------------------------------------------------------------------ cards

function chooseCard(input: BotInput, legal: Card[], level: BotLevel, random: RandomInt): Card {
  const { view, tricks } = input;
  if (legal.length === 1) return legal[0]!;
  const contract = view.contract!;
  if (level === "easy" && random(100) < 35) return legal[random(legal.length)]!;
  if (level !== "hard") {
    return sensibleCard({
      seat: view.seat,
      hand: view.hand,
      trick: view.trick,
      trump: contract.trump,
      bidders: teamOf(contract.seat),
      gone: new Set([...tricks.flat(), ...view.trick].map((p) => p.card)),
    });
  }

  const weighed = weighCards(input, legal, random);
  return weighed.reduce((a, b) => (mean(b.gains) > mean(a.gains) ? b : a)).action.card;
}

/** Plays the rest of the hand out after each card, in many imagined deals. */
export function weighCards(input: BotInput, legal: Card[], random: RandomInt, count = PLAY_DEALS): Weighed<Extract<Action, { type: "play" }>>[] {
  const { view, tricks } = input;
  const contract = view.contract!;
  const us = teamOf(view.seat);
  const deal = imagine(input, random);
  const out = legal.map((card) => ({ action: { type: "play" as const, card }, gains: [] as number[], made: 0 }));
  for (let i = 0; i < count; i++) {
    const hands = deal();
    const dealt = dealtHands(hands, input);
    // From the second trick on, the declarations that count are on the table.
    const found = tricks.length > 0
      ? [0, 1, 2, 3].map((s) => view.shown.filter((d) => d.seat === s).map((d) => d.declaration))
      : dealt.map(findDeclarations);
    const byTeam: [Declaration[], Declaration[]] = [[...found[0]!, ...found[2]!], [...found[1]!, ...found[3]!]];
    for (const option of out) {
      const outcome = playOut(hands, tricks, view.trick, view.seat, contract.trump, teamOf(contract.seat), option.action.card);
      const score = scoreOutcome(view, contract, outcome, byTeam, dealt);
      // Card points break ties between moves that score the same.
      option.gains.push(score.sheet[us].total - score.sheet[otherTeam(us)].total + outcome.trickPoints[us] / 100);
      if (score.made) option.made += 1 / count;
    }
  }
  return out;
}

function scoreOutcome(
  view: View,
  contract: Contract,
  outcome: Outcome,
  byTeam: [Declaration[], Declaration[]],
  dealt: readonly (readonly Card[])[],
): HandScore {
  const winner = declarationWinner(byTeam, contract.trump);
  const holder = dealt.findIndex((h) => h.includes(`K${contract.trump}`) && h.includes(`Q${contract.trump}`));
  return scoreHand(
    {
      bidders: teamOf(contract.seat),
      bid: contract.points,
      multiplier: contract.multiplier,
      ...outcome,
      declarations: [winner === 0 ? declarationPoints(byTeam[0]) : 0, winner === 1 ? declarationPoints(byTeam[1]) : 0],
      pilotta: holder === -1 ? null : teamOf(holder as Seat),
    },
    view.options,
  );
}

