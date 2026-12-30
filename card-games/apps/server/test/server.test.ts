import { SELF } from "cloudflare:test";
import type { View } from "@cards/pilotta";
import { describe, expect, it } from "vitest";

interface Body {
  code?: string;
  table?: string;
  token: string;
  seat: number;
  players: { kind: string; name?: string; here?: boolean; host?: boolean }[];
  view: View;
}

async function call(method: string, path: string, options: { token?: string; body?: unknown } = {}) {
  const response = await SELF.fetch(`https://x/api/tables${path}`, {
    method,
    headers: options.token ? { authorization: `Bearer ${options.token}` } : {},
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  const text = await response.text();
  return { status: response.status, text, ...(JSON.parse(text) as Body) };
}

async function fullTable(options: unknown = {}) {
  const { table } = await call("POST", "", { body: { game: "pilotta", options, friends: true } });
  const tokens: string[] = [];
  for (let i = 0; i < 4; i++) tokens.push((await call("POST", `/${table}/join`, { body: { name: `P${i}` } })).token);
  await call("POST", `/${table}/start`, { token: tokens[0]! });
  const look = (seat: number) => call("GET", `/${table}`, { token: tokens[seat]! });
  const act = (seat: number, version: number, action: unknown) =>
    call("POST", `/${table}/actions`, { token: tokens[seat]!, body: { version, action } });
  return { table: table!, tokens, look, act };
}

describe("tables", () => {
  it("seats four players, then deals", async () => {
    const { table } = await call("POST", "", { body: { game: "pilotta", friends: true } });
    const seats = [];
    let host = "";
    for (let i = 1; i <= 4; i++) {
      const joined = await call("POST", `/${table}/join`, { body: { name: `P${i}` } });
      host ||= joined.token;
      seats.push(joined.seat);
      expect(joined.players.filter((p) => p.kind === "person")).toHaveLength(i);
      expect(joined.view).toBeNull();
    }
    expect(seats).toEqual([0, 1, 2, 3]);
    expect(await call("POST", `/${table}/join`, { body: { name: "P5" } })).toMatchObject({ status: 409, code: "tableFull" });
    expect((await call("POST", `/${table}/start`, { token: host })).view.hand).toHaveLength(8);
  });

  it("never seats two people in one chair when they join together", async () => {
    const { table } = await call("POST", "", { body: { game: "pilotta", friends: true } });
    const joined = await Promise.all(Array.from({ length: 6 }, (_, i) => call("POST", `/${table}/join`, { body: { name: `P${i}` } })));
    expect(joined.filter((j) => j.status === 200).map((j) => j.seat).sort()).toEqual([0, 1, 2, 3]);
  });

  it("rejects unknown games, options and tables", async () => {
    expect(await call("POST", "", { body: { game: "poker" } })).toMatchObject({ status: 400, code: "unknownGame" });
    expect(await call("POST", "", { body: { game: "pilotta", options: { target: 7 } } })).toMatchObject({ status: 400 });
    expect(await call("POST", "/AAAAAAAAAAAA/join")).toMatchObject({ status: 404, code: "noTable" });
    expect(await call("GET", "/nope")).toMatchObject({ status: 404 });
  });
});

describe("cheating", () => {
  it("sends each player only their own cards", async () => {
    const { look } = await fullTable();
    const replies = await Promise.all([0, 1, 2, 3].map(look));
    const hands = replies.map((r) => r.view.hand);
    expect(new Set(hands.flat()).size).toBe(32);
    replies.forEach((reply, seat) => {
      hands.forEach((hand, other) => {
        if (other !== seat) for (const card of hand) expect(reply.text).not.toContain(`"${card}"`);
      });
    });
  });

  it("needs a valid token", async () => {
    const { table } = await fullTable();
    expect(await call("GET", `/${table}`)).toMatchObject({ status: 401, code: "notSeated" });
    expect(await call("GET", `/${table}`, { token: "null" })).toMatchObject({ status: 401 });
    expect(await call("POST", `/${table}/actions`, { token: "x", body: { version: 0, action: { type: "pass" } } })).toMatchObject({ status: 401 });
  });

  it("takes the seat from the token, whatever the message says", async () => {
    const { look, act } = await fullTable();
    const { turn, version } = (await look(0)).view;
    const other = (turn + 1) % 4;
    expect(await act(other, version, { type: "pass", seat: turn })).toMatchObject({ status: 422, code: "notYourTurn" });
    expect((await look(0)).view.version).toBe(version);
  });

  it("refuses illegal and malformed moves without changing the game", async () => {
    const { look, act, table, tokens } = await fullTable();
    const { turn, version } = (await look(0)).view;
    expect(await act(turn, version, { type: "bid", points: 70, trump: "S" })).toMatchObject({ status: 422, code: "bidInvalid" });
    expect(await act(turn, version, { type: "play", card: "7S" })).toMatchObject({ status: 422, code: "wrongPhase" });
    expect(await act(turn, version, { type: "hack" })).toMatchObject({ status: 400, code: "badAction" });
    const huge = await call("POST", `/${table}/actions`, { token: tokens[turn]!, body: "x".repeat(5000) });
    expect(huge.status).toBe(413);
    expect((await look(0)).view.version).toBe(version);
  });

  it("counts a double tap once", async () => {
    const { look, act } = await fullTable();
    const { turn, version } = (await look(0)).view;
    const both = await Promise.all([act(turn, version, { type: "pass" }), act(turn, version, { type: "pass" })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(both.find((r) => r.status === 409)!.code).toBe("outOfDate");
    expect((await look(0)).view.version).toBe(version + 1);
  });
});

it("plays a whole game through the server", { timeout: 30_000 }, async () => {
  const { look, act } = await fullTable({ target: 151 });
  let view = (await look(0)).view;
  for (let moves = 0; view.phase !== "gameOver"; moves++) {
    if (moves > 3000) throw new Error("game does not end");
    const { turn } = view;
    const legal = (await look(turn)).view.legal;
    const action =
      view.phase === "handOver" ? { type: "nextHand" }
      : legal?.phase === "playing" ? { type: "play", card: legal.cards[0] }
      : legal?.phase === "bidding" && !view.contract ? { type: "bid", points: 80, trump: "H" }
      : { type: "pass" };
    const result = await act(turn, view.version, action);
    expect(result.status).toBe(200);
    view = result.view;
  }
  expect(Math.max(...view.scores)).toBeGreaterThanOrEqual(151);
  expect(view.scores[view.winner!]).toBe(Math.max(...view.scores));
});
