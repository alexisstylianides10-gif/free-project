import { describe, expect, it } from "vitest";
import { type State, pilotta } from "../src/index.ts";
import { DECK, act, bid, calls, close, codeOf, newGame, pass, play, playAll, playRandomGames, reopen, withHands } from "./helpers.ts";

// Seat 0 holds spades J 9 A and a run of three hearts. Seat 1 has a run of
// four diamonds. Seat 2 has the K and Q of spades. Seat 3 has the rest.
const HANDS = ["JS 9S AS 7H 8H 9H AC TC", "KD QD JD TD AH 7C 8C 9C", "KS QS TH JH AD QC KC JC", "TS 8S 7S KH QH 9D 8D 7D"];

describe("deal (section 2)", () => {
  it("gives everyone 8 of the 32 cards", () => {
    const state = newGame();
    expect(state.hands.map((h) => h.length)).toEqual([8, 8, 8, 8]);
    expect(new Set(state.hands.flat())).toEqual(new Set(DECK));
  });
  it("can start with any dealer, and the player on the right speaks first", () => {
    const dealers = new Set<number>();
    for (let seed = 1; seed < 40; seed++) {
      const { dealer, turn } = newGame(seed);
      dealers.add(dealer);
      expect(turn).toBe((dealer + 1) % 4);
    }
    expect(dealers.size).toBe(4);
  });
});

describe("bidding (section 3)", () => {
  const start = () => withHands(HANDS);

  it("starts at 80 and goes up in tens to 820", () => {
    expect(codeOf(start(), 0, bid(70))).toBe("bidInvalid");
    expect(codeOf(start(), 0, bid(85))).toBe("bidInvalid");
    expect(codeOf(start(), 0, bid(830))).toBe("bidInvalid");
    expect(codeOf(start(), 0, bid(80))).toBe("ok");
    expect(codeOf(start(), 0, bid(820))).toBe("ok");
  });
  it("needs each bid to be higher, even in another suit", () => {
    const state = calls(start(), bid(90));
    expect(codeOf(state, 1, bid(90, "H"))).toBe("bidTooLow");
    expect(codeOf(state, 1, bid(100, "H"))).toBe("ok");
  });
  it("offers no bid above 820", () => {
    expect(pilotta.viewFor(calls(start(), bid(820)), 1).legal).toEqual({ phase: "bidding", minBid: null, canClose: true });
  });
  it("goes round counter-clockwise, one turn each", () => {
    const state = calls(start(), bid(80));
    expect(state.turn).toBe(1);
    expect(codeOf(state, 2, pass)).toBe("notYourTurn");
  });
  it("lets you bid again after passing (Q2)", () => {
    const state = calls(start(), pass, bid(80), pass, pass, bid(90, "S"));
    expect(state.contract).toMatchObject({ seat: 0, points: 90 });
  });
  it("lets you outbid your own partner", () => {
    expect(calls(start(), bid(80), pass, bid(90, "H")).contract).toMatchObject({ seat: 2, trump: "H" });
  });
  it("ends after three passes in a row", () => {
    let state = calls(start(), bid(80), pass, pass);
    expect(state.phase).toBe("bidding");
    state = calls(state, pass);
    expect(state.phase).toBe("playing");
    expect(state.contract).toEqual({ seat: 0, points: 80, trump: "S", multiplier: 1 });
  });
  it("still gives the fourth player a turn after three opening passes", () => {
    expect(calls(start(), pass, pass, pass, bid(80, "D")).contract).toMatchObject({ seat: 3 });
  });
  it("deals again with the next dealer when all four pass", () => {
    const state = calls(start(), pass, pass, pass, pass);
    expect(state).toMatchObject({ phase: "bidding", dealer: 0, turn: 1, deal: 2, scores: [0, 0], calls: [], results: [] });
  });
});

describe("closed game (section 4)", () => {
  const start = () => withHands(HANDS);

  it("is only for the defenders, on their turn, against a bid", () => {
    expect(codeOf(start(), 0, close)).toBe("cannotClose");
    const state = calls(start(), bid(80));
    expect(codeOf(state, 3, close)).toBe("notYourTurn");
    expect(codeOf(calls(state, pass), 2, close)).toBe("cannotClose");
    expect(codeOf(state, 1, close)).toBe("ok");
  });
  it("doubles, stops the bidding and asks the bidder first", () => {
    const state = calls(start(), bid(80), close);
    expect(state).toMatchObject({ phase: "closed", turn: 0, contract: { multiplier: 2 } });
    expect(codeOf(state, 0, bid(90))).toBe("wrongPhase");
  });
  it("then asks the bidder's partner, then starts", () => {
    let state = calls(start(), bid(80), close, pass);
    expect(state).toMatchObject({ phase: "closed", turn: 2 });
    state = calls(state, pass);
    expect(state).toMatchObject({ phase: "playing", turn: 0, contract: { multiplier: 2 } });
  });
  it("can be reopened by either bidder for four times", () => {
    for (const actions of [[reopen], [pass, reopen]]) {
      expect(calls(start(), bid(80), close, ...actions)).toMatchObject({ phase: "playing", contract: { multiplier: 4 } });
    }
  });
  it("cannot be reopened unless it was closed", () => {
    expect(codeOf(calls(start(), bid(80)), 1, reopen)).toBe("wrongPhase");
  });
});

const playing = (trump: "S" | "H" | "D" | "C" = "S") => calls(withHands(HANDS), bid(80, trump), pass, pass, pass);

describe("playing (section 6)", () => {
  it("is led by the dealer's right, whoever won the bidding (Q4)", () => {
    expect(calls(withHands(HANDS), pass, bid(80, "D"), pass, pass, pass)).toMatchObject({ phase: "playing", turn: 0 });
  });
  it("refuses cards you do not hold, may not play, or play out of turn", () => {
    expect(codeOf(playing(), 0, play("KS"))).toBe("cardNotInHand");
    expect(codeOf(playing(), 1, play("KD"))).toBe("notYourTurn");
    const state = playAll(playing(), "7H");
    expect(codeOf(state, 1, play("KD"))).toBe("cardNotAllowed");
    expect(codeOf(state, 1, play("AH"))).toBe("ok");
  });
  it("gives the next lead to the winner", () => {
    const state = playAll(playing(), "7H AH TH KH");
    expect(state).toMatchObject({ turn: 1, trick: [], hands: [{ length: 7 }, { length: 7 }, { length: 7 }, { length: 7 }] });
  });
});

describe("declaring (section 7)", () => {
  const declare = (...picks: number[]) => ({ type: "declare", picks }) as const;

  it("is offered on your first turn and can be declined", () => {
    const state = playing();
    expect(pilotta.viewFor(state, 0).legal).toMatchObject({ declarations: [{ points: 20 }] });
    const declined = playAll(state, "7H");
    expect(declined.announced[0]).toEqual([]);
  });
  it("shows only the points at first, then the winners' cards in the second trick", () => {
    let state = act(playing(), 0, declare(0));
    state = playAll(state, "7H");
    state = act(state, 1, declare(0));
    let view = pilotta.viewFor(state, 3);
    expect(view.announced).toEqual([[20], [50], [], []]);
    expect(view.shown).toEqual([]);
    state = playAll(state, "AH TH KH");
    view = pilotta.viewFor(state, 3);
    expect(view.shown).toEqual([{ seat: 1, declaration: { kind: "run", points: 50, cards: ["KD", "QD", "JD", "TD"] } }]);
    expect(view.announced).toEqual([[20], [50], [], []]);
  });
  it("is over once you play your first card", () => {
    const state = playAll(playing(), "AC 7C QC");
    expect(codeOf(state, 0, declare(0))).toBe("notYourTurn");
    const second = playAll(playing(), "7H AH TH KH");
    expect(pilotta.viewFor(second, 1).legal).toMatchObject({ declarations: [] });
    expect(codeOf(second, 1, declare(0))).toBe("cannotDeclare");
  });
  it("refuses what you do not have, repeats and second attempts", () => {
    expect(codeOf(playing(), 0, declare(1))).toBe("cannotDeclare");
    expect(codeOf(playing(), 0, declare(0, 0))).toBe("cannotDeclare");
    expect(codeOf(playing(), 0, declare())).toBe("cannotDeclare");
    expect(codeOf(act(playing(), 0, declare(0)), 0, declare(0))).toBe("cannotDeclare");
  });
});

describe("a whole hand", () => {
  // Worked out by hand from RULES.md:
  // 1 7H AH TH KH -> seat 1, 25    5 AC 8C KC TS -> seat 3, 25
  // 2 KD AD 9D 9S -> seat 0, 29    6 QH 8H TD JH -> seat 3, 15
  // 3 JS 7C QS 7S -> seat 0, 23    7 8D 9H JD JC -> seat 1, 4
  // 4 AS QD KS 8S -> seat 0, 18    8 9C QC 7D TC -> seat 0, 13 + 10
  const LINE = "7H AH TH KH KD AD 9D 9S JS 7C QS 7S AS QD KS 8S AC 8C KC TS QH 8H TD JH 8D 9H JD JC 9C QC 7D TC";

  it("says pilotta with the first card and re-pilotta with the second (section 8)", () => {
    const at = (n: number) => pilotta.viewFor(playAll(playing(), LINE.split(" ").slice(0, n).join(" ")), 1).pilotta;
    expect(at(10)).toBe(null);
    expect(at(11)).toEqual({ seat: 2, said: "pilotta" });
    expect(at(14)).toEqual({ seat: 2, said: "pilotta" });
    expect(at(15)).toEqual({ seat: 2, said: "rePilotta" });
  });

  it("is scored and leads to the next deal", () => {
    let state = playing();
    state = playAll(state, LINE);
    const [result] = state.results;
    expect(result!.trickPoints).toEqual([93, 69]);
    expect(result).toMatchObject({ made: true, reached: 113, capot: null });
    // 8 bid + 9 tricks + 2 pilotta, against 7 tricks.
    expect(state.scores).toEqual([19, 7]);
    expect(state.phase).toBe("handOver");
    expect(codeOf(state, 0, play("7H"))).toBe("wrongPhase");
    expect(act(state, 2, { type: "nextHand" })).toMatchObject({ phase: "bidding", dealer: 0, turn: 1, deal: 2, scores: [19, 7] });
  });

  it("ends the game at the target", () => {
    const state = playAll({ ...playing(), scores: [282, 300] }, LINE);
    expect(state).toMatchObject({ phase: "gameOver", scores: [301, 307], winner: 1 });
    expect(codeOf(state, 0, { type: "nextHand" })).toBe("wrongPhase");
  });
});

describe("any game", () => {
  it("keeps its totals right and never changes an earlier state", { timeout: 30_000 }, () => {
    const capots = new Set<number>();
    let hands = 0;
    let before: { state: State; copy: string } | null = null;
    playRandomGames(60, (state) => {
      if (before && JSON.stringify(before.state) !== before.copy) throw new Error("an earlier state was changed");
      before = { state, copy: JSON.stringify(state) };
      const all = [...state.hands.flat(), ...state.trick.map((p) => p.card), ...state.tricks.flat().map((p) => p.card)];
      if (new Set(all).size !== 32) throw new Error("a card was lost or copied");
      if (state.phase !== "handOver" && state.phase !== "gameOver") return;
      const last = state.results.at(-1)!;
      hands++;
      if (last.capot !== null) capots.add(last.capot);
      expect(last.trickPoints[0] + last.trickPoints[1]).toBe(162);
      const sum = (team: 0 | 1) => state.results.reduce((s, r) => s + r.sheet[team].total, 0);
      expect(state.scores).toEqual([sum(0), sum(1)]);
      expect(last.sheet[0].tricks + last.sheet[1].tricks).toBe(last.capot === null ? 16 : 25);
    });
    expect(hands).toBeGreaterThan(200);
    expect(capots.size).toBeGreaterThan(0);
  });
});

describe("untrusted input", () => {
  it("rejects anything that is not an action", () => {
    for (const bad of [
      null, undefined, 1, "pass", [], {}, { type: "win" }, { type: "bid" }, { type: "bid", points: "80", trump: "S" },
      { type: "bid", points: 80, trump: "X" }, { type: "bid", points: NaN, trump: "S" }, { type: "bid", points: 80.5, trump: "S" },
      { type: "play", card: "1S" }, { type: "play", card: ["7S"] }, { type: "declare", picks: "0" },
      { type: "declare", picks: [0.5] }, { type: "declare", picks: Array(99).fill(0) }, { type: "__proto__" },
    ]) {
      expect(pilotta.parseAction(bad)).toEqual({ ok: false, code: "badAction" });
    }
  });
  it("drops extra fields", () => {
    expect(pilotta.parseAction({ type: "pass", note: "I have the JS" })).toEqual({ ok: true, value: { type: "pass" } });
  });
  it("fills in and checks options", () => {
    expect(pilotta.parseOptions(undefined)).toEqual({
      ok: true,
      value: { target: 301, contract: "reach", sixes: "bidders", defenderCapot: "25", failedPilotta: "defenders" },
    });
    for (const bad of [{ target: 5 }, { cheat: true }, [], "x", null]) expect(pilotta.parseOptions(bad).ok).toBe(false);
  });
});
