import { type Card, HANDS, KINDS, POINTS, SUITS, type Why, isCard } from "@cards/king";
import { describe, expect, it } from "vitest";
import { moveText, whyText } from "../src/king/advice.ts";
import { LESSONS } from "../src/king/lessons.ts";
import { sortHand } from "../src/king/sort.ts";
import { words } from "../src/king/words.ts";

const steps = LESSONS.flatMap((l) => l.steps.map((step, i) => ({ name: `${l.id} ${i + 1}`, step })));
const marks = (text: string) => {
  for (const [, mark] of text.matchAll(/\{(.*?)\}/g)) expect(SUITS).toContain(mark);
  for (const [, list] of text.matchAll(/\[(.*?)\]/g)) for (const card of list!.split(" ")) expect(isCard(card), card).toBe(true);
};

describe("king lessons", () => {
  it.each(steps)("$name can be solved and can be got wrong", ({ step }) => {
    if (step.kind === "pick" || step.kind === "pickAll") {
      const from = step.kind === "pick" && step.from === "trick" ? step.trick! : step.hand!;
      const right = from.filter(step.right);
      expect(right.length).toBeGreaterThan(0);
      expect(right.length).toBeLessThan(from.length);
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
    const right = ({ step }: (typeof steps)[number]) => {
      if (step.kind === "choose") return step.options[step.right]!.en;
      if (step.kind === "tell") return null;
      return (step.kind === "pick" && step.from === "trick" ? step.trick! : step.hand!).filter(step.right).join(" ");
    };
    expect(steps.map(right).filter((x) => x !== null)).toEqual(["JD", "KH 4H", "−90", "−20", "TC", "QS QH", "QD", "6S 9D", "Yes", "3H", "2H 9H", "0"]);
  });
});

describe("king words", () => {
  const whys: Why[] = [
    { kind: "onlyCard" }, { kind: "trumps", suit: "S", count: 5, tricks: 6 }, { kind: "giveAway", card: "QS" }, { kind: "duck" }, { kind: "freeTrick" }, { kind: "shed" }, { kind: "leadLow" },
    { kind: "burnHigh" }, { kind: "sureTrick" }, { kind: "takeLast" }, { kind: "trumpIn", led: "D" }, { kind: "saveHigh" }, { kind: "average", costs: "tricks" }, { kind: "average", costs: "trumps" },
  ];
  it.each(["en", "el"] as const)("have a sentence for every reason and move: %s", (language) => {
    const k = words[language];
    for (const why of whys) {
      const text = whyText(why, k);
      expect(text).toMatch(/[.!]$/);
      expect(text).not.toMatch(/undefined|NaN|null|\s\s/);
      marks(text);
    }
    marks(moveText({ type: "play", card: "TH" }, k));
    marks(moveText({ type: "trumps", suit: "H" }, k));
  });
  it.each(["en", "el"] as const)("name the right points for every hand: %s", (language) => {
    expect(new Set(HANDS)).toEqual(new Set(KINDS));
    for (const kind of KINDS) expect(words[language].rules[kind]).toContain(`${POINTS[kind] > 0 ? "+" : "−"}${Math.abs(POINTS[kind])} `);
  });
});

it("the hand is sorted by suit, highest first, trumps before the rest", () => {
  const hand = "2S AH 9D KS TC JH".split(" ") as Card[];
  expect(sortHand(hand, null).join(" ")).toBe("KS 2S AH JH TC 9D");
  expect(sortHand(hand, "D").join(" ")).toBe("9D KS 2S AH JH TC");
});
