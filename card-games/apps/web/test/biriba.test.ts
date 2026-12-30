import { type Card, JOKER, SUITS, type Why, isCard } from "@cards/biriba";
import { describe, expect, it } from "vitest";
import { moveText, whyText } from "../src/biriba/advice.ts";
import { LESSONS } from "../src/biriba/lessons.ts";
import { sortHand } from "../src/biriba/sort.ts";
import { words } from "../src/biriba/words.ts";

const steps = LESSONS.flatMap((l) => l.steps.map((step, i) => ({ name: `${l.id} ${i + 1}`, step })));
const marks = (text: string) => {
  for (const [, mark] of text.matchAll(/\{(.*?)\}/g)) expect(SUITS).toContain(mark);
  for (const [, list] of text.matchAll(/\[(.*?)\]/g)) for (const card of list!.split(" ")) expect(isCard(card), card).toBe(true);
};

describe("biriba lessons", () => {
  it.each(steps)("$name can be solved and can be got wrong", ({ step }) => {
    if (step.kind === "pick" || step.kind === "pickAll") {
      const hand = step.hand!;
      expect(new Set(hand).size).toBe(hand.length);
      const right = hand.filter(step.right);
      expect(right.length).toBeGreaterThan(0);
      expect(right.length).toBeLessThan(hand.length);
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
    const right = (name: string) => {
      const { step } = steps.find((s) => s.name === name)!;
      if (step.kind === "choose") return step.options[step.right]!.en;
      return step.kind === "tell" ? null : step.hand!.filter(step.right).join(" ");
    };
    expect(["groups 2", "groups 4", "wild 2", "wild 3", "wild 4", "turn 2", "turn 4", "biriba 1", "biriba 2", "biriba 3", "closing 3"].map(right)).toEqual([
      "9S TS JS QS", "No", "Yes", "No", "Yes", "TD", "8H", null, "100", "400", "-50",
    ]);
  });
});

describe("biriba advice", () => {
  const whys: Why[] = [
    { kind: "pileFits", cards: ["7S", JOKER] }, { kind: "pileGrows", count: 1 }, { kind: "pileGrows", count: 4 }, { kind: "pileNoUse" }, { kind: "cannotTake" }, { kind: "pass" },
    { kind: "biriba", clean: true }, { kind: "biriba", clean: false }, { kind: "takesBiribaki" }, { kind: "emptying" }, { kind: "grows", size: 5 }, { kind: "opens" }, { kind: "closes" },
    { kind: "safe", instead: "7S" }, { kind: "alone" },
  ];
  it.each(["en", "el"] as const)("has a sentence for every reason and move: %s", (language) => {
    const b = words[language];
    for (const why of whys) {
      const text = whyText(why, b);
      expect(text).toMatch(/[.!]$/);
      expect(text).not.toMatch(/undefined|NaN|null|\s\s/);
      marks(text);
    }
    for (const action of [{ type: "draw" }, { type: "take" }, { type: "pass" }, { type: "lay", to: null, cards: ["7S"] }, { type: "lay", to: 2, cards: ["7S"] }, { type: "discard", card: "7S" }] as const) {
      expect(moveText({ ...action } as never, b)).not.toMatch(/undefined|^$/);
    }
  });
});

describe("the hand", () => {
  it("is sorted by suit or by rank, with a name for every copy", () => {
    const hand = "XX 9S 3H AS 9S 2D 9H".split(" ") as Card[];
    expect(sortHand(hand, "suit").map((h) => h.card).join(" ")).toBe("9S 9S AS 3H 9H 2D XX");
    expect(sortHand(hand, "rank").map((h) => h.card).join(" ")).toBe("3H 9S 9S 9H AS 2D XX");
    expect(new Set(sortHand(hand, "rank").map((h) => h.key)).size).toBe(hand.length);
  });
});
