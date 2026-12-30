import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import type { GameModule } from "@cards/core";
import { afterAll, describe, expect, it } from "vitest";
import { games } from "../src/games.ts";
import type { Env } from "../src/table.ts";

interface Secret {
  version: number;
  hands: number[];
  shown: (number | null)[];
  turn: number;
}

/**
 * As unlike Pilotta as can be: for two to five players, without partners, over
 * in one round. Everyone holds a secret number and shows it. The highest wins.
 */
const highest: GameModule<Secret, "show", object, object> = {
  id: "highest",
  seats: [3, 2, 4, 5],
  teamOf: (seat) => seat,
  parseOptions: () => ({ ok: true, value: {} }),
  parseAction: (input) => (input === "show" ? { ok: true, value: input } : { ok: false, code: "badAction" }),
  create: (_, random, seats) => ({ version: 0, hands: Array.from({ length: seats }, () => 1000 + random(9000)), shown: Array(seats).fill(null), turn: 0 }),
  apply: (state, seat) =>
    seat === state.turn
      ? { ok: true, value: { ...state, version: state.version + 1, turn: seat + 1, shown: state.shown.with(seat, state.hands[seat]!) } }
      : { ok: false, code: "notYourTurn" },
  viewFor: ({ version, hands, shown, turn }, seat) => ({ version, turn, shown, hand: hands[seat] }),
  turnId: ({ turn }) => turn,
  toAct: ({ turn, hands }) => (turn < hands.length ? turn : null),
  outcome: ({ turn, hands }) => (turn < hands.length ? null : { places: hands.map((h) => 1 + hands.filter((o) => o > h).length), scores: hands }),
  pause: () => 0,
  botAction: () => "show",
  hint: () => null,
  review: ({ hands }, seat) => hands[seat],
};
const list = games as Map<string, unknown>;
list.set(highest.id, highest);
afterAll(() => void list.delete(highest.id));

interface Screen {
  game: string;
  seat: number;
  round: number;
  revision: number;
  teams: number[];
  clock: { left: number; of: number } | null;
  outcome: { places: number[]; scores: number[] } | null;
  wins: { name: string; wins: number }[] | null;
  players: { kind: string; name?: string; here?: boolean; host?: boolean; asleep?: boolean }[];
  view: { version: number; turn: number; hand: number; shown: (number | null)[] } | null;
}
type Body = Screen & { table: string; token: string; code?: string; review?: number };

const tables = (env as unknown as Env).TABLES;

async function call(method: string, path: string, token = "", body?: unknown) {
  const r = await SELF.fetch(`https://x/api/tables${path}`, {
    method,
    headers: { authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await r.text();
  return { status: r.status, text, ...(JSON.parse(text) as Body) };
}

async function gather(names: string[], setup: object = {}) {
  const { table } = await call("POST", "", "", { game: "highest", friends: true, ...setup });
  const tokens: string[] = [];
  for (const name of names) tokens.push((await call("POST", `/${table}/join`, "", { name })).token);
  const stub = tables.getByName(table);
  return {
    table, tokens, stub,
    get: (who: number, path = "") => call("GET", `/${table}${path}`, tokens[who]),
    post: (who: number, path: string, body?: unknown) => call("POST", `/${table}${path}`, tokens[who], body),
    show: async (who: number) => {
      const { view } = await call("GET", `/${table}`, tokens[who]);
      return call("POST", `/${table}/actions`, tokens[who], { version: view!.version, action: "show" });
    },
    async connect(who: number) {
      const r = await SELF.fetch(`https://x/api/tables/${table}/live`, { headers: { upgrade: "websocket", "sec-websocket-protocol": `cards.live, ${tokens[who]}` } });
      const socket = r.webSocket!;
      const closed: number[] = [];
      socket.addEventListener("close", (e) => void closed.push(e.code));
      socket.accept();
      return { socket, closed };
    },
    alarm: () => runDurableObjectAlarm(stub),
    due: () => runInDurableObject(stub, (_, state) => state.storage.getAlarm()),
    /** As if everything that is stored happened this much earlier. */
    later: (ms: number) =>
      runInDurableObject(stub, async (_, state) => {
        const stored = (await state.storage.get<{ movedAt: number; clockFrom: number | null; chairs: { left?: number | null }[] }>("table"))!;
        stored.movedAt -= ms;
        if (stored.clockFrom !== null) stored.clockFrom -= ms;
        for (const c of stored.chairs) if (c.left) c.left -= ms;
        await state.storage.put("table", stored);
      }),
  };
}

describe("any game", () => {
  it("runs with its own number of players, sides and results", async () => {
    const { get, post, show } = await gather(["Maria", "Giorgos", "Anna"]);
    const started = await post(0, "/start");
    expect(started).toMatchObject({ game: "highest", teams: [0, 1, 2], outcome: null, wins: null, clock: null });
    const hands = await Promise.all([0, 1, 2].map(async (who) => (await get(who)).view!.hand));
    const { text } = await get(0);
    expect(text).toContain(String(hands[0]));
    if (hands[1] !== hands[0]) expect(text).not.toContain(String(hands[1]));

    expect(await show(1)).toMatchObject({ status: 422, code: "notYourTurn" });
    await show(0);
    await show(1);
    const over = await show(2);
    expect(over.outcome!.scores).toEqual(hands);
    const best = hands.indexOf(Math.max(...hands));
    expect(over.wins![0]).toEqual({ name: ["Maria", "Giorgos", "Anna"][best], wins: 1 });
  });

  it("offers only the numbers of players and clocks that exist", async () => {
    for (const setup of [{ seats: 6 }, { seats: "3" }, { clock: 7 }, { clock: "30" }]) {
      expect(await call("POST", "", "", { game: "highest", friends: true, ...setup })).toMatchObject({ status: 400, code: "badRequest" });
    }
    const two = await gather(["Maria", "Giorgos"], { seats: 2 });
    expect((await two.get(0)).players).toHaveLength(2);
    expect(await call("POST", `/${two.table}/join`, "", { name: "Anna" })).toMatchObject({ code: "tableFull" });
  });

  it("keeps finished games, for the wins and for looking back", async () => {
    const { get, post, show } = await gather(["Maria", "Giorgos"], { seats: 2 });
    const hands = [];
    for (let round = 1; round <= 3; round++) {
      hands.push((await post(0, "/start")).view!.hand);
      await show(0);
      await show(1);
    }
    const { wins } = await get(0);
    expect(wins!.reduce((n, w) => n + w.wins, 0)).toBeGreaterThanOrEqual(3);
    await post(0, "/start");
    for (const [i, hand] of hands.entries()) expect(await get(0, `/review/${i + 1}/0`)).toMatchObject({ status: 200, review: hand });
    expect(await get(0, "/review/9/0")).toMatchObject({ status: 404 });
  });

  it("reads a table that was stored before there were clocks", async () => {
    const { get, post, show, stub } = await gather(["Maria", "Giorgos"], { seats: 2 });
    await post(0, "/start");
    await show(0);
    await runInDurableObject(stub, async (_, state) => {
      const { clock, movedAt, clockFrom, played, ...old } = (await state.storage.get<Record<string, unknown>>("table"))!;
      old.chairs = (old.chairs as object[]).map((c) => ({ ...c, missed: undefined }));
      await state.storage.put("table", { ...old, round: 2, previous: { version: 2, hands: [4321, 5], shown: [], turn: 2 } });
    });
    expect((await get(0)).view!.shown[0]).toBeGreaterThan(0);
    expect(await get(0, "/review/1/0")).toMatchObject({ review: 4321 });
    expect((await show(1)).outcome).not.toBeNull();
  });
});

describe("the clock", () => {
  it("runs only while someone else is waiting", async () => {
    const { get, post, connect } = await gather(["Maria", "Giorgos", "Anna"], { clock: 30 });
    await post(0, "/start");
    await connect(0);
    expect((await get(0)).clock).toBeNull();
    const giorgos = await connect(1);
    const { clock } = await get(0);
    expect(clock!.of).toBe(30_000);
    expect(clock!.left).toBeGreaterThan(28_000);
    giorgos.socket.close(1000);
    await expect.poll(async () => (await get(0)).clock).toBeNull();
  });

  it("lets a bot move when time is up, and stops waiting for someone who is asleep", async () => {
    const { get, post, show, connect, alarm, later, due } = await gather(["Maria", "Giorgos"], { seats: 2, clock: 30 });
    await connect(0);
    await connect(1);
    await post(0, "/start");
    await alarm();
    expect((await get(0)).view!.turn).toBe(0);
    expect((await due())! - Date.now()).toBeLessThan(31_000);

    await later(31_000);
    await alarm();
    let screen = await get(0);
    expect(screen.view!.turn).toBe(1);
    expect(screen.players[0]).toMatchObject({ here: true, asleep: false });
    // The next player starts with a full clock.
    expect(screen.clock!.left).toBeGreaterThan(28_000);

    await show(1);
    await post(1, "/start");
    await later(31_000);
    await alarm();
    screen = await get(1);
    expect(screen.players[0]!.asleep).toBe(true);

    // Third game: nobody waits for the sleeper.
    await show(1);
    await post(1, "/start");
    await expect.poll(async () => (await get(1)).view!.turn).toBe(1);

    // And they can come back.
    await show(1);
    expect((await post(0, "/back")).players[0]!.asleep).toBe(false);
    await post(1, "/start");
    await alarm();
    expect((await get(0)).view!.turn).toBe(0);
    expect(await show(0)).toMatchObject({ status: 200 });
  });

  it("never runs at a table without one", async () => {
    const { get, post, connect, alarm, later } = await gather(["Maria", "Giorgos"], { seats: 2 });
    await connect(0);
    await connect(1);
    await post(0, "/start");
    await later(3_600_000);
    await alarm();
    expect((await get(0)).view!.turn).toBe(0);
  });
});

describe("the host", () => {
  it("is replaced when gone, so that the others can start", async () => {
    const { get, post, connect, alarm, later } = await gather(["Maria", "Giorgos"], { seats: 2 });
    const maria = await connect(0);
    await connect(1);
    maria.socket.close(1000);
    await expect.poll(async () => (await get(1)).players[0]!.here).toBe(false);
    await alarm();
    expect(await post(1, "/start")).toMatchObject({ status: 403 });
    await later(46_000);
    await alarm();
    expect((await get(1)).players.map((p) => p.host)).toEqual([false, true]);
    expect(await post(1, "/start")).toMatchObject({ status: 200 });
  });

  it("can take someone out before the game, and nobody during it", async () => {
    const { get, post, connect } = await gather(["Maria", "Giorgos", "Anna"]);
    const giorgos = await connect(1);
    await connect(2);
    expect(await post(1, "/remove", { seat: 2 })).toMatchObject({ status: 403, code: "notHost" });
    for (const seat of [0, 3, -1, "1"]) expect(await post(0, "/remove", { seat })).toMatchObject({ status: 400, code: "badSeat" });
    expect((await post(0, "/remove", { seat: 1 })).players[1]).toEqual({ kind: "free" });
    await expect.poll(() => giorgos.closed).toEqual([4001]);
    expect(await get(1)).toMatchObject({ status: 401 });
    await post(0, "/start");
    expect(await post(0, "/remove", { seat: 2 })).toMatchObject({ status: 409, code: "alreadyStarted" });
  });
});

it("applies one of many moves that arrive together", async () => {
  const { get, post, table, tokens } = await gather(["Maria", "Giorgos"], { seats: 2 });
  const { view } = await post(0, "/start");
  const all = await Promise.all(Array.from({ length: 12 }, () => call("POST", `/${table}/actions`, tokens[0], { version: view!.version, action: "show" })));
  expect(all.map((r) => r.status).sort()).toEqual([200, ...Array(11).fill(409)]);
  expect((await get(0)).view!.version).toBe(1);
});

it("limits how many hints one player can ask for", async () => {
  const { table } = await call("POST", "", "", { game: "highest" });
  const { token } = await call("POST", `/${table}/join`);
  const all = await Promise.all(Array.from({ length: 45 }, () => call("GET", `/${table}/hint`, token)));
  expect(all.filter((r) => r.status === 429)).toHaveLength(5);
});

it("measures a request in bytes, not letters", async () => {
  const { table } = await call("POST", "", "", { game: "highest", friends: true });
  expect(await call("POST", `/${table}/join`, "", { name: "α".repeat(3000) })).toMatchObject({ status: 413 });
});
