import { type Card, SUITS, type View, type Why, agonia, isCard } from "@cards/agonia";
import { seededRandom } from "@cards/core";
import { describe, expect, it } from "vitest";
import { moveText, whyNot, whyText } from "../src/agonia/advice.ts";
import { LESSONS } from "../src/agonia/lessons.ts";
import { sortHand } from "../src/agonia/sort.ts";
import { words } from "../src/agonia/words.ts";
import { summarise } from "../src/history.ts";
import type { Screen } from "../src/table.ts";

const steps = LESSONS.flatMap((l) => l.steps.map((step, i) => ({ name: `${l.id} ${i + 1}`, step })));
const marks = (text: string) => {
  for (const [, mark] of text.matchAll(/\{(.*?)\}/g)) expect(SUITS).toContain(mark);
  for (const [, list] of text.matchAll(/\[(.*?)\]/g)) for (const card of list!.split(" ")) expect(isCard(card), card).toBe(true);
};

describe("agonia lessons", () => {
  it.each(steps)("$name can be solved and can be got wrong", ({ step }) => {
    if (step.kind === "pick" || step.kind === "pickAll") {
      const right = step.hand!.filter(step.right);
      expect(right.length).toBeGreaterThan(0);
      expect(right.length).toBeLessThan(step.hand!.length);
      if (step.kind === "pick") expect(right).toHaveLength(1);
    }
    if (step.kind === "choose") expect(step.options[step.right]).toBeDefined();
    const texts = [step.text, ...("good" in step ? [step.good, step.bad] : []), ...(step.kind === "choose" ? step.options : [])];
    for (const { en, el } of texts) for (const text of [en, el]) {
      expect(text.length).toBeGreaterThan(0);
      marks(text);
    }
  });

  // The words name particular answers. These are the engine's.
  it("explain the answers the engine gives", () => {
    const right = ({ step }: (typeof steps)[number]) =>
      step.kind === "choose" ? step.options[step.right]!.en : step.kind === "tell" ? null : step.hand!.filter(step.right).join(" ");
    expect(steps.map(right).filter((x) => x !== null)).toEqual([
      "4H TS TC", "Draw one card", "7C", "4", "8C", "{H}", "5D QD", "8S", "28",
    ]);
  });
});

it.each(["en", "el"] as const)("there is a sentence for every reason and move: %s", (language) => {
  const x = words[language];
  const whys: Why[] = [
    { kind: "nothingFits" }, { kind: "cantFinish" }, { kind: "takeSeven", count: 4 }, { kind: "stillNothing" }, { kind: "wins" }, { kind: "answer", count: 4 }, { kind: "aceOnly" },
    { kind: "ace" }, { kind: "onlyFit" }, { kind: "stopThem", cards: 1 }, { kind: "stopThem", cards: 2 }, { kind: "seven" }, { kind: "again" }, { kind: "skip" }, { kind: "keepPlain" },
    { kind: "longSuit", count: 3 }, { kind: "costly", points: 10 }, { kind: "average" },
  ];
  for (const why of whys) expect(whyText(why, x)).toMatch(/[.!]$/);
  for (const why of whys) expect(whyText(why, x)).not.toMatch(/undefined|NaN|null|\s\s|=>/);
  for (const action of [{ type: "play", card: "TH" }, { type: "play", card: "AH", suit: "S" }, { type: "draw" }, { type: "pass" }] as const) {
    expect(moveText(action, x).length).toBeGreaterThan(2);
    marks(moveText(action, x));
  }
});

it("says why a card can't be played", () => {
  const { not } = words.en;
  const view = (hand: string, top: Card, due = 0) => ({ ...agonia.viewFor(agonia.create({}, seededRandom(1), 2), 0), hand: hand.split(" "), top, due }) as View;
  expect(whyNot("8H", view("8H", "KH"), words.en)).toBe(not.last);
  expect(whyNot("KH", view("KH 2S", "7H", 2), words.en)).toBe(not.answer);
  expect(whyNot("AS", view("AS 2S", "AH"), words.en)).toBe(not.ace);
  expect(whyNot("KH", view("KH 2S", "AH"), words.en)).toBe(not.suit);
  expect(whyNot("KH", view("KH 2S", "5C"), words.en)).toBe(not.fit);
});

it("suits lie together in the hand", () => {
  expect(sortHand("KD 2H JS 2S AH JC".split(" ") as Card[]).join(" ")).toBe("2S JS AH 2H JC KD");
});

it("the list of past games shows the others from best to worst, where fewer points are better", () => {
  const screen = { outcome: { places: [2, 3, 1], scores: [40, 105, 24] }, seat: 0, teams: [0, 1, 2], players: [], round: 1, game: "agonia", level: "easy" } as unknown as Screen<unknown>;
  expect(summarise("t", screen, 1)).toMatchObject({ place: 2, scores: [40, 24, 105] });
});
