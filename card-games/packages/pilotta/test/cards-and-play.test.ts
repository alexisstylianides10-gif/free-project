import { describe, expect, it } from "vitest";
import { DECK, type Seat, type Suit, cardPoints, legalCards, trickWinner } from "../src/index.ts";
import { cards } from "./helpers.ts";

const plays = (text: string, first = 0) => cards(text).map((card, i) => ({ seat: ((first + i) % 4) as Seat, card }));
const legal = (hand: string, trick: string, trump: Suit = "S") => legalCards(cards(hand), plays(trick), trump).join(" ");

describe("cards (section 5)", () => {
  it("has 32 different cards", () => expect(new Set(DECK).size).toBe(32));

  it("gives every card its value", () => {
    const values = (suit: string) => [..."J9ATKQ87"].map((r) => cardPoints(`${r}${suit}` as "JS", "S"));
    expect(values("S")).toEqual([20, 14, 11, 10, 4, 3, 0, 0]);
    expect(values("H")).toEqual([2, 0, 11, 10, 4, 3, 0, 0]);
  });

  it("adds up to 152 with any trump suit", () => {
    for (const trump of ["S", "H", "D", "C"] as const) {
      expect(DECK.reduce((sum, c) => sum + cardPoints(c, trump), 0)).toBe(152);
    }
  });

  it("ranks trumps J 9 A 10 K Q 8 7", () => {
    const order = cards("JS 9S AS TS KS QS 8S 7S");
    for (let i = 1; i < 8; i++) expect(trickWinner(plays(`${order[i]} ${order[i - 1]}`), "S")).toBe(1);
  });

  it("ranks other suits A 10 K Q J 9 8 7", () => {
    const order = cards("AH TH KH QH JH 9H 8H 7H");
    for (let i = 1; i < 8; i++) expect(trickWinner(plays(`${order[i]} ${order[i - 1]}`), "S")).toBe(1);
  });
});

describe("winning a trick (section 6)", () => {
  it("goes to the highest card of the suit led", () => expect(trickWinner(plays("9H KH AD TH"), "S")).toBe(3));
  it("goes to the lowest trump over any other card", () => expect(trickWinner(plays("AH 7S TH KH"), "S")).toBe(1));
  it("goes to the highest trump of several", () => expect(trickWinner(plays("AH 7S 9S TS"), "S")).toBe(2));
  it("counts seats from the leader", () => expect(trickWinner(plays("7H AH 8H 9H", 3), "S")).toBe(0));
});

describe("what you may play (section 6)", () => {
  it("lets the leader play anything", () => expect(legal("7H AS 9D", "")).toBe("7H AS 9D"));
  it("makes you follow suit", () => expect(legal("7H TH AS 9D", "KH")).toBe("7H TH"));
  it("never makes you go higher in a plain suit", () => expect(legal("7H AH", "KH")).toBe("7H AH"));
  it("still makes you follow suit after someone trumps", () => expect(legal("7H AH JS", "KH 7S")).toBe("7H AH"));

  it("makes you beat a trump lead if you can", () => expect(legal("7S 9S JS AH", "AS")).toBe("9S JS"));
  it("counts the highest trump played, not the one led", () => expect(legal("8S QS AS JS", "7S KS")).toBe("AS JS"));
  it("lets you play any trump on a trump lead you cannot beat", () => expect(legal("7S 8S AH", "JS")).toBe("7S 8S"));
  it("lets you discard on a trump lead with no trumps", () => expect(legal("7H AD", "JS")).toBe("7H AD"));

  it("makes you trump when you cannot follow", () => expect(legal("7S JS AD", "KH")).toBe("7S JS"));
  it("makes you trump higher if you can", () => expect(legal("7S KS JS AD", "KH QS")).toBe("KS JS"));
  it("makes you trump lower if you cannot go higher", () => expect(legal("7S KS AD", "KH 9S")).toBe("7S KS"));
  it("lets you discard with neither", () => expect(legal("7C AD", "KH 9S")).toBe("7C AD"));

  it("makes you trump even when your partner is winning", () => expect(legal("7S AD", "AH 7H")).toBe("7S"));
  it("makes you go over your partner's trump", () => expect(legal("7S JS AD", "7H 9S 8H")).toBe("JS"));
});
