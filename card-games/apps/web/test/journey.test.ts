import { OPTION_VALUES } from "@cards/pilotta";
import { describe, expect, it } from "vitest";
import { ALL_STARS, STOPS, countStars, earn, isOpen, parseProgress, savedStars, setOut, starsFor, stopOf } from "../src/pilotta/journey.ts";

describe("journey", () => {
  it("gives stars for wins only, by how much", () => {
    expect(starsFor(155, 20, false)).toBe(0);
    expect([1, 39, 40, 79, 80].map((lead) => starsFor(160, 160 - lead, true))).toEqual([1, 1, 2, 2, 3]);
    // Both sides can pass the target, and the winner is not always ahead by points alone.
    expect(starsFor(155, 160, true)).toBe(1);
  });

  it("opens stops one after another", () => {
    const open = (stars: Record<string, number>) => STOPS.filter((_, i) => isOpen(stars, i)).map((s) => s.id);
    expect(open({})).toEqual(["polis"]);
    expect(open({ polis: 1 })).toEqual(["polis", "paphos"]);
    expect(open(Object.fromEntries(STOPS.map((s) => [s.id, 3])))).toHaveLength(STOPS.length);
  });

  it("has stops the server can open, with different names at each table", () => {
    expect(new Set(STOPS.map((s) => s.id)).size).toBe(STOPS.length);
    for (const { target, rivals } of STOPS) {
      expect(OPTION_VALUES.target).toContain(target);
      for (const language of ["en", "el"] as const) expect(rivals[0].name[language]).not.toBe(rivals[1].name[language]);
    }
  });

  it("ignores saved progress that makes no sense", () => {
    for (const text of [null, "", "nonsense", "null", "[]", '{"stars":7}', '{"stars":{"polis":99,"atlantis":3},"game":5}']) expect(parseProgress(text)).toEqual({ stars: {}, game: null });
    expect(parseProgress('{"stars":{"polis":2}}').stars).toEqual({ polis: 2 });
  });

  it("keeps the best result and knows which table belongs to which stop", () => {
    earn("polis", 2);
    earn("polis", 1);
    earn("paphos", 0);
    expect(savedStars()).toEqual({ polis: 2 });
    expect(countStars(savedStars())).toBe(2);
    expect(ALL_STARS).toBe(21);
    setOut("TABLE", "paphos");
    expect(stopOf("TABLE")?.id).toBe("paphos");
    expect(stopOf("OTHER")).toBeUndefined();
  });
});
