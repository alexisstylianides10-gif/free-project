import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import type { GameModule } from "@cards/core";
import { afterAll, describe, expect, it } from "vitest";
import type { Env } from "../src/env.ts";
import { games } from "../src/games.ts";
import { type Result, saveResult } from "../src/results.ts";
import { Visitor, member } from "./phone.ts";

const { DB, TABLES } = env as unknown as Env;

/** Over after one move by each. The first seat wins, or its side of two. */
const quick: GameModule<{ version: number; seats: number }, "go", object, object> = {
  id: "quick", seats: [2, 4],
  teamOf: (seat) => seat % 2,
  parseOptions: () => ({ ok: true, value: {} }),
  parseAction: (input) => (input === "go" ? { ok: true, value: input } : { ok: false, code: "badAction" }),
  create: (_, __, seats) => ({ version: 0, seats }),
  apply: (state, seat) => (seat === state.version ? { ok: true, value: { ...state, version: state.version + 1 } } : { ok: false, code: "notYourTurn" }),
  viewFor: ({ version }) => ({ version }),
  turnId: ({ version }) => version,
  toAct: ({ version, seats }) => (version < seats ? version : null),
  outcome: ({ version, seats }) => (version < seats ? null : { places: Array.from({ length: seats }, (_, i) => 1 + (i % 2)), scores: Array.from({ length: seats }, (_, i) => 10 - (i % 2)) }),
  pause: () => 0,
  botAction: () => "go",
  hint: () => null,
  review: () => null,
};
(games as Map<string, unknown>).set("quick", quick);
afterAll(() => void (games as Map<string, unknown>).delete("quick"));

type Seated = Visitor & { token: string };
async function sit(table: string, v: Visitor, name = "Guest") {
  const joined = await v.call("POST", `/tables/${table}/join`, { name });
  return Object.assign(Object.create(v), { token: joined.token, joined }) as Seated & { joined: any };
}
const at = (table: string, v: Seated) => ({ call: (method: string, path: string, body?: unknown) => v.call(method, `/tables/${table}${path}`, body, { authorization: `Bearer ${v.token}` }) });

async function open(seats: number, friends = true) {
  return (await new Visitor().call("POST", "/tables", { game: "quick", seats, friends })).table as string;
}
/** Alarms, until the table has nothing more to do by itself. */
async function settle(table: string) {
  for (let i = 0; i < 6; i++) await runDurableObjectAlarm(TABLES.getByName(table));
}
async function playOut(table: string, people: (Seated | null)[]) {
  for (const [seat, v] of people.entries()) {
    if (!v) await settle(table);
    else expect((await at(table, v).call("POST", "/actions", { version: seat, action: "go" })).status).toBe(200);
  }
  await settle(table);
}
const stats = async (username: string) => (await new Visitor().call("GET", `/players/${username}`)).stats;

describe("results", () => {
  it("counts a game against people for both sides, once", async () => {
    const [a, b] = [await member("win_ner"), await member("lo_ser")];
    const table = await open(2);
    const seated = [await sit(table, a), await sit(table, b)];
    await at(table, seated[0]!).call("POST", "/start");
    await playOut(table, seated);
    await settle(table);
    expect(await stats("win_ner")).toEqual([{ game: "quick", versus: "people", played: 1, won: 1, streak: 1, best: 1 }]);
    expect(await stats("lo_ser")).toEqual([{ game: "quick", versus: "people", played: 1, won: 0, streak: 0, best: 0 }]);
    const { games: list } = await a.call("GET", "/players/win_ner/history");
    expect(list).toMatchObject([{ id: `${table}.1`, game: "quick", seat: 0, places: [1, 2], scores: [10, 9], players: [{ kind: "account", username: "win_ner" }, { kind: "account", username: "lo_ser" }] }]);

    // Another round at the same table is another game.
    await at(table, seated[1]!).call("POST", "/start");
    await playOut(table, seated);
    expect((await stats("win_ner"))[0]).toMatchObject({ played: 2, won: 2, best: 2 });
  });

  it("counts games against bots apart, also when a partner is a person", async () => {
    const [a, guest] = [await member("botter"), new Visitor()];
    const solo = await open(2, false);
    await playOut(solo, [await sit(solo, a), null]);
    const table = await open(4);
    const [first, second] = [await sit(table, a), await sit(table, guest, "Kostas")];
    await at(table, second).call("POST", "/sit", { seat: 2 });
    await at(table, first).call("POST", "/start");
    await playOut(table, [first, null, second, null]);
    expect(await stats("botter")).toEqual([{ game: "quick", versus: "bots", played: 2, won: 2, streak: 2, best: 2 }]);
    const mine = await a.call("GET", "/players/botter/history");
    expect(mine.games[0].players.map((p: { kind: string }) => p.kind)).toEqual(["account", "bot", "guest", "bot"]);
    // A guest never agreed to be stored, so their name is not.
    expect(mine.text).not.toContain("Kostas");
  });

  it("stores nothing for guests alone", async () => {
    const table = await open(2, false);
    await playOut(table, [await sit(table, new Visitor()), null]);
    expect(await DB.prepare("SELECT 1 FROM games WHERE id = ?").bind(`${table}.1`).first()).toBeNull();
  });

  it("follows runs of wins, and doing it twice changes nothing", async () => {
    await member("streaker");
    const { id } = (await DB.prepare("SELECT id FROM users WHERE key = 'streaker'").first<{ id: string }>())!;
    const result = (n: number, place: number): Result => ({ id: `S.${n}`, game: "xeri", at: n, level: "easy", teams: [0, 1], places: [place, 3 - place], scores: [1, 2], seats: [{ user: id }, "bot"] });
    for (const [n, place] of [1, 1, 2, 1].entries()) for (let again = 0; again < 2; again++) await saveResult(env as unknown as Env, result(n, place));
    expect(await stats("streaker")).toEqual([{ game: "xeri", versus: "bots", played: 4, won: 3, streak: 1, best: 2 }]);
    await saveResult(env as unknown as Env, { ...result(9, 1), seats: [{ user: "deleted-meanwhile" }, "bot"] });
    expect(await DB.prepare("SELECT 1 FROM plays WHERE user_id = 'deleted-meanwhile'").first()).toBeNull();
  });

  it("keeps a result at the table while the database is down, even if everyone leaves", async () => {
    const a = await member("patient");
    const table = await open(2, false);
    const seated = await sit(table, a);
    await DB.prepare("ALTER TABLE games RENAME TO games_away").run();
    await playOut(table, [seated, null]);
    await at(table, seated).call("POST", "/leave");
    await settle(table);
    await DB.prepare("ALTER TABLE games_away RENAME TO games").run();
    expect(await stats("patient")).toEqual([]);
    await runInDurableObject(TABLES.getByName(table), async (_, ctx) => {
      const stored = (await ctx.storage.get<{ unsaved: unknown[]; saveAt: number }>("table"))!;
      expect(stored.unsaved).toHaveLength(1);
      expect(stored.saveAt).toBeGreaterThan(Date.now());
      await ctx.storage.put("table", { ...stored, saveAt: 0 });
    });
    await settle(table);
    expect((await stats("patient"))[0]).toMatchObject({ played: 1 });
    await runInDurableObject(TABLES.getByName(table), async (_, ctx) => expect(await ctx.storage.get("table")).toBeUndefined());
  });
});

describe("seats and accounts", () => {
  it("shows the account at the table, but never its number", async () => {
    const a = await member("shown");
    const table = await open(2);
    const { joined } = await sit(table, a, "Another name");
    expect(joined.players[0]).toMatchObject({ name: "shown", username: "shown", face: { style: "cap" } });
    const { id } = (await DB.prepare("SELECT id FROM users WHERE key = 'shown'").first<{ id: string }>())!;
    expect(joined.text).not.toContain(id);
  });

  it("gives a seat back only to its account, on any device, at once", async () => {
    const [a, table] = [await member("owner"), await open(2)];
    const first = await sit(table, a);
    // Long gone, so that a guest with the same name could have taken the seat.
    await runInDurableObject(TABLES.getByName(table), async (_, ctx) => {
      const stored = (await ctx.storage.get<{ chairs: { left?: number }[] }>("table"))!;
      stored.chairs[0]!.left = 0;
      await ctx.storage.put("table", stored);
    });
    expect((await sit(table, new Visitor(), "owner")).joined.seat).toBe(1);
    expect((await sit(table, new Visitor(), "owner")).joined.seat).not.toBe(0);
    const phone = new Visitor();
    phone.held = a.held;
    await phone.signIn();
    const again = await sit(table, phone);
    expect(again.joined).toMatchObject({ status: 200, seat: 0 });
    expect((await at(table, first).call("GET", "")).status).toBe(401);
  });
});

describe("friends", () => {
  it("are asked, accept, and see each other's history", async () => {
    const [a, b, c] = [await member("anna"), await member("vasos"), await member("stranger")];
    expect(await a.call("POST", "/friends/ask", { username: "VASOS" })).toMatchObject({ relation: "asked" });
    expect(await a.call("POST", "/friends/ask", { username: "vasos" })).toMatchObject({ relation: "asked" });
    expect(await b.call("GET", "/friends")).toMatchObject({ friends: [], asking: [{ username: "anna" }] });
    expect((await a.call("GET", "/players/vasos/history")).status).toBe(403);
    expect((await b.call("POST", "/friends/accept", { username: "anna" })).relation).toBe("friend");
    for (const [me, other] of [[a, "vasos"], [b, "anna"]] as const) {
      expect(await me.call("GET", "/friends")).toMatchObject({ friends: [{ username: other }], asking: [], asked: [] });
      expect((await me.call("GET", `/players/${other}/history`)).status).toBe(200);
    }
    for (const outsider of [c, new Visitor()]) expect((await outsider.call("GET", "/players/anna/history")).status).toBe(403);
    await a.call("POST", "/friends/remove", { username: "vasos" });
    expect((await b.call("GET", "/friends")).friends).toEqual([]);
  });

  it("become friends when both ask, and nobody can accept for another", async () => {
    const [a, b] = [await member("ask_a"), await member("ask_b")];
    expect(await a.call("POST", "/friends/accept", { username: "ask_b" })).toMatchObject({ status: 404, code: "noRequest" });
    await a.call("POST", "/friends/ask", { username: "ask_b" });
    expect((await a.call("POST", "/friends/accept", { username: "ask_b" })).status).toBe(404);
    expect((await b.call("POST", "/friends/ask", { username: "ask_a" })).relation).toBe("friend");
    expect(await a.call("POST", "/friends/ask", { username: "ask_a" })).toMatchObject({ status: 400, code: "thatIsYou" });
  });

  it("does not pass on a request again after a no, and does not say so", async () => {
    const [pest, calm] = [await member("pest"), await member("calm")];
    await pest.call("POST", "/friends/ask", { username: "calm" });
    await calm.call("POST", "/friends/decline", { username: "pest" });
    await pest.call("POST", "/friends/remove", { username: "calm" });
    expect(await pest.call("POST", "/friends/ask", { username: "calm" })).toMatchObject({ relation: "asked" });
    expect((await calm.call("GET", "/friends")).asking).toEqual([]);
    // The one who said no may still change their mind.
    expect((await calm.call("POST", "/friends/ask", { username: "pest" })).status).toBe(200);
  });

  it("invites friends to a table I sit at, and nobody else to anything", async () => {
    const [a, b, c] = [await member("host_a"), await member("friend_b"), await member("other_c")];
    await a.call("POST", "/friends/ask", { username: "friend_b" });
    await b.call("POST", "/friends/accept", { username: "host_a" });
    const table = await open(2);
    expect((await a.call("POST", "/friends/invite", { username: "friend_b", table })).status).toBe(404);
    await sit(table, a);
    expect((await a.call("POST", "/friends/invite", { username: "other_c", table })).status).toBe(403);
    expect((await a.call("POST", "/friends/invite", { username: "friend_b", table })).status).toBe(200);
    expect((await a.call("POST", "/friends/invite", { username: "friend_b", table: "../../x" })).status).toBe(404);
    expect((await b.call("GET", "/friends")).invitations).toMatchObject([{ username: "host_a", table, game: "quick" }]);
    expect((await c.call("GET", "/friends")).invitations).toEqual([]);
    await b.call("POST", "/friends/dismiss", { username: "host_a" });
    expect((await b.call("GET", "/friends")).invitations).toEqual([]);
  });

  it("shows a profile to anyone, without anything private", async () => {
    await member("public_p");
    const seen = await new Visitor().call("GET", "/players/PUBLIC_P");
    expect(Object.keys(JSON.parse(seen.text)).sort()).toEqual(["face", "name", "ratings", "relation", "since", "stats", "username"]);
    expect((await new Visitor().call("GET", "/players/nobody_here")).status).toBe(404);
    expect((await new Visitor().call("GET", "/friends")).status).toBe(401);
  });
});

it("plays on as a guest when the database is down", async () => {
  const a = await member("stubborn");
  await DB.prepare("ALTER TABLE sessions RENAME TO sessions_away").run();
  const table = await open(2);
  const { joined } = await sit(table, a, "Stubborn");
  const account = await a.call("GET", "/account");
  await DB.prepare("ALTER TABLE sessions_away RENAME TO sessions").run();
  expect(joined).toMatchObject({ status: 200, players: [{ name: "Stubborn" }, {}] });
  expect(account).toMatchObject({ status: 503, code: "accountsDown" });
});
