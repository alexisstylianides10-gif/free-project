import type { BotLevel, RandomInt } from "@cards/core";
import { type Card, type Suit, SUITS, suitOf } from "../cards.ts";
import { type Declaration, declarationPoints, declarationWinner, findDeclarations } from "../declarations.ts";
import { type Action, type Contract, MAX_BID, type View } from "../game.ts";
import { type Seat, nextSeat, otherTeam, teamOf } from "../play.ts";
import { type Multiplier, scoreHand } from "../scoring.ts";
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
  if (level === "hard") return bidByImagining(input, random);
  if (legal.phase === "closed") return pass;
  return level === "easy" ? easyBid(input.view, random) : mediumBid(input.view);
}

// ---------------------------------------------------------------- bidding

/** Points this hand promises in a suit, declarations included. */
function promise(hand: readonly Card[], trump: Suit) {
  const extra = findDeclarations(hand).reduce((sum, d) => sum + (d.points === 20 ? 8 : d.points === 50 ? 38 : d.points), 0);
  const pilotta = hand.includes(`K${trump}`) && hand.includes(`Q${trump}`) ? 20 : 0;
  return expectedPoints(hand, trump) + extra + pilotta;
}

const bestSuit = (hand: readonly Card[]) =>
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

/** Imagines many deals, plays each out in every suit, and picks the best call on average. */
function bidByImagining(input: BotInput, random: RandomInt): Action {
  const { view } = input;
  const us = teamOf(view.seat);
  const deal = imagine(input, random);
  const leader = nextSeat(view.dealer);
  const deals = Array.from({ length: BID_DEALS }, () => {
    const hands = deal();
    const found = hands.map(findDeclarations);
    return { hands, byTeam: [[...found[0]!, ...found[2]!], [...found[1]!, ...found[3]!]] as [Declaration[], Declaration[]] };
  });

  /** Average gain on the score sheet for each price, if this contract is played. */
  const gains = (seat: Seat, trump: Suit, prices: { points: number; multiplier: Multiplier }[]) => {
    const totals = prices.map(() => 0);
    for (const { hands, byTeam } of deals) {
      const outcome = playOut(hands, [], [], leader, trump, teamOf(seat));
      prices.forEach((price, i) => (totals[i]! += gain(view, us, { seat, trump, ...price }, outcome, byTeam, hands)));
    }
    return totals.map((t) => t / deals.length);
  };

  const { contract, legal } = view;
  if (legal?.phase === "closed") {
    const [closed, reopened] = gains(contract!.seat, contract!.trump, [
      { points: contract!.points, multiplier: 2 },
      { points: contract!.points, multiplier: 4 },
    ]);
    return reopened! > closed! + 3 ? { type: "reopen" } : pass;
  }

  let best: Action = pass;
  let bestGain = 1;
  if (contract) {
    const [stay, close] = gains(contract.seat, contract.trump, [
      { points: contract.points, multiplier: 1 },
      { points: contract.points, multiplier: 2 },
    ]);
    bestGain = stay! + 1;
    // Imagined deals flatter us, so closing needs a clear edge.
    if (legal?.phase === "bidding" && legal.canClose && close! > stay! + 20) {
      best = { type: "close" };
      bestGain = close!;
    }
  }
  const min = minBid(view);
  if (min > MAX_BID) return best;
  const prices = Array.from({ length: Math.min(12, (MAX_BID - min) / 10 + 1) }, (_, i) => ({
    points: min + i * 10,
    multiplier: 1 as const,
  }));
  for (const trump of SUITS) {
    const partnerSuit = view.calls.some((c) => c.seat === (view.seat + 2) % 4 && c.action.type === "bid" && c.action.trump === trump);
    if (!partnerSuit && view.hand.filter((c) => suitOf(c) === trump).length < 3) continue;
    gains(view.seat, trump, prices).forEach((g, i) => {
      if (g > bestGain) [best, bestGain] = [{ type: "bid", points: prices[i]!.points, trump }, g];
    });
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

  const us = teamOf(view.seat);
  const deal = imagine(input, random);
  const totals = legal.map(() => 0);
  for (let i = 0; i < PLAY_DEALS; i++) {
    const hands = deal();
    const dealt = dealtHands(hands, input);
    // From the second trick on, the declarations that count are on the table.
    const found = tricks.length > 0
      ? [0, 1, 2, 3].map((s) => view.shown.filter((d) => d.seat === s).map((d) => d.declaration))
      : dealt.map(findDeclarations);
    const byTeam: [Declaration[], Declaration[]] = [[...found[0]!, ...found[2]!], [...found[1]!, ...found[3]!]];
    legal.forEach((card, c) => {
      const outcome = playOut(hands, tricks, view.trick, view.seat, contract.trump, teamOf(contract.seat), card);
      totals[c]! += gain(view, us, contract, outcome, byTeam, dealt) + outcome.trickPoints[us] / 100;
    });
  }
  return legal[totals.indexOf(Math.max(...totals))]!;
}

/** Our score-sheet points minus theirs for a finished hand. */
function gain(
  view: View,
  us: 0 | 1,
  contract: Contract,
  outcome: Outcome,
  byTeam: [Declaration[], Declaration[]],
  dealt: readonly (readonly Card[])[],
): number {
  const winner = declarationWinner(byTeam, contract.trump);
  const holder = dealt.findIndex((h) => h.includes(`K${contract.trump}`) && h.includes(`Q${contract.trump}`));
  const { sheet } = scoreHand(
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
  return sheet[us].total - sheet[otherTeam(us)].total;
}

