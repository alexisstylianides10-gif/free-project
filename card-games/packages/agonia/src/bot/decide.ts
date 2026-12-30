import type { BotLevel, RandomInt } from "@cards/core";
import { SUITS, rankOf, suitOf } from "../cards.ts";
import type { Action, BotInput } from "../game.ts";
import { hiddenFrom, imagine } from "./memory.ts";
import { bestSuit, playOut, simple } from "./policy.ts";

/** Hands the hard bot imagines for each choice. */
const DEALS = 150;
/** How sure it must be before it leaves the simple rules. The game has much luck, so small differences mean nothing. */
const SURE = 1;
/** How often the other bots play any card that fits, in percent. */
const CARELESS = { easy: 75, medium: 20 };

/** Everything I may do. With an ace, only suits I hold are worth naming. */
export function choices({ view }: BotInput): Action[] {
  const { cards, draw, pass } = view.legal!;
  const plays = cards.flatMap((card): Action[] => {
    if (rankOf(card) !== "A") return [{ type: "play", card }];
    const held = SUITS.filter((suit) => view.hand.some((c) => rankOf(c) !== "A" && suitOf(c) === suit));
    return (held.length > 0 ? held : [suitOf(card)]).map((suit) => ({ type: "play", card, suit }));
  });
  return [...plays, ...(draw !== null ? [{ type: "draw" } as const] : []), ...(pass ? [{ type: "pass" } as const] : [])];
}

/** What simple rules say, from what I can see. */
function plainChoice({ view }: BotInput): Action {
  const { hand, handSizes, seat, legal, top, suit, due } = view;
  if (legal!.cards.length === 0) return { type: legal!.draw !== null ? "draw" : "pass" };
  // Only the number of cards in the other hands matters.
  const hands = handSizes.map((size, s) => (s === seat ? hand : Array.from({ length: size }, () => hand[0]!)));
  const card = simple({ hands, spot: { top, suit, due }, turn: seat })!;
  return rankOf(card) === "A" ? { type: "play", card, suit: bestSuit(hand.filter((c) => c !== card)) } : { type: "play", card };
}

/** The best action by trying each one on the same imagined hands. Keeps to simple rules unless another is clearly better. */
export function best(input: BotInput, random: RandomInt, deals = DEALS): Action {
  const { view, pile } = input;
  const plain = plainChoice(input);
  const others = choices(input).filter((a) => JSON.stringify(a) !== JSON.stringify(plain));
  if (others.length === 0) return plain;
  const hidden = hiddenFrom(input);
  const spot = { top: view.top, suit: view.suit, due: view.due };
  const drew = view.legal!.draw === null;
  const sums = others.map(() => 0);
  const squares = others.map(() => 0);
  for (let d = 0; d < deals; d++) {
    const { hands, deck } = imagine(input, hidden, random);
    const gain = (action: Action) => playOut({ hands: hands.map((h) => [...h]), deck: [...deck], pile, spot, turn: view.seat, drew }, action, random);
    const base = gain(plain);
    others.forEach((action, i) => {
      const more = gain(action) - base;
      sums[i]! += more;
      squares[i]! += more * more;
    });
  }
  const sure = sums.map((sum, i) => (sum === 0 ? 0 : sum / Math.sqrt(squares[i]!)));
  const top = Math.max(...sure);
  return top > SURE ? others[sure.indexOf(top)]! : plain;
}

export function decide(input: BotInput, level: BotLevel, random: RandomInt): Action | null {
  const { legal } = input.view;
  if (!legal) return null;
  if (level === "hard") return best(input, random);
  const { cards } = legal;
  if (cards.length === 0 || random(100) >= CARELESS[level]) return plainChoice(input);
  const card = cards[random(cards.length)]!;
  return rankOf(card) === "A" ? { type: "play", card, suit: SUITS[random(4)]! } : { type: "play", card };
}
