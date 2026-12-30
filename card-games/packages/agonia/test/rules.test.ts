import { expect, it } from "vitest";
import { type Card, DECK, type Spot, type Suit, fits, isSpecial, pointsOf, worth } from "../src/index.ts";
import { cards } from "./helpers.ts";

const fitting = (hand: string, top: Card, suit: Suit = top[1] as Suit, due = 0) => {
  const spot: Spot = { top, suit, due };
  return cards(hand).filter((c) => fits(c, spot, cards(hand).length)).join(" ");
};

it.each([
  ["the same suit or the same rank fits", "4H 9S KD 9H", "9H", "H", 0, "4H 9S 9H"],
  ["an ace fits any suit", "AS 4C 5C", "9H", "H", 0, "AS"],
  ["an ace never fits an ace", "AS 4C 5H", "AH", "S", 0, ""],
  ["after an ace only the chosen suit fits", "2S 2C 2H", "AH", "C", 0, "2C"],
  ["only a 7 answers a 7", "7S AS 4H KH", "7H", "H", 2, "7S"],
  ["a 7 that was dealt with is a normal card", "7S 4H KC", "7H", "H", 0, "7S 4H"],
] as const)("%s", (_, hand, top, suit, due, right) => expect(fitting(hand, top, suit, due)).toBe(right));

it("a 7, 8, 9 or ace can't be the last card", () => {
  for (const card of DECK) expect(fits(card, { top: `3${card[1]}` as Card, suit: card[1] as Suit, due: 0 }, 1)).toBe(!"789A".includes(card[0]!));
  expect(fits("7S", { top: "7H", suit: "H", due: 2 }, 1)).toBe(false);
  expect(DECK.filter(isSpecial)).toHaveLength(16);
});

it("cards left in the hand cost their number, 10 for a picture and 11 for an ace", () => {
  expect(cards("2S 9H TD JC QS KH AD").map(pointsOf)).toEqual([2, 9, 10, 10, 10, 10, 11]);
  // The example in RULES-AGONIA.md.
  expect(worth(cards("AH KC 7D"))).toBe(28);
  expect(worth(DECK)).toBe(4 * (54 + 30 + 11));
});
