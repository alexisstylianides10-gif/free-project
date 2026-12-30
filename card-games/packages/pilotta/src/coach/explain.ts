import type { RandomInt } from "@cards/core";
import { bestCall, type Weighed, weighCalls, weighCards, mean } from "../bot/decide.ts";
import type { BotInput } from "../bot/imagine.ts";
import { type Position, hiddenTrumps, isMaster } from "../bot/policy.ts";
import { type Card, type Suit, cardPoints, rankOf, strength, suitOf } from "../cards.ts";
import { declarationPoints } from "../declarations.ts";
import type { Action } from "../game.ts";
import { teamOf, trickWinner } from "../play.ts";

/** Deals imagined for a hint or a review. More than a bot uses, because people will hold us to it. */
const DEALS = 120;
/** Average score-sheet points too small to matter. */
const NO_DIFFERENCE = 0.3;

/** Facts behind a piece of advice. The app turns them into a sentence. Shares are from 0 to 1. */
export type Why =
  // Cards
  | { kind: "onlyCard" }
  | { kind: "drawTrumps"; left: number }
  | { kind: "surePoint"; trumpsLeft: number }
  | { kind: "leadCheap" }
  | { kind: "feedPartner"; points: number }
  | { kind: "partnerHasIt" }
  | { kind: "takeLast"; points: number }
  | { kind: "takeSure" }
  | { kind: "trumpIn"; led: Suit }
  | { kind: "goHigher" }
  | { kind: "throwCheap"; points: number }
  | { kind: "allSame" }
  | { kind: "average" }
  // Bidding
  | { kind: "declare"; points: number }
  | { kind: "bid"; trump: Suit; trumps: number; jack: boolean; nine: boolean; aces: number; made: number }
  | { kind: "raise"; trump: Suit; jack: boolean; nine: boolean; aces: number; made: number }
  | { kind: "passWeak"; trump: Suit; points: number; made: number }
  | { kind: "passPartner"; made: number }
  | { kind: "passHigh" }
  | { kind: "close"; made: number }
  | { kind: "keepClosed"; made: number }
  | { kind: "reopen"; made: number };

export interface Hint {
  action: Action;
  why: Why;
}

/** Says why `card` is good. Every branch must be true of the table as it stands. */
export function explainCard(p: Position, legal: readonly Card[], card: Card): Why {
  if (legal.length === 1) return { kind: "onlyCard" };
  const suit = suitOf(card);
  const points = cardPoints(card, p.trump);
  const cheapest = Math.min(...legal.map((c) => cardPoints(c, p.trump)));
  const dearest = Math.max(...legal.map((c) => cardPoints(c, p.trump)));
  const left = hiddenTrumps(p);
  const us = teamOf(p.seat);

  if (p.trick.length === 0) {
    if (suit === p.trump && us === p.bidders && left > 0) return { kind: "drawTrumps", left };
    if (isMaster(card, p)) return { kind: "surePoint", trumpsLeft: suit === p.trump ? 0 : left };
    return points === cheapest ? { kind: "leadCheap" } : { kind: "average" };
  }

  const led = suitOf(p.trick[0]!.card);
  const winner = trickWinner(p.trick, p.trump);
  const top = p.trick.find((t) => t.seat === winner)!.card;
  const beats = strength(card, led, p.trump) > strength(top, led, p.trump);
  if (beats) {
    if (p.trick.length === 3) {
      return { kind: "takeLast", points: points + p.trick.reduce((sum, t) => sum + cardPoints(t.card, p.trump), 0) };
    }
    if (isMaster(card, p) && (suit === p.trump || left === 0)) return { kind: "takeSure" };
    if (suit === p.trump && led !== p.trump) return { kind: "trumpIn", led };
    return { kind: "goHigher" };
  }
  // None of them can win, and they are worth the same.
  const winnable = legal.some((c) => strength(c, led, p.trump) > strength(top, led, p.trump));
  if (!winnable && cheapest === dearest) return { kind: "allSame" };
  if (teamOf(winner) === us) {
    if (points > cheapest && points > 0) return { kind: "feedPartner", points };
    return points === cheapest && dearest > cheapest ? { kind: "partnerHasIt" } : { kind: "average" };
  }
  return points === cheapest && dearest > cheapest ? { kind: "throwCheap", points } : { kind: "average" };
}

function explainCall(input: BotInput, calls: Weighed[], chosen: Weighed): Why {
  const { view } = input;
  const { hand, seat, contract } = view;
  const { action } = chosen;
  const made = chosen.made ?? 0;
  if (action.type === "reopen") return { kind: "reopen", made };
  if (view.legal?.phase === "closed") return { kind: "keepClosed", made };
  if (action.type === "close") return { kind: "close", made };
  if (action.type === "bid") {
    const { trump } = action;
    const holds = {
      trump,
      jack: hand.includes(`J${trump}`),
      nine: hand.includes(`9${trump}`),
      aces: hand.filter((c) => rankOf(c) === "A" && suitOf(c) !== trump).length,
      made,
    };
    const partnerSuit = view.calls.some((c) => c.seat === (seat + 2) % 4 && c.action.type === "bid" && c.action.trump === trump);
    return partnerSuit ? { kind: "raise", ...holds } : { kind: "bid", ...holds, trumps: hand.filter((c) => suitOf(c) === trump).length };
  }
  if (contract && teamOf(contract.seat) === teamOf(seat)) return { kind: "passPartner", made };
  // The least bad bid, to show what passing avoids.
  const bids = calls.filter((c) => c.action.type === "bid");
  if (bids.length === 0) return { kind: "passHigh" };
  const bid = bids.reduce((a, b) => (mean(b.gains) > mean(a.gains) ? b : a));
  if (bid.action.type !== "bid") return { kind: "passHigh" };
  return { kind: "passWeak", trump: bid.action.trump, points: bid.action.points, made: bid.made! };
}

export const positionOf = ({ view, tricks }: BotInput): Position => ({
  seat: view.seat,
  hand: view.hand,
  trick: view.trick,
  trump: view.contract!.trump,
  bidders: teamOf(view.contract!.seat),
  gone: new Set([...tricks.flat(), ...view.trick].map((p) => p.card)),
});

export interface Judged extends Hint {
  /** How much worse `did` is on average, in score-sheet points, and how sure that is. */
  loss: number;
  error: number;
}

const compare = (best: Weighed, did: Weighed) => {
  const gaps = best.gains.map((g, i) => g - did.gains[i]!);
  const loss = mean(gaps);
  const spread = Math.sqrt(mean(gaps.map((g) => (g - loss) ** 2)));
  return { loss, error: spread / Math.sqrt(gaps.length) };
};

const same = (a: Action, b: Action) => JSON.stringify(a) === JSON.stringify(b);

/** Finds the best move from what this player knows, and compares it with the move `did`. */
export function judge(input: BotInput, random: RandomInt, did?: Action): Judged | null {
  const { legal } = input.view;
  if (!legal) return null;
  if (legal.phase === "playing") {
    if (legal.declarations.length > 0 && did?.type !== "play") {
      const why = { kind: "declare" as const, points: declarationPoints(legal.declarations) };
      return { action: { type: "declare", picks: legal.declarations.map((_, i) => i) }, why, loss: 0, error: 0 };
    }
    const position = positionOf(input);
    if (legal.cards.length === 1) return { action: { type: "play", card: legal.cards[0]! }, why: { kind: "onlyCard" }, loss: 0, error: 0 };
    const cards = weighCards(input, legal.cards, random, DEALS);
    const ranked = [...cards].sort((a, b) => mean(b.gains) - mean(a.gains));
    const reason = (option: (typeof cards)[number]) => explainCard(position, legal.cards, option.action.card);
    // Between cards that do equally well, suggest one that teaches something.
    const best = ranked.find((c) => compare(ranked[0]!, c).loss < NO_DIFFERENCE && reason(c).kind !== "average") ?? ranked[0]!;
    const mine = cards.find((c) => did && same(c.action, did)) ?? best;
    return { action: best.action, why: reason(best), ...compare(best, mine) };
  }
  const calls = weighCalls(input, random, DEALS, did);
  const best = bestCall(calls);
  const mine = calls.find((c) => did && same(c.action, did)) ?? best;
  return { action: best.action, why: explainCall(input, calls, best), ...compare(best, mine) };
}

