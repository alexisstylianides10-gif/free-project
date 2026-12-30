import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import type { GameModule } from "@cards/core";
import { DAY } from "@cards/rating";
import { afterAll, describe, expect, it } from "vitest";
import type { Env } from "../src/env.ts";
import { games } from "../src/games.ts";
import { pauseOf } from "../src/ranked.ts";
import { type Visitor, member } from "./phone.ts";

const { DB, TABLES } = env as unknown as Env;

/** Two moves by each. The first seat wins, or its side of two. With three, they finish in order. */
const duel: GameModule<{ version: number; seats: number }, "go", object, object> = {
  id: "duel", seats: [2, 3, 4],
  teamOf: (seat, seats) => (seats === 4 ? seat % 2 : seat),
  parseOptions: (input) => ({ ok: true, value: { usual: input === undefined } }),
  parseAction: (input) => (input === "go" ? { ok: true, value: input } : { ok: false, code: "badAction" }),
  create: (_, __, seats) => ({ version: 0, seats }),
  apply: (state, seat) => (seat === state.version % state.seats ? { ok: true, value: { ...state, version: state.version + 1 } } : { ok: false, code: "notYourTurn" }),
  viewFor: ({ version }) => ({ version }),
  turnId: ({ version }) => version,
  toAct: ({ version, seats }) => (version < 2 * seats ? version % seats : null),
  outcome({ version, seats }) {
    const teams = Array.from({ length: seats }, (_, i) => this.teamOf(i, seats));
    return version < 2 * seats ? null : { places: teams.map((t) => t + 1), scores: teams.map((t) => 10 - t) };
  },
  pause: () => 0, botAction: () => "go", hint: () => null, review: () => null,
};
(games as Map<string, unknown>).set("duel", duel);
afterAll(() => void (games as Map<string, unknown>).delete("duel"));

type Someone = Visitor & { username: string };
const open = async (v: Visitor, seats: number, more = {}) => (await v.call("POST", "/tables", { game: "duel", seats, friends: true, ranked: true, ...more })).table as string;

/** Sits these people down, each with a live connection. */
async function gather(people: Someone[], more = {}) {
  const table = await open(people[0]!, people.length, more);
  const stub = TABLES.getByName(table);
  const seats: { token: string; socket: WebSocket }[] = [];
  const connect = async (token: string) => {
    const r = await SELF.fetch(`https://x/api/tables/${table}/live`, { headers: { upgrade: "websocket", "sec-websocket-protocol": `cards.live, ${token}` } });
    r.webSocket!.accept();
    return r.webSocket!;
  };
  for (const v of people) {
    const { token, status } = await v.call("POST", `/tables/${table}/join`, {});
    expect(status).toBe(200);
    seats.push({ token, socket: await connect(token) });
  }
  const call = (seat: number, method: string, path: string, body?: unknown) => people[seat]!.call(method, `/tables/${table}${path}`, body, { authorization: `Bearer ${seats[seat]!.token}` });
  const settle = async () => {
    for (let i = 0; i < 8; i++) await runDurableObjectAlarm(stub);
  };
  return {
    table, stub, seats, call, settle, connect,
    start: () => call(0, "POST", "/start"),
    /** Moves in turn, from one version up to another. */
    async play(from: number, to: number) {
      for (let version = from; version < to; version++) expect((await call(version % people.length, "POST", "/actions", { version, action: "go" })).status).toBe(200);
      await settle();
    },
    change: (edit: (table: any) => void) => runInDurableObject(stub, async (_, state) => {
      const stored = await state.storage.get("table");
      edit(stored);
      await state.storage.put("table", stored);
    }),
  };
}
const rating = async (v: Someone) => (await v.call("GET", `/players/${v.username}`)).ratings.find((r: { game: string }) => r.game === "duel") ?? null;
const people = (n: number) => Promise.all(Array.from({ length: n }, () => member()));
/** Rows about these people. The tests in this file share a database. */
const count = async (table: string, about: Someone[]) =>
  (await DB.prepare(`SELECT COUNT(*) AS n FROM ${table} t JOIN users u ON u.id = t.user_id WHERE u.username IN (${about.map(() => "?")})`).bind(...about.map((v) => v.username)).first<number>("n"))!;

describe("a ranked table", () => {
  it("has the usual settings, whatever was asked for", async () => {
    const [a] = await people(1);
    const table = await open(a!, 2, { options: { target: 1 }, clock: 0, bots: "easy" });
    expect(await a!.call("POST", `/tables/${table}/join`, {})).toMatchObject({ options: { usual: true }, moveClock: 30, level: "hard", ranked: { off: null, walkover: false, changes: null }, players: [{ rating: { value: 1500, provisional: true } }, { kind: "free" }] });
    expect(await a!.call("GET", `/tables/${table}/invite`)).toMatchObject({ ranked: true });
    expect(await a!.call("POST", "/tables", { game: "duel", ranked: true })).toMatchObject({ status: 400 });
    expect(await a!.call("POST", "/tables", { game: "duel", friends: true, ranked: "yes" })).toMatchObject({ status: 400 });
  });

  it("is only for accounts, and starts when all are there", async () => {
    const [a, b] = await people(2);
    const table = await open(a!, 2);
    const guest = await SELF.fetch(`https://x/api/tables/${table}/join`, { method: "POST", body: JSON.stringify({ name: "Guest" }) });
    expect([guest.status, await guest.json()]).toEqual([403, { code: "needsAccount" }]);
    const { token } = await a!.call("POST", `/tables/${table}/join`, {});
    const start = () => a!.call("POST", `/tables/${table}/start`, {}, { authorization: `Bearer ${token}` });
    expect(await start()).toMatchObject({ status: 409, code: "notFull" });
    await b!.call("POST", `/tables/${table}/join`, {});
    expect(await start()).toMatchObject({ status: 409, code: "notHere" });
    expect(await count("busy", [a!, b!])).toBe(0);
  });

  it("changes both ratings once, and shows it", async () => {
    const [a, b] = await people(2);
    const t = await gather([a!, b!]);
    expect((await t.start()).ranked).toEqual({ off: null, walkover: false, changes: null });
    expect(await count("busy", [a!, b!])).toBe(2);
    expect(await t.call(0, "GET", "/hint")).toMatchObject({ status: 403 });
    await t.play(0, 4);
    const seen = await t.call(1, "GET", "");
    expect(seen.ranked.changes).toEqual([{ name: a!.username, before: 1500, after: 1662, provisional: true }, { name: b!.username, before: 1500, after: 1338, provisional: true }]);
    expect(seen.players.map((p: any) => p.rating.value)).toEqual([1662, 1338]);
    expect(await rating(a!)).toEqual({ game: "duel", played: 1, value: 1662, provisional: true });
    expect(await rating(b!)).toMatchObject({ value: 1338 });
    expect((await a!.call("GET", `/players/${a!.username}/history`)).games[0].change).toEqual([1500, 1662]);
    expect(await count("busy", [a!, b!])).toBe(0);
    await t.settle();
    expect(await rating(a!)).toMatchObject({ played: 1, value: 1662 });
  });

  it("counts three games a day with the same opponent, and says so before the fourth", async () => {
    const [a, b] = await people(2);
    const t = await gather([a!, b!]);
    for (let i = 0; i < 3; i++) {
      expect((await t.start()).ranked.off).toBeNull();
      await t.play(0, 4);
    }
    const before = await rating(a!);
    expect(before).toMatchObject({ played: 3, provisional: true });
    expect((await t.start()).ranked.off).toBe("often");
    await t.play(0, 4);
    expect(await rating(a!)).toEqual(before);
    // Tomorrow is another day.
    await DB.prepare("UPDATE plays SET at = at - ?").bind(DAY).run();
    expect((await t.start()).ranked.off).toBeNull();
  });

  it("lets nobody play two ranked games at once", async () => {
    const [a, b, c] = await people(3);
    const one = await gather([a!, b!]);
    await one.start();
    const two = await gather([a!, c!]);
    expect(await two.start()).toMatchObject({ status: 409, code: "busy" });
    await one.play(0, 4);
    expect(await two.start()).toMatchObject({ status: 200 });
  });

  it("is sure of someone only after five opponents", async () => {
    const [a, ...others] = await people(6);
    await DB.prepare("INSERT INTO ratings (user_id, game, rating, rd, vol, rivals, played, at) SELECT id, 'duel', 1700, 60, 0.06, 0, 30, ? FROM users WHERE username = ?").bind(Date.now(), a!.username).run();
    for (const [i, other] of others.entries()) {
      const t = await gather([a!, other]);
      for (let game = 0; game < (i === 0 ? 2 : 1); game++) {
        expect(await rating(a!)).toMatchObject({ provisional: true });
        await t.start();
        await t.play(0, 4);
      }
    }
    expect(await rating(a!)).toMatchObject({ provisional: false, played: 36 });
  });

  it("ranks three by their order", async () => {
    const three = await people(3);
    const t = await gather(three);
    await t.start();
    await t.play(0, 6);
    const [x, y, z] = await Promise.all(three.map(async (p) => (await rating(p)).value));
    expect(x).toBeGreaterThan(1500);
    expect(y).toBe(1500);
    expect(z).toBeLessThan(1500);
  });
});

describe("leaving a ranked game", () => {
  it("ends a game of two, and the other one wins", async () => {
    const [a, b] = await people(2);
    const t = await gather([a!, b!]);
    await t.start();
    await t.play(0, 2);
    await t.call(0, "POST", "/leave");
    await t.settle();
    expect(await t.call(1, "GET", "")).toMatchObject({ outcome: { places: [2, 1] }, ranked: { walkover: true, changes: [{ name: a!.username, after: 1338 }, { after: 1662 }] } });
    expect(await t.call(1, "POST", "/actions", { version: 2, action: "go" })).toMatchObject({ status: 409 });
    expect((await a!.call("GET", `/players/${a!.username}/history`)).games).toMatchObject([{ places: [2, 1], change: [1500, 1338], players: [{ username: a!.username }, { username: b!.username }] }]);
    expect((await a!.call("GET", `/players/${a!.username}`)).stats).toMatchObject([{ versus: "people", played: 1, won: 0 }]);
    // Nobody is left to play against, so the next one is only for fun.
    expect((await t.call(1, "POST", "/start")).ranked).toEqual({ off: "notFull", walkover: false, changes: null });
  });

  it("changes no rating before everyone has moved, but still counts as leaving", async () => {
    const [a, b] = await people(2);
    const t = await gather([a!, b!]);
    await t.start();
    await t.play(0, 1);
    await t.call(1, "POST", "/leave");
    await t.settle();
    expect(await t.call(0, "GET", "")).toMatchObject({ ranked: { off: "early", walkover: false } });
    expect([await rating(a!), await rating(b!)]).toEqual([null, null]);
    expect([await count("leaves", [a!, b!]), await count("busy", [a!, b!])]).toEqual([1, 0]);
  });

  it("costs the partner nothing, and a bot plays to the end", async () => {
    const four = await people(4);
    const t = await gather(four);
    await t.start();
    await t.play(0, 4);
    // The second seat is on the side that loses.
    await t.call(1, "POST", "/leave");
    expect(await t.call(1, "POST", "/join", {})).toMatchObject({ status: 409, code: "rankedRunning" });
    for (const version of [4, 6, 7]) {
      if (version === 6) await t.settle();
      expect((await t.call(version % 4, "POST", "/actions", { version, action: "go" })).status).toBe(200);
    }
    await t.settle();
    const values = await Promise.all(four.map(async (p) => (await rating(p)).value));
    expect(values[0]).toBeGreaterThan(1500);
    expect(values[1]).toBeLessThan(1500);
    expect(values[3]).toBe(1500);
    expect(await count("busy", four)).toBe(0);
  });

  it("counts three minutes away as leaving, but not two", async () => {
    const [a, b] = await people(2);
    const t = await gather([a!, b!]);
    await t.start();
    await t.play(0, 2);
    t.seats[0]!.socket.close(1000);
    await expect.poll(async () => (await t.call(1, "GET", "")).players[0].here).toBe(false);
    const away = (minutes: number) => t.change((s) => {
      s.chairs[0].left = Date.now() - minutes * 60_000 + 5_000;
      s.match.since -= 60 * 60_000;
      // It is the other one's turn, so that no bot steps in.
      s.state.version = 3;
    });
    await away(3);
    await runDurableObjectAlarm(t.stub);
    expect((await t.call(1, "GET", "")).outcome).toBeNull();
    await away(3.2);
    await t.settle();
    expect(await t.call(1, "GET", "")).toMatchObject({ ranked: { walkover: true }, outcome: { places: [2, 1] } });
  });

  it("counts three missed turns in a row as leaving", async () => {
    const four = await people(4);
    const t = await gather(four);
    await t.start();
    await t.play(0, 4);
    await t.change((s) => (s.chairs[0].missed = 2));
    await t.settle();
    expect(await t.call(1, "GET", "")).toMatchObject({ players: [{ kind: "bot" }, {}, {}, {}], view: { version: 5 } });
    expect(await t.call(0, "GET", "")).toMatchObject({ status: 401 });
  });

  it("makes someone who keeps leaving wait", async () => {
    const [a] = await people(1);
    const { id } = (await DB.prepare("SELECT id FROM users WHERE username = ?").bind(a!.username).first<{ id: string }>())!;
    const now = Date.now();
    const pauses = [];
    for (let i = 0; i < 4; i++) {
      await DB.prepare("INSERT INTO leaves (user_id, at) VALUES (?, ?)").bind(id, now - i * 1000).run();
      pauses.push(await pauseOf(env as unknown as Env, [id], now));
    }
    expect(pauses).toEqual([0, 10, 60, 1440]);
    const table = await open(a!, 2);
    expect(await a!.call("POST", `/tables/${table}/join`, {})).toMatchObject({ status: 403, code: "paused", minutes: 1440 });
  });
});

it("forgets the rating with the account, and puts it in the download", async () => {
  const [a, b] = await people(2);
  const t = await gather([a!, b!]);
  await t.start();
  await t.play(0, 4);
  expect((await a!.call("GET", "/account/data")).ratings).toMatchObject([{ game: "duel", value: 1662 }]);
  expect(await count("ratings", [a!, b!])).toBe(2);
  expect(await a!.call("POST", "/account/delete")).toMatchObject({ status: 200 });
  expect(await DB.prepare("SELECT COUNT(*) AS n FROM ratings r LEFT JOIN users u ON u.id = r.user_id WHERE u.id IS NULL").first("n")).toBe(0);
  expect(await rating(b!)).toMatchObject({ value: 1338 });
});
