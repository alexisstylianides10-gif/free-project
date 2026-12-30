import type { Portrait } from "@cards/core";
import { digest, randomToken } from "./crypto.ts";
import { DAY, type Env, MINUTE } from "./env.ts";

/** Signed out after this long without a visit. */
const SESSION_DAYS = 90;
/** Changing how to sign in, or deleting the account, needs a sign-in this recent. */
const FRESH = 10 * MINUTE;

// "__Host-" makes browsers refuse the cookie from anywhere but this exact site over HTTPS.
export const SESSION = "__Host-session";
export const cookie = (name: string, value: string, seconds: number) => `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;
export const readCookie = (request: Request, name: string) =>
  request.headers.get("cookie")?.split(";").map((c) => c.trim()).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1) ?? "";

export interface User {
  id: string;
  username: string;
  name: string;
  face: Portrait;
  language: string;
  since: string;
  recovery: string | null;
}
/** Someone who is signed in. */
export interface Me extends User {
  session: string;
  /** Signed in just now. */
  fresh: boolean;
  /** Set when the cookie should last longer again. */
  cookies: string[];
}

type Row = Omit<User, "face"> & { face: string };
export const USER = "u.id, u.username, u.name, u.face, u.language, u.since, u.recovery";
export const readUser = (row: Row): User => ({ ...row, face: JSON.parse(row.face) });

/** The rows a new session needs, and its cookie. */
export async function newSession(env: Env, userId: string) {
  const token = randomToken();
  const now = Date.now();
  return {
    insert: env.DB.prepare("INSERT INTO sessions (hash, user_id, seen, proved) VALUES (?, ?, ?, ?)").bind(await digest(token), userId, now, now),
    cookie: cookie(SESSION, token, SESSION_DAYS * 24 * 3600),
  };
}

export async function whoIs(request: Request, env: Env): Promise<Me | null> {
  const token = readCookie(request, SESSION);
  if (!token) return null;
  const hash = await digest(token);
  const now = Date.now();
  const row = await env.DB.prepare(`SELECT ${USER}, s.seen, s.proved FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.hash = ?`).bind(hash).first<Row & { seen: number; proved: number }>();
  if (!row || row.seen < now - SESSION_DAYS * DAY) return null;
  const { seen, proved, ...user } = row;
  const cookies: string[] = [];
  // Written once a day at most, because writes are what the free plan has least of.
  if (seen < now - DAY) {
    await env.DB.batch([
      env.DB.prepare("UPDATE sessions SET seen = ? WHERE hash = ?").bind(now, hash),
      env.DB.prepare("UPDATE users SET seen = ? WHERE id = ?").bind(now, user.id),
    ]);
    cookies.push(cookie(SESSION, token, SESSION_DAYS * 24 * 3600));
  }
  return { ...readUser(user), session: hash, fresh: proved > now - FRESH, cookies };
}

/** Something that may be used once within the next minutes. */
export async function newTicket(env: Env, kind: string, data: unknown, minutes = 5): Promise<string> {
  const id = randomToken();
  await env.DB.prepare("INSERT INTO tickets (id, kind, data, expires) VALUES (?, ?, ?, ?)").bind(id, kind, JSON.stringify(data), Date.now() + minutes * MINUTE).run();
  return id;
}
/** Takes the ticket away and gives what it holds, or null if it was used, is too old or never existed. */
export async function useTicket<T>(env: Env, kind: string, id: string | null): Promise<T | null> {
  if (!id) return null;
  const row = await env.DB.prepare("DELETE FROM tickets WHERE id = ? AND kind = ? RETURNING data, expires").bind(id, kind).first<{ data: string; expires: number }>();
  return row && row.expires > Date.now() ? JSON.parse(row.data) : null;
}
