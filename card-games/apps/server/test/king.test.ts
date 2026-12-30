import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import type { State, View } from "@cards/king";
import { expect, it } from "vitest";
import type { Env } from "../src/table.ts";

const tables = (env as unknown as Env).TABLES;

async function call(method: string, path: string, token = "", body?: unknown) {
  const r = await SELF.fetch(`https://x/api/tables${path}`, {
    method, headers: { authorization: `Bearer ${token}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, ...(JSON.parse(await r.text()) as { table: string; token: string; code?: string; view: View; outcome: { places: number[]; scores: number[] } | null }) };
}

it("king plays a whole game against bots, and tells the outcome", async () => {
  const { table } = await call("POST", "", "", { game: "king", bots: "medium", seats: 4 });
  const { token } = await call("POST", `/${table}/join`, "", {});
  const stub = tables.getByName(table);
  const phases = new Set<string>();
  for (let i = 0; i < 1_500; i++) {
    // Let the bots move until it is my turn.
    const state = await runInDurableObject(stub, async (_, ctx) => {
      const t = (await ctx.storage.get<{ state: State; movedAt: number }>("table"))!;
      if (t.state.turn === 0 || t.state.phase === "handOver" || t.state.phase === "gameOver") return t.state;
      await ctx.storage.put("table", { ...t, movedAt: t.movedAt - 5_000 });
      await ctx.storage.setAlarm(Date.now() + 60_000);
      return null;
    });
    if (!state) {
      await runDurableObjectAlarm(stub);
      continue;
    }
    phases.add(state.phase);
    const { view, outcome } = await call("GET", `/${table}`, token);
    expect(view.hand).toEqual(state.hands[0]);
    expect(view).not.toHaveProperty("hands");
    if (state.phase === "gameOver") {
      expect(outcome!.scores.reduce((a, b) => a + b)).toBe(0);
      expect(Math.min(...outcome!.places)).toBe(1);
      expect(phases).toEqual(new Set(["playing", "trumps", "handOver", "gameOver"]));
      return;
    }
    const { legal } = view;
    if (legal?.phase === "playing") {
      const barred = view.hand.find((c) => !legal.cards.includes(c));
      if (barred && view.deal === 1) expect((await call("POST", `/${table}/actions`, token, { version: view.version, action: { type: "play", card: barred } })).code).toBe("cardNotAllowed");
    }
    const action = !legal ? { type: "nextHand" } : legal.phase === "trumps" ? { type: "trumps", suit: "S" } : { type: "play", card: legal.cards[0] };
    expect((await call("POST", `/${table}/actions`, token, { version: view.version, action })).status).toBe(200);
  }
  throw new Error("never ended");
}, 60_000);
