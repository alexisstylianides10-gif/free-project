import { type Card, type Why, findDeclarations, scoreHand, SUITS } from "@cards/pilotta";
import { describe, expect, it } from "vitest";
import { whyText } from "../src/pilotta/advice.ts";
import { LESSONS } from "../src/pilotta/lessons.ts";
import { strings } from "../src/strings.ts";

const steps = LESSONS.flatMap((l) => l.steps.map((step, i) => ({ name: `${l.id} ${i + 1}`, step })));
const answers = (step: (typeof steps)[number]["step"]) => {
  if (step.kind === "pickAll") return step.hand;
  if (step.kind === "pick") return step.from === "trick" ? step.trick! : step.hand!;
  return [];
};

describe("lessons", () => {
  it.each(steps)("$name can be solved and can be got wrong", ({ step }) => {
    for (const cards of [answers(step), "cards" in step ? (step.cards ?? []) : []]) expect(new Set(cards).size).toBe(cards.length);
    if (step.kind === "pick" || step.kind === "pickAll") {
      const right = answers(step).filter(step.right);
      expect(right.length).toBeGreaterThan(0);
      expect(right.length).toBeLessThan(answers(step).length);
      if (step.kind === "pick") expect(right).toHaveLength(1);
    }
    if (step.kind === "choose") expect(step.options[step.right]).toBeDefined();
  });

  // The words name particular cards. These are the engine's answers.
  it("explains the answers the engine gives", () => {
    const right = (name: string) => {
      const { step } = steps.find((s) => s.name === name)!;
      return step.kind === "pick" || step.kind === "pickAll" ? answers(step).filter(step.right).join(" ") : null;
    };
    expect(right("tricks 3")).toBe("TS");
    expect(right("tricks 4")).toBe("JD");
    expect(right("trumps 2")).toBe("7H");
    expect(right("trumps 3")).toBe("9H");
    expect(right("allowed 1")).toBe("AS 8S");
    expect(right("allowed 2")).toBe("JH 8H");
    expect(right("allowed 3")).toBe("AS");
    expect(right("allowed 4")).toBe("JH 9H");
    expect(right("points 3")).toBe("TS");
    expect(right("points 4")).toBe("7S");
    expect(right("declarations 2")).toBe("JS TS 9S");
    expect(right("declarations 4")).toBe("KH QH");
    expect(findDeclarations("KS JS TS 9S 7S AD KD 8C".split(" ") as Card[]).map((d) => d.points)).toEqual([20]);
  });

  it("keeps score like the engine", () => {
    const options = { target: 301, contract: "reach", sixes: "bidders", defenderCapot: "25", failedPilotta: "defenders" } as const;
    const facts = { bidders: 0, bid: 100, multiplier: 1, tricksWon: [5, 3], declarations: [0, 0], pilotta: null, trumpJack: 0 } as const;
    expect(scoreHand({ ...facts, trickPoints: [112, 50] }, options).sheet[0].total).toBe(21);
    const failed = scoreHand({ ...facts, trickPoints: [98, 64] }, options);
    expect(failed.sheet.map((r) => r.total)).toEqual([0, 26]);
  });
});

describe("both languages", () => {
  const holds = { trump: "H", jack: true, nine: true, aces: 2, made: 0.78 } as const;
  const whys: Why[] = [
    { kind: "onlyCard" }, { kind: "drawTrumps", left: 3 }, { kind: "surePoint", trumpsLeft: 2 }, { kind: "surePoint", trumpsLeft: 0 },
    { kind: "leadCheap" }, { kind: "feedPartner", points: 10 }, { kind: "partnerHasIt" }, { kind: "takeLast", points: 24 }, { kind: "takeSure" },
    { kind: "trumpIn", led: "S" }, { kind: "goHigher" }, { kind: "throwCheap", points: 0 }, { kind: "throwCheap", points: 3 }, { kind: "allSame" }, { kind: "average" },
    { kind: "declare", points: 50 }, { kind: "bid", trumps: 4, ...holds }, { kind: "raise", ...holds }, { kind: "raise", ...holds, jack: false, nine: false, aces: 0 },
    { kind: "passWeak", trump: "C", points: 90, made: 0.2 }, { kind: "passPartner", made: 0.7 }, { kind: "passHigh" }, { kind: "close", made: 0.2 },
    { kind: "keepClosed", made: 0.4 }, { kind: "reopen", made: 0.9 },
  ];
  it.each(["en", "el"] as const)("has a sentence for every reason: %s", (language) => {
    for (const why of whys) {
      const text = whyText(why, strings[language]);
      expect(text).toMatch(/[.!]$/);
      expect(text).not.toMatch(/undefined|NaN|null|\s\s/);
    }
  });

  it("marks only real suits, and has no text missing", () => {
    for (const { step } of steps) {
      const texts = [step.text, ...("good" in step ? [step.good, step.bad] : []), ...(step.kind === "choose" ? step.options : [])];
      for (const text of texts) {
        for (const words of [text.en, text.el]) {
          expect(words.length).toBeGreaterThan(0);
          for (const [, mark] of words.matchAll(/\{(.*?)\}/g)) expect(SUITS).toContain(mark);
        }
      }
    }
  });
});
