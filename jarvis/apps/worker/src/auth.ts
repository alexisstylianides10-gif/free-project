import { Hono, type Context } from "hono";
import { deleteCookie, setCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { hashPassword, randomToken, safeEqual, sha256, verifyPassword } from "./lib/crypto";
import { allow, audit, readSettings } from "./lib/db";
import { revokeGoogle } from "./google/oauth";
import { createRoutine, MORNING_BRIEFING } from "./routines";
import { body, cookieName, isHttps, MINUTE, requireUser, SESSION_MS, type App } from "./session";

async function startSession(c: Context<App>, userId: string, device: string) {
  const token = randomToken();
  const now = Date.now();
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND expires_at < ?").bind(userId, now),
    c.env.DB.prepare("INSERT INTO sessions (id, user_id, token_hash, device, created_at, last_seen_at, expires_at) VALUES (?,?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), userId, await sha256(token), device, now, now, now + SESSION_MS),
  ]);
  // Browsers get an HttpOnly cookie. Only clients without an Origin (native apps) ever see the raw token.
  if (!c.req.header("Origin")) return { token };
  setCookie(c, cookieName(c), token, { httpOnly: true, secure: isHttps(c), sameSite: "Lax", path: "/", maxAge: SESSION_MS / 1000 });
  return {};
}

const ip = (c: Context) => c.req.header("CF-Connecting-IP") ?? "local";
const email = z.string().trim().toLowerCase().pipe(z.email().max(200));
const password = z.string().min(12, "Use at least 12 characters").max(200);
const device = z.string().trim().min(1).max(80).default("Unknown device");
// Compared against when the email is unknown, so both paths cost the same.
const DUMMY_HASH = `pbkdf2$100000$${"A".repeat(22)}$${"A".repeat(43)}`;

export const authRoutes = new Hono<App>()
  .post("/register", async (c) => {
    if (!(await allow(c.env, `register:${ip(c)}`, 5, 15 * MINUTE))) throw new HTTPException(429, { message: "Too many attempts. Try again in 15 minutes." });
    const input = await body(c, z.object({ setupCode: z.string(), email, password, name: z.string().trim().min(1).max(80), device, timezone: z.string().optional() }));
    if (!c.env.SETUP_CODE || !(await safeEqual(input.setupCode, c.env.SETUP_CODE))) throw new HTTPException(403, { message: "That setup code is not right" });
    const id = crypto.randomUUID();
    const settings = readSettings(JSON.stringify(input.timezone ? { timezone: input.timezone } : {}), c.env);
    const made = await c.env.DB.prepare("INSERT INTO users (id, email, name, password_hash, settings, created_at) VALUES (?,?,?,?,?,?) ON CONFLICT(email) DO NOTHING RETURNING id")
      .bind(id, input.email, input.name, await hashPassword(input.password), JSON.stringify({ timezone: settings.timezone }), Date.now()).first();
    if (!made) throw new HTTPException(409, { message: "An account with that email already exists" });
    await audit(c.env, id, "account.created", "ok");
    await createRoutine(c.env, id, MORNING_BRIEFING);
    return c.json(await startSession(c, id, input.device), 201);
  })
  .post("/login", async (c) => {
    const input = await body(c, z.object({ email, password: z.string().max(200), device }));
    const allowed = await Promise.all([allow(c.env, `login:${ip(c)}`, 20, 15 * MINUTE), allow(c.env, `login:${input.email}`, 10, 15 * MINUTE)]);
    if (allowed.includes(false)) throw new HTTPException(429, { message: "Too many attempts. Try again in 15 minutes." });
    const row = await c.env.DB.prepare("SELECT id, password_hash FROM users WHERE email = ?").bind(input.email).first<{ id: string; password_hash: string }>();
    const ok = await verifyPassword(input.password, row?.password_hash ?? DUMMY_HASH);
    if (!row || !ok) {
      if (row) await audit(c.env, row.id, "login", "failed", input.device);
      throw new HTTPException(401, { message: "Email or password is incorrect" });
    }
    await audit(c.env, row.id, "login", "ok", input.device);
    return c.json(await startSession(c, row.id, input.device));
  })
  .use("/*", requireUser)
  .get("/me", (c) => c.json(c.get("user")))
  .post("/logout", async (c) => {
    await endSession(c, c.get("sessionId"));
    deleteCookie(c, cookieName(c), { path: "/", secure: isHttps(c) });
    return c.json({ ok: true });
  })
  .get("/sessions", async (c) => {
    const { results } = await c.env.DB.prepare("SELECT id, device, created_at AS createdAt, last_seen_at AS lastSeenAt FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY last_seen_at DESC")
      .bind(c.get("user").id, Date.now()).all<{ id: string }>();
    return c.json(results.map((s) => ({ ...s, current: s.id === c.get("sessionId") })));
  })
  .delete("/sessions/:id", async (c) => {
    await endSession(c, c.req.param("id"));
    return c.json({ ok: true });
  })
  .post("/password", async (c) => {
    const input = await body(c, z.object({ current: z.string().max(200), next: password }));
    await confirmPassword(c, input.current);
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(await hashPassword(input.next), c.get("user").id),
      c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND id <> ?").bind(c.get("user").id, c.get("sessionId")),
      c.env.DB.prepare("DELETE FROM ask_keys WHERE user_id = ?").bind(c.get("user").id),
    ]);
    await c.env.HUB.getByName(c.get("user").id).disconnect({ except: c.get("sessionId") });
    await audit(c.env, c.get("user").id, "password.changed", "ok");
    return c.json({ ok: true });
  })
  .post("/delete-account", async (c) => {
    const input = await body(c, z.object({ password: z.string().max(200) }));
    await confirmPassword(c, input.password);
    const { id } = c.get("user");
    await revokeGoogle(c.env, id);
    await c.env.HUB.getByName(id).erase();
    await c.env.DB.prepare("DELETE FROM users WHERE id = ?").bind(id).run();
    deleteCookie(c, cookieName(c), { path: "/", secure: isHttps(c) });
    return c.json({ ok: true });
  });

async function confirmPassword(c: Context<App>, attempt: string) {
  const { id } = c.get("user");
  if (!(await allow(c.env, `confirm:${id}`, 10, 15 * MINUTE))) throw new HTTPException(429, { message: "Too many attempts. Try again in 15 minutes." });
  const row = await c.env.DB.prepare("SELECT password_hash FROM users WHERE id = ?").bind(id).first<{ password_hash: string }>();
  if (!row || !(await verifyPassword(attempt, row.password_hash))) throw new HTTPException(403, { message: "Your current password is not right" });
}

async function endSession(c: Context<App>, sessionId: string) {
  const userId = c.get("user").id;
  await c.env.DB.prepare("DELETE FROM sessions WHERE id = ? AND user_id = ?").bind(sessionId, userId).run();
  await c.env.HUB.getByName(userId).disconnect({ only: sessionId });
}
