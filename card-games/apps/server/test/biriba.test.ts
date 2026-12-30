import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import type { State, View } from "@cards/biriba";
import { describe, expect, it } from "vitest";
import type { Env } from "../src/table.ts";

const tables = (env as unknown as Env).TABLES;

async function call(method: string, path: string, token = "", body?: unknown) {
  const r = await SELF.fetch(`https://x/api/tables${path}`, {
    method, headers: { authorization: `Bearer ${token}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await r.text();
  return { status: r.status, ...(JSON.parse(text) as { table: string; token: string; code?: string; clock: { left: number } | null; players: { asleep?: boolean }[]; view: View }) };
}

const drain = async (stub: ReturnType<Env["TABLES"]["getByName"]>, until: (s: State) => boolean, shift = 5_000) => {
  for (let i = 0; i < 400; i++) {
    const done = await runInDurableObject(stub, async (_, ctx) => {
      const t = (await ctx.storage.get<{ state: State; movedAt: number; clockFrom: number | null }>("table"))!;
      if (until(t.state)) return true;
      t.movedAt -= shift;
      if (t.clockFrom !== null) t.clockFrom -= shift;
      await ctx.storage.put("table", t);
      await ctx.storage.setAlarm(Date.now() + 60_000);
      return false;
    });
    if (done) return;
    await runDurableObjectAlarm(stub);
  }
  throw new Error("never happened");
};

describe("biriba on the server", () => {
  it.each([4, 2])("plays against bots at a table for %i", async (seats) => {
    const { table } = await call("POST", "", "", { game: "biriba", bots: "hard", seats });
    const { token } = await call("POST", `/${table}/join`, "", {});
    const stub = tables.getByName(table);
    let turns = 0;
    for (; turns < 3; turns++) {
      await drain(stub, (s) => s.turn === 0 && s.phase === "draw");
      let { view } = await call("GET", `/${table}`, token);
      expect(view.handSizes).toHaveLength(seats);
      ({ view } = await call("POST", `/${table}/actions`, token, { version: view.version, action: { type: "draw" } }));
      expect(view.legal).toMatchObject({ phase: "play" });
      const after = await call("POST", `/${table}/actions`, token, { version: view.version, action: { type: "discard", card: view.hand[0] } });
      expect(after.status).toBe(200);
      expect(after.view.pile.at(-1)).toBe(view.hand[0]);
    }
  });

  it("gives one clock to the whole turn, and counts a missed turn once", async () => {
    const { table } = await call("POST", "", "", { game: "biriba", friends: true, clock: 60, seats: 2 });
    const tokens = [];
    for (const name of ["Anna", "Maria"]) tokens.push((await call("POST", `/${table}/join`, "", { name })).token);
    for (const token of tokens) {
      const socket = (await SELF.fetch(`https://x/api/tables/${table}/live`, { headers: { upgrade: "websocket", "sec-websocket-protocol": `cards.live, ${token}` } })).webSocket!;
      socket.accept();
    }
    const stub = tables.getByName(table);
    const { view } = await call("POST", `/${table}/start`, tokens[0]);
    const who = tokens[view.turn]!;
    await runInDurableObject(stub, async (_, ctx) => {
      const t = (await ctx.storage.get<{ movedAt: number; clockFrom: number }>("table"))!;
      await ctx.storage.put("table", { ...t, movedAt: t.movedAt - 40_000, clockFrom: t.clockFrom - 40_000 });
    });
    const drawn = await call("POST", `/${table}/actions`, who, { version: view.version, action: { type: "draw" } });
    // Drawing took 40 seconds, so about 20 are left for the rest.
    expect(drawn.clock!.left).toBeLessThan(22_000);
    await drain(stub, (s) => s.turn !== view.turn, 30_000);
    const missed = await runInDurableObject(stub, async (_, ctx) => (await ctx.storage.get<{ chairs: { missed: number }[] }>("table"))!.chairs.map((c) => c.missed));
    expect(missed[view.turn]).toBe(1);
  });
});
