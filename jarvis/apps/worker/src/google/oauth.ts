import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { requireUser, type App } from "../session";
import { decrypt, encrypt, randomToken, sha256 } from "../lib/crypto";
import { audit } from "../lib/db";
import type { Status } from "../shared";

/** gmail.modify covers reading, drafting, sending and labels. It cannot permanently delete mail. */
const SCOPES = {
  gmail: ["https://www.googleapis.com/auth/gmail.modify"],
  calendar: ["https://www.googleapis.com/auth/calendar.events"],
  contacts: ["https://www.googleapis.com/auth/contacts.readonly"],
} as const;
export type Service = keyof typeof SCOPES;
const SERVICES = Object.keys(SCOPES) as Service[];

interface Credentials { accessToken: string; refreshToken: string; expiresAt: number }
interface TokenResponse { access_token: string; refresh_token?: string; expires_in: number; scope: string; id_token?: string }
interface Row { account: string; scopes: string; credentials: string; status: "connected" | "expired" }

export class GoogleError extends Error {}

const context = (userId: string) => `google:${userId}`;
const servicesIn = (scopes: string) => { const granted = scopes.split(" "); return SERVICES.filter((s) => SCOPES[s].every((x) => granted.includes(x))); };
const load = (env: Env, userId: string) =>
  env.DB.prepare("SELECT account, scopes, credentials, status FROM integrations WHERE user_id = ? AND provider = 'google'").bind(userId).first<Row>();

export async function googleStatus(env: Env, userId: string): Promise<Status["google"]> {
  const row = await load(env, userId);
  return {
    configured: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
    connected: row?.status === "connected",
    expired: row?.status === "expired",
    account: row?.account ?? null,
    services: row?.status === "connected" ? servicesIn(row.scopes) : [],
  };
}

const tokenRequest = (params: Record<string, string>) =>
  fetch("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams(params) });

async function accessToken(env: Env, userId: string, service: Service): Promise<string> {
  const row = await load(env, userId);
  if (!row) throw new GoogleError("Google is not connected. Connect it in Settings.");
  if (row.status === "expired") throw new GoogleError("Google access has expired. Reconnect it in Settings.");
  if (!servicesIn(row.scopes).includes(service)) throw new GoogleError(`Permission for ${service} was not granted. Reconnect Google in Settings and allow it.`);
  const creds: Credentials = JSON.parse(await decrypt(row.credentials, env.CREDENTIALS_KEY, context(userId)));
  if (creds.expiresAt > Date.now() + 60_000) return creds.accessToken;

  const res = await tokenRequest({ client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET!, grant_type: "refresh_token", refresh_token: creds.refreshToken });
  if (!res.ok) {
    const { error } = await res.json<{ error?: string }>().catch(() => ({ error: undefined }));
    if (error !== "invalid_grant") throw new GoogleError("Google did not respond properly. Try again shortly.");
    await env.DB.prepare("UPDATE integrations SET status = 'expired' WHERE user_id = ? AND provider = 'google'").bind(userId).run();
    await audit(env, userId, "google.expired", "failed");
    throw new GoogleError("Google access has expired. Reconnect it in Settings.");
  }
  const fresh = await res.json<TokenResponse>();
  const next: Credentials = { accessToken: fresh.access_token, refreshToken: fresh.refresh_token ?? creds.refreshToken, expiresAt: Date.now() + fresh.expires_in * 1000 };
  await env.DB.prepare("UPDATE integrations SET credentials = ? WHERE user_id = ? AND provider = 'google'")
    .bind(await encrypt(JSON.stringify(next), env.CREDENTIALS_KEY, context(userId)), userId).run();
  return next.accessToken;
}

export async function google<T>(env: Env, userId: string, service: Service, url: string, init?: { method: string; json?: unknown }): Promise<T> {
  const res = await fetch(url, {
    method: init?.method ?? "GET",
    headers: { Authorization: `Bearer ${await accessToken(env, userId, service)}`, ...(init?.json ? { "Content-Type": "application/json" } : {}) },
    body: init?.json ? JSON.stringify(init.json) : undefined,
  });
  if (res.status === 204) return undefined as T;
  if (!res.ok) {
    const detail = await res.json<{ error?: { message?: string } }>().catch(() => null);
    throw new GoogleError(`Google refused the request (${res.status}): ${detail?.error?.message ?? "no reason given"}`);
  }
  return res.json<T>();
}

export async function revokeGoogle(env: Env, userId: string) {
  const row = await load(env, userId);
  if (!row) return;
  // Local deletion must succeed even if Google is unreachable or the key was rotated.
  try {
    const creds: Credentials = JSON.parse(await decrypt(row.credentials, env.CREDENTIALS_KEY, context(userId)));
    await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", body: new URLSearchParams({ token: creds.refreshToken }) });
  } catch (error) {
    console.warn(JSON.stringify({ event: "google.revoke_failed", error: String(error) }));
  }
  await env.DB.prepare("DELETE FROM integrations WHERE user_id = ? AND provider = 'google'").bind(userId).run();
}

const redirectUri = (url: string) => `${new URL(url).origin}/api/google/callback`;

export const googleRoutes = new Hono<App>()
  .use("/*", requireUser)
  .post("/connect", async (c) => {
    if (!c.env.GOOGLE_CLIENT_ID || !c.env.GOOGLE_CLIENT_SECRET) throw new HTTPException(503, { message: "Google sign-in is not set up on this server yet. See docs/SETUP.md." });
    const state = randomToken(), verifier = randomToken(48), now = Date.now();
    await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM oauth_states WHERE expires_at < ?").bind(now),
      c.env.DB.prepare("INSERT INTO oauth_states (state_hash, user_id, verifier, expires_at) VALUES (?,?,?,?)").bind(await sha256(state), c.get("user").id, verifier, now + 10 * 60_000),
    ]);
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({
      client_id: c.env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri(c.req.url), response_type: "code",
      scope: ["openid", "email", ...SERVICES.flatMap((s) => SCOPES[s])].join(" "),
      access_type: "offline", prompt: "consent", state, code_challenge: await sha256(verifier), code_challenge_method: "S256",
    }).toString();
    return c.json({ url: url.toString() });
  })
  .get("/callback", async (c) => {
    const { id: userId } = c.get("user");
    const back = (result: string) => c.redirect(`/settings?google=${result}`);
    const { state = "", code } = c.req.query();
    // Single use, and only for the signed-in user who started it.
    const saved = await c.env.DB.prepare("DELETE FROM oauth_states WHERE state_hash = ? AND user_id = ? RETURNING verifier, expires_at")
      .bind(await sha256(state), userId).first<{ verifier: string; expires_at: number }>();
    if (!saved || saved.expires_at < Date.now()) return back("invalid");
    if (!code) return back("declined");
    const res = await tokenRequest({
      client_id: c.env.GOOGLE_CLIENT_ID!, client_secret: c.env.GOOGLE_CLIENT_SECRET!, code,
      code_verifier: saved.verifier, grant_type: "authorization_code", redirect_uri: redirectUri(c.req.url),
    });
    if (!res.ok) return back("failed");
    const tokens = await res.json<TokenResponse>();
    if (!tokens.refresh_token) return back("failed");
    const who = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${tokens.access_token}` } });
    const { email = "Google account" } = who.ok ? await who.json<{ email?: string }>() : {};
    const creds: Credentials = { accessToken: tokens.access_token, refreshToken: tokens.refresh_token, expiresAt: Date.now() + tokens.expires_in * 1000 };
    await c.env.DB.prepare(
      `INSERT INTO integrations (user_id, provider, account, scopes, credentials, status, connected_at) VALUES (?,'google',?,?,?,'connected',?)
       ON CONFLICT(user_id, provider) DO UPDATE SET account = excluded.account, scopes = excluded.scopes, credentials = excluded.credentials, status = 'connected', connected_at = excluded.connected_at`,
    ).bind(userId, email, tokens.scope, await encrypt(JSON.stringify(creds), c.env.CREDENTIALS_KEY, context(userId)), Date.now()).run();
    await c.env.HUB.getByName(userId).schedule(userId); // start watching for new mail and events
    await audit(c.env, userId, "google.connected", "ok", servicesIn(tokens.scope).join(", ") || "no services granted");
    return back(servicesIn(tokens.scope).length === SERVICES.length ? "connected" : "partial");
  })
  .post("/disconnect", async (c) => {
    await revokeGoogle(c.env, c.get("user").id);
    await audit(c.env, c.get("user").id, "google.disconnected", "ok");
    return c.json({ ok: true });
  });
