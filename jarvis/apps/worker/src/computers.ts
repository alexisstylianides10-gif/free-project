import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { ToolError } from "./agent/tool";
import { randomToken, sha256 } from "./lib/crypto";
import { allow, audit } from "./lib/db";
import { body, MINUTE, requireUser, type App } from "./session";
import type { Abilities, Computer } from "./shared";

const MAX_COMPUTERS = 5;
const PAIRING_MS = 10 * MINUTE;
// No 0, O, 1, I or L: it is read off one screen and typed into another.
const LETTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const newCode = () => [...crypto.getRandomValues(new Uint8Array(64))].filter((b) => b < 248).slice(0, 8).map((b) => LETTERS[b % 31]).join("");
const normalise = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");

export async function listComputers(env: Env, userId: string): Promise<Computer[]> {
  const [{ results }, online] = await Promise.all([
    env.DB.prepare("SELECT id, name, abilities, created_at AS createdAt, last_seen_at AS lastSeenAt FROM computers WHERE user_id = ? ORDER BY created_at").bind(userId).all<Omit<Computer, "online" | "abilities"> & { abilities: string }>(),
    env.HUB.getByName(userId).onlineComputers(),
  ]);
  return results.map((c) => ({ ...c, abilities: JSON.parse(c.abilities) as Partial<Abilities>, online: online.includes(c.id) }));
}

/** Sends one command to the named computer, or to the only one that is on. */
export async function command<T>(env: Env, userId: string, name: string | undefined, action: string, args: object, timeoutMs = 30_000): Promise<T> {
  const all = await listComputers(env, userId);
  if (!all.length) throw new ToolError("No computer is paired. The user can pair one on the Devices page.");
  const fits = name ? all.filter((c) => c.name.toLowerCase() === name.toLowerCase()) : all.filter((c) => c.online);
  if (name && !fits.length) throw new ToolError(`There is no computer called ${name}. Paired: ${all.map((c) => c.name).join(", ")}`);
  if (!fits.length) throw new ToolError(`No paired computer is connected. ${all.map((c) => c.name).join(", ")} must be switched on with the JARVIS agent running.`);
  if (fits.length > 1) throw new ToolError(`More than one computer fits. Say which: ${fits.map((c) => c.name).join(", ")}`);
  const result = await env.HUB.getByName(userId).command(fits[0]!.id, action, args, timeoutMs) as { ok: true; data: T } | { ok: false; error: string };
  if (!result.ok) throw new ToolError(result.error);
  return result.data;
}

export const computerRoutes = new Hono<App>()
  // The agent program swaps the code the user typed for a token of its own, good for commands only.
  .post("/claim", async (c) => {
    if (!(await allow(c.env, `claim:${c.req.header("CF-Connecting-IP") ?? "local"}`, 10, 15 * MINUTE))) throw new HTTPException(429, { message: "Too many attempts. Try again in 15 minutes." });
    const input = await body(c, z.object({ code: z.string().max(40), name: z.string().trim().min(1).max(60) }));
    const code = await c.env.DB.prepare("DELETE FROM computer_pairings WHERE code_hash = ? RETURNING user_id, expires_at").bind(await sha256(normalise(input.code))).first<{ user_id: string; expires_at: number }>();
    if (!code || code.expires_at < Date.now()) throw new HTTPException(403, { message: "That code is wrong or has expired. Get a new one on the Devices page." });
    const token = randomToken(), id = crypto.randomUUID();
    const made = await c.env.DB.prepare(`INSERT INTO computers (id, user_id, name, token_hash, created_at) SELECT ?1,?2,?3,?4,?5 WHERE (SELECT COUNT(*) FROM computers WHERE user_id = ?2) < ${MAX_COMPUTERS} RETURNING id`)
      .bind(id, code.user_id, input.name, await sha256(token), Date.now()).first();
    if (!made) throw new HTTPException(409, { message: `At most ${MAX_COMPUTERS} computers can be paired. Remove one first.` });
    await audit(c.env, code.user_id, "computer.paired", "ok", input.name);
    await c.env.HUB.getByName(code.user_id).broadcast({ type: "changed", what: "computers" });
    return c.json({ token, name: input.name }, 201);
  })
  .get("/connect", async (c) => {
    if (c.req.header("Upgrade") !== "websocket") throw new HTTPException(426, { message: "Expected a WebSocket" });
    const token = c.req.header("Authorization")?.match(/^Bearer (.+)$/)?.[1];
    const row = token && await c.env.DB.prepare("SELECT id, user_id FROM computers WHERE token_hash = ?").bind(await sha256(token)).first<{ id: string; user_id: string }>();
    if (!row) throw new HTTPException(401, { message: "This computer is no longer paired" });
    const request = new Request(c.req.raw);
    request.headers.delete("X-Live");
    request.headers.set("X-Computer-Id", row.id);
    request.headers.set("X-User-Id", row.user_id);
    return c.env.HUB.getByName(row.user_id).fetch(request);
  })
  .use("/*", requireUser)
  .get("/", async (c) => c.json(await listComputers(c.env, c.get("user").id)))
  .post("/pair", async (c) => {
    const { id } = c.get("user"), code = newCode(), expiresAt = Date.now() + PAIRING_MS;
    // One live code at a time.
    await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM computer_pairings WHERE user_id = ?").bind(id),
      c.env.DB.prepare("INSERT INTO computer_pairings (code_hash, user_id, expires_at) VALUES (?,?,?)").bind(await sha256(code), id, expiresAt),
    ]);
    return c.json({ code: `${code.slice(0, 4)}-${code.slice(4)}`, expiresAt });
  })
  .delete("/:id", async (c) => {
    const { id } = c.get("user");
    const gone = await c.env.DB.prepare("DELETE FROM computers WHERE id = ? AND user_id = ? RETURNING name").bind(c.req.param("id"), id).first<{ name: string }>();
    if (!gone) throw new HTTPException(404, { message: "No such computer" });
    await c.env.HUB.getByName(id).unpair(c.req.param("id"));
    await audit(c.env, id, "computer.removed", "ok", gone.name);
    return c.json({ ok: true });
  });
