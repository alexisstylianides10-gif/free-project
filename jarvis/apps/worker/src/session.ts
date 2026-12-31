import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { sha256 } from "./lib/crypto";
import { readSettings } from "./lib/db";
import type { User } from "./shared";

export type App = { Bindings: Env; Variables: { user: User; sessionId: string } };
export const SESSION_MS = 30 * 24 * 3600_000;
export const MINUTE = 60_000;

export const isHttps = (c: Context) => new URL(c.req.url).protocol === "https:";
export const cookieName = (c: Context) => (isHttps(c) ? "__Host-jarvis" : "jarvis");

/** Parses a JSON body against a schema or answers 400 with a readable reason. */
export async function body<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw new HTTPException(400, { message: z.prettifyError(parsed.error) });
  return parsed.data;
}

/** Rejects cross-site requests. Native apps send no Origin and authenticate with a bearer token. */
export const sameOrigin = createMiddleware<App>(async (c, next) => {
  const origin = c.req.header("Origin");
  const unsafe = !["GET", "HEAD"].includes(c.req.method) || c.req.header("Upgrade") === "websocket";
  if (unsafe) {
    const ok = origin ? origin === new URL(c.req.url).origin : !getCookie(c, cookieName(c));
    if (!ok) throw new HTTPException(403, { message: "Cross-site request refused" });
  }
  await next();
});

export const requireUser = createMiddleware<App>(async (c, next) => {
  const token = c.req.header("Authorization")?.match(/^Bearer (.+)$/)?.[1] ?? getCookie(c, cookieName(c));
  const now = Date.now();
  const row = token && await c.env.DB.prepare(
    `SELECT s.id AS session_id, s.last_seen_at, u.id, u.email, u.name, u.settings FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`,
  ).bind(await sha256(token), now).first<{ session_id: string; last_seen_at: number; id: string; email: string; name: string; settings: string }>();
  if (!row) throw new HTTPException(401, { message: "Please sign in" });
  if (now - row.last_seen_at > 5 * MINUTE) {
    c.executionCtx.waitUntil(c.env.DB.prepare("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?").bind(now, now + SESSION_MS, row.session_id).run());
  }
  c.set("user", { id: row.id, email: row.email, name: row.name, settings: readSettings(row.settings, c.env) });
  c.set("sessionId", row.session_id);
  await next();
});

/** Passes a signed-in device's connection on to the user's hub, which trusts these headers, so none may come from outside. */
export function asDevice(c: Context<App>, extra: Record<string, string> = {}): Request {
  const request = new Request(c.req.raw);
  for (const name of ["X-Computer-Id", "X-Live"]) request.headers.delete(name);
  for (const [name, value] of Object.entries({ "X-Session-Id": c.get("sessionId"), "X-User-Id": c.get("user").id, ...extra })) request.headers.set(name, value);
  return request;
}
