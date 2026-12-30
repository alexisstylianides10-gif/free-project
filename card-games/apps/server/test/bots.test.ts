import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import type { Action, View } from "@cards/pilotta";
import { describe, expect, it } from "vitest";
import type { Env } from "../src/table.ts";

interface Screen {
  seat: number;
  players: { kind: string }[];
  round: number;
  view: View;
}

const tables = (env as unknown as Env).TABLES;

const post = async (path: string, body?: unknown, token = "") => {
  const r = await SELF.fetch(`https://x/api/tables${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, ...((await r.json()) as Screen & { table: string; token: string; code?: string }) };
};

async function soloTable(bots = "easy") {
  const { table } = await post("", { game: "pilotta", options: { target: 151 }, bots });
  const joined = await post(`/${table}/join`);
  return { ...joined, table };
}

const connect = (table: string, protocol: string) =>
  SELF.fetch(`https://x/api/tables/${table}/live`, { headers: { upgrade: "websocket", "sec-websocket-protocol": protocol } });

describe("playing with bots", () => {
  it("starts as soon as one person sits down", async () => {
    const solo = await soloTable();
    expect(solo).toMatchObject({ seat: 0, players: [{ kind: "person" }, { kind: "bot" }, { kind: "bot" }, { kind: "bot" }] });
    expect(solo.view.hand).toHaveLength(8);
    expect(await post(`/${solo.table}/join`)).toMatchObject({ status: 409, code: "tableFull" });
    expect(await post("", { game: "pilotta", bots: "impossible" })).toMatchObject({ status: 400, code: "badBots" });
  });

  it("plays a whole game, bots moving one at a time, and pushes every move", async () => {
    const { table, token } = await soloTable();
    const response = await connect(table, `cards.live, ${token}`);
    expect(response.status).toBe(101);
    expect(response.headers.get("sec-websocket-protocol")).toBe("cards.live");
    const socket = response.webSocket!;
    const pushed: Screen[] = [];
    socket.addEventListener("message", (e) => void pushed.push(JSON.parse(e.data as string)));
    socket.accept();

    const stub = tables.getByName(table);
    const look = async () => {
      const r = await SELF.fetch(`https://x/api/tables/${table}`, { headers: { authorization: `Bearer ${token}` } });
      return (await r.json()) as Screen;
    };
    let { view } = await look();
    for (let moves = 0; view.phase !== "gameOver"; moves++) {
      if (moves > 3000) throw new Error("the game never ended");
      let action: Action | null = null;
      if (view.phase === "handOver") action = { type: "nextHand" };
      else if (view.legal?.phase === "playing") {
        action = view.legal.declarations.length > 0 ? { type: "declare", picks: [0] } : { type: "play", card: view.legal.cards[0]! };
      } else if (view.legal) action = { type: "pass" };

      if (action) {
        const answer = await post(`/${table}/actions`, { version: view.version, action }, token);
        expect(answer).toMatchObject({ status: 200 });
        view = answer.view;
      }
      else {
        const before = view.version;
        await runDurableObjectAlarm(stub);
        view = (await look()).view;
        expect(view.version).toBe(before + 1);
      }
    }
    const reviewed = () => SELF.fetch(`https://x/api/tables/${table}/review/1/0`, { headers: { authorization: `Bearer ${token}` } }).then((r) => r.text());
    const review = await reviewed();
    expect(JSON.parse(review).review).toMatchObject({ hand: 0, mistakes: expect.any(Array) });
    expect(await reviewed()).toBe(review);
    await expect.poll(() => pushed.at(-1)?.view.phase).toBe("gameOver");
    const versions = pushed.map((p) => p.view.version);
    expect(versions).toEqual(versions.map((_, i) => versions[0]! + i));
    expect(pushed.every((p) => p.seat === 0)).toBe(true);
  }, 30_000);

  it("gives a hint that can be played, and only to someone alone with bots", async () => {
    const { table, token } = await soloTable();
    const get = async (path: string, as = token) => {
      const r = await SELF.fetch(`https://x/api/tables/${table}${path}`, { headers: { authorization: `Bearer ${as}` } });
      return { status: r.status, ...((await r.json()) as Screen & { hint: { action: Action; why: object }; version: number; code?: string }) };
    };
    let screen = await get("");
    while (!screen.view.legal) {
      expect(await get("/hint")).toMatchObject({ status: 409, code: "notYourTurn" });
      await runDurableObjectAlarm(tables.getByName(table));
      screen = await get("");
    }
    const { status, hint, version } = await get("/hint");
    expect(status).toBe(200);
    expect(await post(`/${table}/actions`, { version, action: hint.action }, token)).toMatchObject({ status: 200 });
    expect(await get("/hint", "wrong")).toMatchObject({ status: 401 });
    expect(await get("/review/1/0")).toMatchObject({ status: 404, code: "noHand" });
    expect(await get("/review/1/x")).toMatchObject({ status: 404 });
    expect(await get("/hint/1")).toMatchObject({ status: 404 });

    const { table: friends } = await post("", { game: "pilotta", friends: true });
    const seats = [];
    for (let i = 0; i < 2; i++) seats.push(await post(`/${friends}/join`, { name: `P${i}` }));
    await post(`/${friends}/start`, {}, seats[0]!.token);
    const r = await SELF.fetch(`https://x/api/tables/${friends}/hint`, { headers: { authorization: `Bearer ${seats[0]!.token}` } });
    expect(r.status).toBe(403);
    await r.text();
  });

  it("only opens a live connection for a seated player", async () => {
    const { table, token } = await soloTable();
    expect((await connect(table, "cards.live, wrong")).status).toBe(401);
    expect((await connect(table, "cards.live")).status).toBe(401);
    expect((await connect(table, token)).status).toBe(400);
    expect((await connect("AAAAAAAAAAAA", "cards.live, x")).status).toBe(404);
    const plain = await SELF.fetch(`https://x/api/tables/${table}/live`);
    expect(plain.status).toBe(426);
    await plain.text();
  });

  it("deletes a table nobody uses", async () => {
    const { table } = await post("", { game: "pilotta" });
    const stub = tables.getByName(table);
    const due = await runInDurableObject(stub, (_, state) => state.storage.getAlarm());
    expect(due! - Date.now()).toBeGreaterThan(6 * 24 * 3600 * 1000);
    await runInDurableObject(stub, async (_, state) => {
      const stored = (await state.storage.get<{ touched: number }>("table"))!;
      await state.storage.put("table", { ...stored, touched: Date.now() - 8 * 24 * 3600 * 1000 });
    });
    await runDurableObjectAlarm(stub);
    expect(await post(`/${table}/join`)).toMatchObject({ status: 404, code: "noTable" });
  });
});
