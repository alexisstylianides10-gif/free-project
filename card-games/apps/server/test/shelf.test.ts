import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { seededRandom } from "@cards/core";
import { expect, it } from "vitest";
import type { Env } from "../src/env.ts";

const tables = (env as unknown as Env).TABLES;
interface View {
  version: number;
  deal: number;
  hand: string[];
  moves: { type: string }[];
  result: { gains: number[] } | null;
  winner: number[] | null;
}
type State = { turn: number; phase: string; hands: string[][] };

async function call(method: string, path: string, token = "", body?: unknown) {
  const r = await SELF.fetch(`https://x/api/tables${path}`, {
    method, headers: { authorization: `Bearer ${token}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, ...(JSON.parse(await r.text()) as { table: string; token: string; code?: string; view: View; outcome: { places: number[]; scores: number[] } | null }) };
}

/** Short games are played to the end, the others until the second deal. */
it.each([
  ["kontsina", 2, 40], ["eksintaeksi", 2, 40], ["thanasis", 3, 2], ["koumkan", 3, 2], ["diloti", 4, 2],
  ["prefa", 3, 2], ["koupes", 4, 2], ["bourloto", 4, 2], ["vida", 4, 2],
])("the server runs %s for %i and keeps its secrets", async (game, seats, deals) => {
  const random = seededRandom(seats);
  const { table } = await call("POST", "", "", { game, bots: "easy", seats });
  const { token } = await call("POST", `/${table}/join`, "", {});
  const stub = tables.getByName(table);
  let refused = false;
  for (let i = 0; i < 3_000; i++) {
    // Let the bots move until it is my turn.
    const state = await runInDurableObject(stub, async (_, ctx) => {
      const t = (await ctx.storage.get<{ state: State; movedAt: number }>("table"))!;
      if (t.state.turn === 0 || ["handOver", "gameOver"].includes(t.state.phase)) return t.state;
      await ctx.storage.put("table", { ...t, movedAt: t.movedAt - 5_000 });
      await ctx.storage.setAlarm(Date.now() + 60_000);
      return null;
    });
    if (!state) {
      await runDurableObjectAlarm(stub);
      continue;
    }
    const { view, outcome } = await call("GET", `/${table}`, token);
    expect([...view.hand].sort()).toEqual([...state.hands[0]!].sort());
    for (const secret of ["hands", "deck", "talon", "voids"]) expect(view).not.toHaveProperty(secret);
    if (state.phase === "gameOver") {
      expect(outcome!.places).toContain(1);
      expect(deals).toBeGreaterThan(2);
      return;
    }
    if (view.deal >= deals) return;
    if (!refused && view.moves.length > 0) {
      const act = (action: unknown, version = view.version) => call("POST", `/${table}/actions`, token, { version, action });
      expect((await act({ type: "play", card: "nonsense" })).status).toBeGreaterThanOrEqual(400);
      expect((await act({ type: "cheat" })).status).toBeGreaterThanOrEqual(400);
      expect((await act(view.moves[0], view.version - 1)).status).toBeGreaterThanOrEqual(400);
      refused = true;
    }
    const action = view.result ? { type: "nextHand" } : view.moves[random(view.moves.length)];
    expect((await call("POST", `/${table}/actions`, token, { version: view.version, action })).status).toBe(200);
  }
  throw new Error("never ended");
}, 60_000);
