import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import type { State, View } from "@cards/agonia";
import { expect, it } from "vitest";
import type { Env } from "../src/env.ts";

const tables = (env as unknown as Env).TABLES;

async function call(method: string, path: string, token = "", body?: unknown) {
  const r = await SELF.fetch(`https://x/api/tables${path}`, {
    method, headers: { authorization: `Bearer ${token}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, ...(JSON.parse(await r.text()) as { table: string; token: string; code?: string; view: View; outcome: { places: number[]; scores: number[] } | null }) };
}

it.each([2, 3, 4])("agonia plays a whole game against bots at a table for %i, and tells the outcome", async (seats) => {
  const { table } = await call("POST", "", "", { game: "agonia", bots: "medium", seats });
  const { token } = await call("POST", `/${table}/join`, "", {});
  const stub = tables.getByName(table);
  let refused = false;
  for (let i = 0; i < 2_000; i++) {
    // Let the bots move until it is my turn.
    const state = await runInDurableObject(stub, async (_, ctx) => {
      const t = (await ctx.storage.get<{ state: State; movedAt: number }>("table"))!;
      if (t.state.turn === 0 || t.state.phase !== "playing") return t.state;
      await ctx.storage.put("table", { ...t, movedAt: t.movedAt - 5_000 });
      await ctx.storage.setAlarm(Date.now() + 60_000);
      return null;
    });
    if (!state) {
      await runDurableObjectAlarm(stub);
      continue;
    }
    const { view, outcome } = await call("GET", `/${table}`, token);
    expect(view.hand).toEqual(state.hands[0]);
    for (const secret of ["hands", "deck", "pile", "lacks"]) expect(view).not.toHaveProperty(secret);
    if (state.phase === "gameOver") {
      expect(Math.max(...outcome!.scores)).toBeGreaterThanOrEqual(100);
      expect(outcome!.places).toHaveLength(seats);
      expect(outcome!.places.indexOf(1)).toBe(state.winner);
      expect(outcome!.scores[state.winner!]).toBe(Math.min(...outcome!.scores));
      return;
    }
    if (!refused && state.phase === "playing") {
      const other = state.hands[1]![0]!;
      expect((await call("POST", `/${table}/actions`, token, { version: view.version, action: { type: "play", card: other, suit: "H" } })).code).toBe("cardNotInHand");
      refused = true;
    }
    const card = view.legal?.cards[0];
    const action = !view.legal ? { type: "nextHand" } : card ? { type: "play", card, suit: "H" } : { type: view.legal.pass ? "pass" : "draw" };
    expect((await call("POST", `/${table}/actions`, token, { version: view.version, action })).status).toBe(200);
  }
  throw new Error("never ended");
}, 60_000);
