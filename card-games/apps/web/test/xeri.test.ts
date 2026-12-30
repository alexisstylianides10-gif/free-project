import { type Card, SUITS, type Why, isCard } from "@cards/xeri";
import { describe, expect, it } from "vitest";
import { moveText, whyText } from "../src/xeri/advice.ts";
import { LESSONS } from "../src/xeri/lessons.ts";
import { sortHand } from "../src/xeri/sort.ts";
import { words } from "../src/xeri/words.ts";

const steps = LESSONS.flatMap((l) => l.steps.map((step, i) => ({ name: `${l.id} ${i + 1}`, step })));
const marks = (text: string) => {
  for (const [, mark] of text.matchAll(/\{(.*?)\}/g)) expect(SUITS).toContain(mark);
  for (const [, list] of text.matchAll(/\[(.*?)\]/g)) for (const card of list!.split(" ")) expect(isCard(card), card).toBe(true);
};

describe("xeri lessons", () => {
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
      "9D", "It stays on top, and the next player goes", "JH 8D", "It lies there and can be taken", "8C", "20", "AS QD 2C TD", "4", "KD",
    ]);
  });
});

it.each(["en", "el"] as const)("there is a sentence for every reason and move: %s", (language) => {
  const x = words[language];
  const whys: Why[] = [
    { kind: "onlyCard" }, { kind: "xeri", points: 10 }, { kind: "match", count: 5, points: 0 }, { kind: "match", count: 5, points: 1 }, { kind: "jack", count: 7, points: 4 },
    { kind: "jack", count: 2, points: 1 }, { kind: "allGone" }, { kind: "nearlyGone" }, { kind: "pair" }, { kind: "saveJack" }, { kind: "average" },
  ];
  for (const why of whys) expect(whyText(why, x)).toMatch(/[.!]$/);
  for (const why of whys) expect(whyText(why, x)).not.toMatch(/undefined|NaN|null|\s\s|=>/);
  marks(moveText({ type: "play", card: "TH" }, x));
});

it("equal ranks lie together in the hand", () => {
  expect(sortHand("KS 2H JD 2S AH JC".split(" ") as Card[]).join(" ")).toBe("AH 2S 2H JD JC KS");
});
