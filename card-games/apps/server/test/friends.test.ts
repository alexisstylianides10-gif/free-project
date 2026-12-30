import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import type { View } from "@cards/pilotta";
import { describe, expect, it } from "vitest";
import type { Env } from "../src/env.ts";

interface Screen {
  seat: number;
  round: number;
  revision: number;
  players: { kind: string; name?: string; here?: boolean; host?: boolean }[];
  view: View | null;
}
type Body = Screen & { table: string; token: string; code?: string; names: string[]; started: boolean; full: boolean; review: object };

const tables = (env as unknown as Env).TABLES;

async function call(method: string, path: string, token = "", body?: unknown, headers: Record<string, string> = {}) {
  const r = await SELF.fetch(`https://x/api/tables${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, ...((await r.json()) as Body) };
}

/** A table for friends, with these people in it, in order of arrival. */
async function gather(...names: string[]) {
  const { table } = await call("POST", "", "", { game: "pilotta", friends: true, options: { target: 151 } });
  const people = [];
  for (const name of names) people.push(await call("POST", `/${table}/join`, "", { name }));
  const tokens = people.map((p) => p.token);
  const get = (who: number, path = "") => call("GET", `/${table}${path}`, tokens[who]);
  const post = (who: number, path: string, body?: unknown) => call("POST", `/${table}${path}`, tokens[who], body);
  return { table, tokens, get, post, stub: tables.getByName(table) };
}

async function connect(table: string, token: string) {
  const r = await SELF.fetch(`https://x/api/tables/${table}/live`, { headers: { upgrade: "websocket", "sec-websocket-protocol": `cards.live, ${token}` } });
  const socket = r.webSocket!;
  const screens: Screen[] = [];
  const closed: number[] = [];
  socket.addEventListener("message", (e) => void screens.push(JSON.parse(e.data as string)));
  socket.addEventListener("close", (e) => void closed.push(e.code));
  socket.accept();
  return { socket, screens, closed };
}

type Stub = ReturnType<typeof tables.getByName>;
type Stored = { chairs: { kind: string; left?: number | null }[]; touched: number; movedAt: number; state: { phase: string; scores: number[] } };
const change = (stub: Stub, edit: (table: Stored) => void) =>
  runInDurableObject(stub, async (_, state) => {
    const table = (await state.storage.get<Stored>("table"))!;
    edit(table);
    await state.storage.put("table", table);
  });
/** As if this seat's connection was lost a minute ago. */
const longGone = (stub: Stub, seat: number) =>
  change(stub, (t) => {
    t.chairs[seat]!.left = Date.now() - 60_000;
    t.movedAt -= 60_000;
  });
const kinds = (s: Screen) => s.players.map((p) => p.kind);

describe("gathering", () => {
  it("shows the invited who is there, and nothing secret", async () => {
    const { table, post } = await gather("Maria", "Giorgos");
    expect(await call("GET", `/${table}/invite`)).toEqual({ status: 200, game: "pilotta", names: ["Maria", "Giorgos"], started: false, full: false, ranked: false });
    await post(0, "/start");
    expect(await call("GET", `/${table}/invite`)).toEqual({ status: 200, game: "pilotta", names: ["Maria", "Giorgos"], started: true, full: false, ranked: false });
    expect(await call("GET", "/AAAAAAAAAAAA/invite")).toMatchObject({ status: 404 });
    const solo = await call("POST", "", "", { game: "pilotta" });
    expect(await call("GET", `/${solo.table}/invite`)).toMatchObject({ status: 404 });
  });

  it("needs a name, and cleans it", async () => {
    const { table } = await gather();
    for (const name of [undefined, "", "  \n ", 7, "\u200b\u202e"]) expect(await call("POST", `/${table}/join`, "", { name })).toMatchObject({ status: 400, code: "badName" });
    const joined = await call("POST", `/${table}/join`, "", { name: "  Μαρία \u202e\n της   γειτονιάς μας " });
    expect(joined.players[0]).toMatchObject({ name: "Μαρία της γειτον", host: true });
  });

  it("lets people choose seats until the game starts", async () => {
    const { get, post } = await gather("Maria", "Giorgos", "Anna");
    expect(await post(1, "/sit", { seat: 0 })).toMatchObject({ status: 409, code: "seatTaken" });
    for (const seat of [4, -1, 0.5, "2", null]) expect(await post(1, "/sit", { seat })).toMatchObject({ status: 400, code: "badSeat" });
    expect(await post(1, "/sit", { seat: 3 })).toMatchObject({ status: 200, seat: 3 });
    // The host changes places with Anna.
    const swapped = await post(0, "/sit", { seat: 2 });
    expect(swapped.players.map((p) => p.name)).toEqual(["Anna", undefined, "Maria", "Giorgos"]);
    expect((await get(2)).seat).toBe(0);
    expect(await post(1, "/start")).toMatchObject({ status: 403, code: "notHost" });
    const started = await post(0, "/start");
    expect(kinds(started)).toEqual(["person", "bot", "person", "person"]);
    expect(started.view!.seat).toBe(2);
    expect(await post(0, "/start")).toMatchObject({ status: 409, code: "alreadyStarted" });
    expect(await post(1, "/sit", { seat: 1 })).toMatchObject({ status: 409, code: "alreadyStarted" });
  });

  it("tells everyone when someone arrives, moves or leaves, and the host role moves on", async () => {
    const { table, tokens, post, get } = await gather("Maria", "Giorgos");
    const giorgos = await connect(table, tokens[1]!);
    await call("POST", `/${table}/join`, "", { name: "Anna" });
    await expect.poll(() => giorgos.screens.at(-1)?.players[2]?.name).toBe("Anna");
    await post(0, "/leave");
    await expect.poll(() => giorgos.screens.at(-1)?.players[1]).toMatchObject({ name: "Giorgos", host: true, here: true });
    expect(kinds(giorgos.screens.at(-1)!)).toEqual(["free", "person", "person", "free"]);
    expect(await get(0)).toMatchObject({ status: 401 });
    const revisions = giorgos.screens.map((s) => s.revision);
    expect(revisions).toEqual([...revisions].sort((a, b) => a - b));
  });

  it("deletes the table when the last person leaves", async () => {
    const { table, post } = await gather("Maria", "Giorgos");
    await post(0, "/start");
    await post(0, "/leave");
    await post(1, "/leave");
    expect(await call("GET", `/${table}/invite`)).toMatchObject({ status: 404 });
  });

  it("limits how many tables one address can open", async () => {
    const open = () => call("POST", "", "", { game: "pilotta" }, { "cf-connecting-ip": "203.0.113.9" });
    const all = await Promise.all(Array.from({ length: 34 }, open));
    expect(all.filter((r) => r.status === 201)).toHaveLength(30);
    expect(all.find((r) => r.status !== 201)).toMatchObject({ status: 429, code: "tooMany" });
  });
});

describe("coming and going", () => {
  it("puts a returning player back in the same seat with the same cards", async () => {
    const { table, tokens, post, get } = await gather("Maria", "Giorgos");
    await post(0, "/start");
    const maria = await connect(table, tokens[0]!);
    const first = await connect(table, tokens[1]!);
    const hand = (await get(1)).view!.hand;
    first.socket.close(1000);
    await expect.poll(() => maria.screens.at(-1)?.players[1]?.here).toBe(false);
    const second = await connect(table, tokens[1]!);
    await expect.poll(() => second.screens.at(-1)?.view?.hand).toEqual(hand);
    await expect.poll(() => maria.screens.at(-1)?.players[1]?.here).toBe(true);
  });

  it("keeps someone here when a second screen replaces the first", async () => {
    const { table, tokens, get } = await gather("Maria");
    const first = await connect(table, tokens[0]!);
    await connect(table, tokens[0]!);
    await expect.poll(() => first.closed).toEqual([4000]);
    first.socket.close();
    await new Promise((r) => setTimeout(r, 50));
    expect((await get(0)).players[0]!.here).toBe(true);
  });

  it("moves for a missing player, but only after a while and only if someone is waiting", async () => {
    const { table, tokens, post, get, stub } = await gather("Maria", "Giorgos", "Anna", "Petros");
    let view = (await post(0, "/start")).view!;
    const missing = view.turn;
    const waiting = (missing + 1) % 4;

    // Nobody is connected, so the game rests.
    await longGone(stub, missing);
    await runDurableObjectAlarm(stub);
    expect((await get(0)).view!.version).toBe(view.version);

    await change(stub, (t) => void (t.chairs[missing]!.left = Date.now() - 5_000));
    await connect(table, tokens[waiting]!);
    await runDurableObjectAlarm(stub);
    expect((await get(0)).view!.version).toBe(view.version);
    // The next look is set for when the 45 seconds are over.
    const due = await runInDurableObject(stub, (_, state) => state.storage.getAlarm());
    expect(due! - Date.now()).toBeGreaterThan(35_000);
    expect(due! - Date.now()).toBeLessThan(41_000);

    await longGone(stub, missing);
    await runDurableObjectAlarm(stub);
    view = (await get(0)).view!;
    expect(view.calls.at(-1)?.seat).toBe(missing);
    // It is now the turn of someone who is here. Nobody moves for them.
    expect(view.turn).toBe(waiting);
    await runDurableObjectAlarm(stub);
    expect((await get(0)).view!.version).toBe(view.version);
  });

  it("lets a late friend take a bot's seat, and nobody take a person's", async () => {
    const { table, post } = await gather("Maria", "Giorgos", "Anna");
    await post(0, "/start");
    const petros = await call("POST", `/${table}/join`, "", { name: "Petros" });
    expect(petros).toMatchObject({ status: 200, seat: 3 });
    expect(petros.view!.hand).toHaveLength(8);
    expect(await call("POST", `/${table}/join`, "", { name: "Maria" })).toMatchObject({ status: 409, code: "tableFull" });
  });

  it("gives a seat back by name to someone who lost their browser, but never while they are connected", async () => {
    const { table, tokens, post, get, stub } = await gather("Maria", "Giorgos", "Anna", "Petros");
    await post(0, "/start");
    const { hand } = (await get(1)).view!;
    const live = await connect(table, tokens[1]!);
    const back = () => call("POST", `/${table}/join`, "", { name: "giorgos" });
    expect(await back()).toMatchObject({ status: 409 });
    live.socket.close(1000);
    await expect.poll(async () => (await get(0)).players[1]!.here).toBe(false);
    expect(await back()).toMatchObject({ status: 409 });
    await longGone(stub, 1);
    const returned = await back();
    expect(returned).toMatchObject({ status: 200, seat: 1 });
    expect(returned.view!.hand).toEqual(hand);
    expect(await get(1)).toMatchObject({ status: 401 });
  });

  it("hands the seat to a bot when someone leaves for good", async () => {
    const { get, post } = await gather("Maria", "Giorgos");
    await post(0, "/start");
    await post(1, "/leave");
    expect(kinds(await get(0))).toEqual(["person", "bot", "bot", "bot"]);
  });
});

it("plays again at the same table, and still reviews the last game", async () => {
  const { post, get } = await gather("Maria", "Giorgos", "Anna", "Petros");
  let view = (await post(0, "/start")).view!;
  for (let i = 0; view.phase !== "gameOver"; i++) {
    if (i > 2000) throw new Error("the game never ended");
    const { legal } = (await get(view.turn)).view!;
    const action =
      view.phase === "handOver" ? { type: "nextHand" }
      : legal?.phase === "playing" ? { type: "play", card: legal.cards[0] }
      : legal?.phase === "bidding" && !view.contract ? { type: "bid", points: 80, trump: "H" }
      : { type: "pass" };
    view = (await post(view.turn, "/actions", { version: view.version, action })).view!;
  }
  // Anyone may start the next one. Pressing together starts one, not two.
  const both = await Promise.all([post(2, "/start"), post(3, "/start")]);
  expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  const next = await get(0);
  expect(next).toMatchObject({ round: 2, view: { scores: [0, 0], phase: "bidding" } });
  expect(await get(0, "/review/1/0")).toMatchObject({ status: 200, review: { hand: 0 } });
  expect(await get(0, "/review/2/0")).toMatchObject({ status: 404 });
  expect(await get(0, "/review/3/0")).toMatchObject({ status: 404 });
}, 30_000);

describe("reactions", () => {
  it("reach everyone at the table, are never stored, and cannot be spammed", async () => {
    const { table, tokens, post, get } = await gather("Maria", "Giorgos");
    const maria = await connect(table, tokens[0]!);
    const before = (await get(0)).revision;
    expect(await post(1, "/react", { reaction: "bravo" })).toMatchObject({ status: 200 });
    await expect.poll(() => maria.screens.at(-1)).toMatchObject({ reaction: "bravo", seat: 1 });
    expect(await post(1, "/react", { reaction: "haha" })).toMatchObject({ status: 429, code: "tooFast" });
    expect(await post(0, "/react", { reaction: "haha" })).toMatchObject({ status: 200 });
    for (const reaction of ["<b>hi</b>", "", null, 3]) expect(await post(0, "/react", { reaction })).toMatchObject({ status: 400, code: "badReaction" });
    expect(await call("POST", `/${table}/react`, "wrong", { reaction: "bravo" })).toMatchObject({ status: 401 });
    expect((await get(0)).revision).toBe(before);
  });
});
