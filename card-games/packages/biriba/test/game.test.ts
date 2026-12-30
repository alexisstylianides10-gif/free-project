import { seededRandom } from "@cards/core";
import { describe, expect, it } from "vitest";
import { type State, biriba, bonusOf, pointsIn } from "../src/index.ts";
import { cards, group, options, playRandomGames, position, put, refused, run, throws } from "./helpers.ts";

const REST = ["4D 6H 9H", "5D 7H TH", "4C 6S 9S"];
const BIRIBA_H = "4H 5H 6H 7H 8H 9H TH";

describe("the deal", () => {
  it.each([4, 2])("gives %i players 11 cards each and puts two packets aside", (seats) => {
    const state = biriba.create(options(), seededRandom(5), seats);
    expect(state.hands.map((h) => h.length)).toEqual(Array(seats).fill(11));
    expect(state.packets.map((p) => p.length)).toEqual([11, 11]);
    expect(state.deck.length).toBe(108 - 11 * seats - 22 - 1);
    expect(state.turn).toBe((state.dealer + 1) % seats);
  });
  it("has no kozi when a joker is turned over, and a 2 counts for its suit", () => {
    const state = position({ hands: ["4S 5S", ...REST], pile: "XX", turned: "XX" });
    expect(biriba.viewFor(state, 0).kozi).toBe(null);
    expect(biriba.viewFor({ ...state, turned: "2H" }, 0).kozi).toBe("H");
  });
});

describe("a turn", () => {
  it("is draw, put down, discard, and passes to the right", () => {
    let state = position({ hands: ["4S 5S 6S KD QC", ...REST] });
    expect(refused(state, throws("KD"))).toBe("wrongPhase");
    state = run(state, { type: "draw" });
    expect(refused(state, { type: "draw" })).toBe("wrongPhase");
    state = run(state, put("4S 5S 6S"), throws("KD"));
    expect(state.turn).toBe(1);
    expect(state.pile).toEqual(["9C", "KD"]);
    expect(state.groups[0]).toHaveLength(1);
  });
  it("lets four players take the whole pile for nothing", () => {
    const state = run(position({ hands: ["4S 5S 6S KD QC", ...REST], pile: "9C 3D JH" }), { type: "take" });
    expect(state.hands[0]).toHaveLength(8);
    expect(state.pile).toEqual([]);
    expect(run(state, throws("JH")).pile).toEqual(["JH"]);
  });
  it("does not let a single card go straight back, nor its twin", () => {
    const state = run(position({ hands: ["9C 5S KD", ...REST], pile: "9C" }), { type: "take" });
    expect(refused(state, throws("9C"))).toBe("cannotDiscard");
    expect(refused(state, throws("KD"))).toBe(null);
    // It could not end the turn at all, so it can't be taken.
    expect(refused(position({ hands: ["9C", ...REST], pile: "9C" }), { type: "take" })).toBe("cannotTake");
  });
  it("keeps the last two cards of a team without a biriba", () => {
    const state = run(position({ hands: ["4S 5S 6S 7S KD", ...REST], deck: "3D" }), { type: "draw" });
    expect(refused(state, put("4S 5S 6S 7S"))).toBe(null);
    const short = run(position({ hands: ["4S 5S 6S 7S", ...REST], deck: "3D" }), { type: "draw" });
    expect(refused(short, put("4S 5S 6S 7S"))).toBe("needsBiriba");
    expect(refused(short, put("4S 5S 6S"))).toBe(null);
  });
  it("asks which end a wild card goes to", () => {
    const state = run(position({ hands: ["6D 7D XX KD QC", ...REST] }), { type: "draw" });
    expect(refused(state, put("6D 7D XX"))).toBe("chooseEnd");
    expect(run(state, put("6D 7D XX", null, 5)).groups[0][0]!.cards).toEqual(["XX", "6D", "7D"]);
  });
  it("adds only to the player's own team", () => {
    const state = run(position({ hands: ["7S KD QC", ...REST], groups: [["4D 5D 6D"], ["4S 5S 6S"]] }), { type: "draw" });
    expect(refused(state, put("7S", 0))).toBe("notAGroup");
    expect(refused(state, put("7S", 1))).toBe("notAGroup");
  });
  it("refuses other players and cards that are not in hand", () => {
    const state = run(position({ hands: ["4S 5S KD QC", ...REST] }), { type: "draw" });
    expect(biriba.apply(state, 1, throws("4D"), () => 0)).toEqual({ ok: false, code: "notYourTurn" });
    expect(refused(state, throws("AH"))).toBe("cardNotInHand");
    expect(refused(state, put("4S 5S 6S"))).toBe("cardNotInHand");
  });
});

describe("two players and the pile", () => {
  const two = (hand: string, pile: string, mine: string[] = []) => position({ seats: 2, hands: [hand, "4D 6H 9H"], pile, groups: [mine, []] });
  it("take it only to put one of its cards down", () => {
    expect(refused(two("4S 5S KD QC", "9C 3D"), { type: "take" })).toBe("cannotTake");
    const state = run(two("4S 5S KD QC", "9C 6S 3D"), { type: "take" });
    expect(refused(state, throws("KD"))).toBe("useThePile");
    expect(refused(run(state, put("4S 5S 6S")), throws("KD"))).toBe(null);
  });
  it("may add it to a group on the table", () => {
    const state = run(two("KD QC", "9C 7S 3D", ["4S 5S 6S"]), { type: "take" });
    expect(refused(run(state, put("7S", 0)), throws("KD"))).toBe(null);
  });
  it("can't spend the cards they need for it on something else", () => {
    const state = run(two("4S 5S 4H 4C KD QC", "9C 6S 3D"), { type: "take" });
    expect(refused(state, put("4S 4H 4C"))).toBe("useThePile");
  });
});

describe("the biribaki", () => {
  it("is picked up at once by whoever puts down the last card, and the turn goes on", () => {
    let state = run(position({ hands: ["JH 4S 5S", ...REST], deck: "6S", groups: [[BIRIBA_H], []] }), { type: "draw" }, put("4S 5S 6S"), put("JH", 0));
    expect(state.hands[0]).toHaveLength(11);
    expect(state.phase).toBe("play");
    expect(state.turn).toBe(0);
    expect(biriba.viewFor(state, 1).biribaki).toEqual([0, null]);
    state = run(state, throws(state.hands[0]!.find((c) => c !== "XX")!));
    expect(state.turn).toBe(1);
  });
  it("is picked up after a last discard, for the next turn", () => {
    const state = run(position({ hands: ["JH", ...REST], deck: "3C KD", groups: [[BIRIBA_H], []] }), { type: "draw" }, put("JH", 0), throws("KD"));
    expect(state.hands[0]).toHaveLength(11);
    expect(state.turn).toBe(1);
    expect(state.biribaki[0]).toEqual({ seat: 0, fresh: true });
  });
  it("goes to one player of each team only, and closing takes a discard", () => {
    const state = run(position({ hands: ["JH QH", ...REST], deck: "KH", groups: [[BIRIBA_H], []], extra: { biribaki: [{ seat: 2, fresh: false }, null] } }), { type: "draw" });
    expect(refused(state, put("JH QH KH", 0))).toBe("keepOne");
    const closed = run(state, put("JH QH", 0), throws("KH"));
    expect(closed.phase).toBe("handOver");
    expect(closed.results[0]!.closer).toBe(0);
  });
});

describe("the end of the hand", () => {
  // Section 9 of RULES-BIRIBA.md.
  it("scores the example in the rules", () => {
    const state = run(
      position({
        hands: ["3C", "JD 2D 3D", "", ""],
        deck: "8D",
        turned: "9H",
        groups: [[BIRIBA_H, "KS KS KH KH KD KD XX"], ["QS KS AS".replace("KS", "XX")]],
        extra: { biribaki: [{ seat: 0, fresh: false }, null] },
      }),
      { type: "draw" },
    );
    // A real K of spades is not left: both are in the set, so a wild card stands in for it here.
    const end = run({ ...state, hands: [cards("3C"), cards("JD 2D 3D"), [], []] }, throws("3C"));
    const [a, b] = end.results[0]!.sheet;
    expect(a).toEqual({ biribas: 550, table: 130, hand: 0, closing: 100, biribaki: 0, total: 780 });
    expect(b).toEqual({ biribas: 0, table: 10 + 15 + 20, hand: -25, closing: 0, biribaki: -100, total: -80 });
  });
  it("does not count a biribaki nobody has played from, but takes 100 for it", () => {
    const state = position({
      hands: ["3C 4C", "", "", ""],
      groups: [[BIRIBA_H], ["4S 5S 6S 7S 8S 9S TS"]],
      extra: { biribaki: [{ seat: 0, fresh: false }, { seat: 1, fresh: true }], phase: "play" },
    });
    state.hands = [cards("3C"), cards("AS AH KD"), [], cards("5C")];
    const [, b] = run(state, throws("3C")).results[0]!.sheet;
    expect(b).toMatchObject({ hand: -5, biribaki: -100 });
  });
  it("gives every kind of biriba its value", () => {
    const run13 = "A 2 3 4 5 6 7 8 9 T J Q K".split(" ");
    const suited = (s: string, wild = false) => group(run13.map((r) => (wild && r === "9" ? "XX" : r + s)).join(" "), 1);
    expect(["4S 5S 6S 7S 8S 9S", "4S 5S 6S 7S 8S 9S TS", "4S 5S XX 7S 8S 9S TS", BIRIBA_H, "4H 5H XX 7H 8H 9H TH", "9S 9S 9H 9H 9D 9D 9C", "9S 9S 9H 9H 9D 9D XX"].map((g) => bonusOf(group(g), "H"))).toEqual([0, 200, 100, 400, 200, 300, 150]);
    expect([suited("S"), suited("S", true), suited("H"), suited("H", true)].map((g) => bonusOf(g, "H"))).toEqual([1000, 500, 2000, 1000]);
    expect(bonusOf(suited("H"), null)).toBe(1000);
  });
  it("comes when everyone passes with nothing left to draw", () => {
    let state = position({ hands: ["3C 4C 9D", ...REST], deck: "" });
    expect(refused(position({ hands: ["3C 4C", ...REST] }), { type: "pass" })).toBe("cannotPass");
    expect(refused(state, { type: "draw" })).toBe("nothingToDraw");
    const pass = { type: "pass" } as const;
    state = run(state, pass, { type: "take" }, throws("4D"), pass, pass, pass);
    expect(state.phase).toBe("draw");
    state = run(state, pass);
    expect(state.phase).toBe("handOver");
    expect(state.results[0]!.closer).toBe(null);
    expect(state.results[0]!.sheet.map((s) => s.closing)).toEqual([0, 0]);
  });
  it.each([4, 2])("comes after three more turns each, however long %i players could go on", (seats) => {
    let state = position({ seats, hands: ["3C 4C 9D", "4D 6H 9H", ...REST.slice(1)].slice(0, seats), deck: "TD" });
    const other = (s: State) => throws(s.hands[s.turn]!.find((c) => c !== s.barred)!);
    state = run(state, { type: "draw" });
    state = run(state, other(state));
    let turns = 0;
    while (state.phase !== "handOver") {
      expect(biriba.viewFor(state, 0).turnsLeft).toBe(3 * seats - turns);
      // Two players can rarely take the pile, so they pass in between.
      if (seats === 4) state = run(state, { type: "take" });
      else state = { ...state, passes: 0 };
      state = seats === 4 ? run(state, other(state)) : run(state, { type: "pass" });
      turns++;
    }
    expect(turns).toBe(3 * seats);
  });
});

describe("the end of the game", () => {
  const ending = (scores: [number, number]) =>
    run(position({ hands: ["3C", "", "", ""], groups: [[], []], extra: { phase: "play", scores, biribaki: [{ seat: 0, fresh: false }, { seat: 1, fresh: false }] } }), throws("3C"));
  it("needs more than the target", () => {
    expect(ending([2900, 0]).phase).toBe("handOver");
    expect(ending([2905, 0])).toMatchObject({ phase: "gameOver", winner: 0, scores: [3005, 0] });
  });
  it("goes to the higher score, whoever closed, and on after a tie", () => {
    expect(ending([2905, 3100])).toMatchObject({ phase: "gameOver", winner: 1 });
    expect(ending([2905, 3005])).toMatchObject({ phase: "handOver", winner: null });
    expect(biriba.outcome(ending([2905, 3100]))).toEqual({ places: [2, 1, 2, 1], scores: [3005, 3100, 3005, 3100] });
  });
});

describe("input from outside", () => {
  it("is rebuilt or rejected", () => {
    expect(biriba.parseAction({ type: "lay", to: null, cards: ["4S", "XX", "6S"], low: 4, x: 1 })).toEqual({ ok: true, value: { type: "lay", to: null, cards: ["4S", "XX", "6S"], low: 4 } });
    for (const bad of [null, 1, {}, { type: "lay" }, { type: "lay", to: null, cards: [] }, { type: "lay", to: -1, cards: ["4S"] }, { type: "lay", to: 0.5, cards: ["4S"] }, { type: "lay", cards: ["4S"] }, { type: "lay", to: 0, cards: Array(14).fill("4S") }, { type: "lay", to: 0, cards: ["4X"] }, { type: "lay", to: 0, cards: ["4S"], low: "1" }, { type: "discard", card: "1S" }, { type: "discard" }]) {
      expect(biriba.parseAction(bad), JSON.stringify(bad)).toEqual({ ok: false, code: "badAction" });
    }
    expect(biriba.parseOptions(undefined)).toEqual({ ok: true, value: { target: 3000, sets: true } });
    for (const bad of [null, [], { target: 1 }, { sets: "no" }, { other: 1 }]) expect(biriba.parseOptions(bad).ok).toBe(false);
  });
  it("cannot name a group that is not there", () => {
    const state = run(position({ hands: ["4S 5S KD QC", ...REST] }), { type: "draw" });
    expect(refused(state, put("4S", 5))).toBe("notAGroup");
  });
});

describe("whole games", () => {
  it.each([[4, true], [2, true], [4, false]] as const)("keep all 108 cards and never get stuck: %i players, sets %s", (seats, sets) => {
    let hands = 0;
    playRandomGames(6, seats, (state) => {
      const all = [...state.hands.flat(), ...state.deck, ...state.packets.flat(), ...state.pile, ...state.groups.flat().flatMap((g) => g.cards)];
      if (all.length !== 108 || pointsIn(all) !== 960) throw new Error("cards were lost or copied");
      for (const g of state.groups.flat()) if (!sets && g.kind === "set") throw new Error("a set");
      state.known.forEach((k, seat) => k.forEach((c) => { if (!state.hands[seat]!.includes(c)) throw new Error("remembers a card that has gone"); }));
      hands = Math.max(hands, state.results.length);
    }, { sets });
    expect(hands).toBeGreaterThan(1);
  });
  it("never change a state they are given", () => {
    playRandomGames(1, 4, (state) => {
      const before = JSON.stringify(state);
      biriba.apply(state, state.turn, { type: "draw" }, () => 0);
      biriba.apply(state, state.turn, { type: "take" }, () => 0);
      expect(JSON.stringify(state)).toBe(before);
    });
  });
});
