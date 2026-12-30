import { seededRandom } from "@cards/core";
import { describe, expect, it } from "vitest";
import { DECK, type State, agonia, isSpecial } from "../src/index.ts";
import { attempt, play, playRandomGames, table } from "./helpers.ts";

const code = (state: State, move: string, seat?: number) => {
  const r = attempt(state, move, seat);
  return r.ok ? "ok" : r.code;
};
const legal = (state: State) => agonia.viewFor(state, state.turn).legal!;

describe("the deal", () => {
  it.each([2, 3, 4])("gives %i players 7 cards and turns up a plain one", (seats) => {
    for (let seed = 0; seed < 300; seed++) {
      const s = agonia.create({}, seededRandom(seed), seats);
      expect(s.hands.map((h) => h.length)).toEqual(Array(seats).fill(7));
      expect(isSpecial(s.pile[0]!)).toBe(false);
      expect(s.deck).toHaveLength(51 - 7 * seats);
      expect(s.turn).toBe((s.dealer + 1) % seats);
    }
  });
});

describe("a turn", () => {
  const start = table(["4H 9C KD", "5S 6S 2H", "3C 4C 5C"], "JH");
  it("refuses what is not allowed", () => {
    expect(code(start, "4H", 1)).toBe("notYourTurn");
    expect(code(start, "5S")).toBe("cardNotInHand");
    expect(code(start, "KD")).toBe("doesNotFit");
    expect(code(start, "pass")).toBe("drawFirst");
  });
  it("lets me draw one card even if I could play, and then play or pass", () => {
    const drawn = play(start, "draw");
    expect([drawn.turn, drawn.hands[0]!.length]).toEqual([0, 4]);
    expect(code(drawn, "draw")).toBe("alreadyDrew");
    expect(code(drawn, "4H")).toBe("ok");
    expect(play(drawn, "pass").turn).toBe(1);
  });
  it("starts afresh for the next player", () => expect(legal(play(start, "draw pass")).draw).toBe(1));
  it("only shows me what I drew", () => {
    const drawn = play(start, "draw");
    expect(agonia.viewFor(drawn, 0).drawn).toEqual([drawn.hands[0]!.at(-1)]);
    expect(agonia.viewFor(drawn, 1).drawn).toEqual([]);
    expect(play(drawn, "pass").drawn).toEqual([]);
  });
});

describe("special cards", () => {
  it("each 7 adds two cards, and a 7 answers a 7", () => {
    let s = play(table(["7H KD 2D", "7S 3C 4C", "7C 5C 6C", "2S 3S 4S"], "JH"), "7H 7S 7C");
    expect([s.turn, s.due]).toEqual([3, 6]);
    expect(legal(s)).toEqual({ cards: [], draw: 6, pass: false });
    expect(code(s, "pass")).toBe("mustAnswer");
    expect(code(s, "2S")).toBe("doesNotFit");
    s = play(s, "draw");
    expect([s.turn, s.due, s.hands[3]!.length]).toEqual([3, 0, 9]);
    // The turn goes on, with a card to draw as always.
    expect(legal(s).draw).toBe(1);
  });
  it("a 7 found after drawing counts as a new one", () => {
    const s = play(table(["7H KD 2D", "3C 4C", "5C 6C"], "JH", { deck: ["KS", "2S", "7D"] }), "7H draw 7D");
    expect([s.turn, s.due]).toEqual([2, 2]);
  });
  it("a 7 may be kept, and the cards drawn", () => {
    const s = table(["7H KD 2D", "7S 4C"], "JH");
    expect(legal(play(s, "7H"))).toEqual({ cards: ["7S"], draw: 2, pass: false });
  });
  it("an 8 plays again, as often as there are 8s", () => {
    const s = play(table(["8H 8S KS 2D", "5S 6S"], "JH"), "8H 8S KS");
    expect([s.turn, s.hands[0]]).toEqual([1, ["2D"]]);
    expect(play(table(["8H KS 2D", "5S 6S"], "JH"), "8H draw pass").turn).toBe(1);
  });
  it.each([[2, 0], [3, 2], [4, 2]])("a 9 skips a player, with %i players", (seats, turn) =>
    expect(play(table(["9H KS 2D", "5S 6S", "3S 4S", "TS JS"].slice(0, seats), "JH"), "9H").turn).toBe(turn));
  it("an ace names the suit", () => {
    const s = play(table(["AS KS 2D", "5C 6S AH"], "JH"), "AS>C");
    expect([s.suit, legal(s).cards]).toEqual(["C", ["5C"]]);
    expect(play(s, "5C").suit).toBe("C");
  });
});

describe("the end of a round", () => {
  it("comes when somebody has no cards", () => {
    const s = play(table(["4H", "AH KC 7D", "4S"], "JH"), "4H");
    expect(s.phase).toBe("handOver");
    expect(s.results).toEqual([{ out: 0, hands: [[], ["AH", "KC", "7D"], ["4S"]], points: [0, 28, 4] }]);
    expect(agonia.outcome(s)).toBeNull();
    const next = agonia.apply(s, 2, { type: "nextHand" }, seededRandom(3));
    expect(next.ok && [next.value.dealer, next.value.turn, next.value.deal, next.value.scores]).toEqual([0, 1, 2, [0, 28, 4]]);
  });
  it("can't be a special card", () => {
    const s = table(["8H", "5S 6S"], "JH");
    expect(legal(s)).toEqual({ cards: [], draw: 1, pass: false });
    expect(code(s, "8H")).toBe("doesNotFit");
  });
  it("comes when nobody can move and nothing is left to draw", () => {
    const all = DECK.filter((c) => c !== "JH" && c[1] !== "H" && c[0] !== "J" && c[0] !== "A");
    const s = { ...table([all.slice(0, 18).join(" "), all.slice(18).join(" ")], "JH"), deck: [], pile: ["JH"] } as State;
    expect(legal(s)).toEqual({ cards: [], draw: null, pass: true });
    const end = play(s, "pass pass");
    expect([end.phase, end.results[0]!.out]).toEqual(["gameOver", null]);
    expect(Math.min(...end.scores)).toBeGreaterThan(0);
  });
});

describe("the end of the game", () => {
  const last = (scores: number[]) => play(table(["4H", "KC", "4S"], "JH", { scores }), "4H");
  it("comes at 100 points, and the fewest win", () => {
    const s = last([40, 95, 20]);
    expect([s.phase, s.winner, s.scores]).toEqual(["gameOver", 2, [40, 105, 24]]);
    expect(agonia.outcome(s)).toEqual({ places: [2, 3, 1], scores: [40, 105, 24] });
    expect(last([40, 89, 20]).phase).toBe("handOver");
    expect(last([40, 90, 20]).phase).toBe("gameOver");
  });
  it("waits while two share the fewest", () => expect(last([24, 95, 20]).phase).toBe("handOver"));
  it("lets players share the other places", () => expect(agonia.outcome(last([100, 90, 20]))!.places).toEqual([2, 2, 1]));
});

it("the pile becomes a new pack, but its top card stays", () => {
  const s = play(table(["4H KD 2D", "5S 6S"], "JH", { deck: [] }), "draw");
  expect(s.pile).toEqual(["JH"]);
  expect(s.deck).toHaveLength(52 - 1 - 4 - 2);
  expect(s.last).toEqual({ type: "draw", seat: 0, count: 1, forced: false, shuffled: true });
});

it.each([2, 3, 4])("random games with %i players never lose a card, and always end", (seats) => {
  playRandomGames(12, seats, (s) => {
    const all = [...s.hands.flat(), ...s.deck, ...s.pile];
    if (all.length !== 52 || new Set(all).size !== 52) throw new Error("cards are missing");
    if (s.phase === "playing" && s.hands.some((h) => h.length === 0)) throw new Error("an empty hand plays on");
  });
});

it("only accepts what an action may be", () => {
  const parse = (x: unknown) => { const r = agonia.parseAction(x); return r.ok ? r.value : null; };
  expect(parse({ type: "play", card: "KS", suit: "H", more: 1 })).toEqual({ type: "play", card: "KS" });
  expect(parse({ type: "play", card: "AS", suit: "H" })).toEqual({ type: "play", card: "AS", suit: "H" });
  expect(parse({ type: "draw", count: 9 })).toEqual({ type: "draw" });
  for (const bad of [null, [], {}, { type: "play" }, { type: "play", card: "1S" }, { type: "play", card: "AS" }, { type: "play", card: "AS", suit: "X" }]) expect(parse(bad)).toBeNull();
  expect(agonia.parseOptions({ x: 1 }).ok).toBe(false);
});

it("the clock starts again when I play again", () => {
  const s = table(["8H KS 2D", "5S 6S"], "JH");
  expect(agonia.turnId(play(s, "draw"))).toBe(agonia.turnId(s));
  expect(agonia.turnId(play(s, "8H"))).not.toBe(agonia.turnId(s));
});
