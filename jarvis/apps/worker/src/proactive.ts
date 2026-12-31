import { importantUnread } from "./google/gmail";
import { listEvents } from "./google/calendar";
import { googleStatus } from "./google/oauth";
import { inWindow, utcToLocal } from "./lib/time";
import type { Status, User } from "./shared";

/** Something worth telling the user. `key` makes sure it is said only once. */
export interface Alert { key: string; title: string; body: string; path: string }

export const POLL_MS = 10 * 60_000;

export const isQuiet = ({ settings: s }: User, now = Date.now()) =>
  s.proactive.quiet && inWindow(utcToLocal(now, s.timezone).slice(11), s.proactive.quietFrom, s.proactive.quietTo);

/** Keeps the alerts that have not been given before, and records them as given. */
export async function unsaid<T extends { key: string }>(env: Env, userId: string, alerts: T[]): Promise<T[]> {
  if (!alerts.length) return [];
  const done = await env.DB.batch(alerts.map((a) => env.DB.prepare("INSERT INTO alerts_sent (user_id, key, created_at) VALUES (?,?,?) ON CONFLICT DO NOTHING RETURNING key").bind(userId, a.key, Date.now())));
  return alerts.filter((_, i) => done[i]!.results.length);
}

// A day's notice, or an hour's when it was only added within the last day.
const NOTIFY_AT = "due_at - CASE WHEN due_at - created_at > 86400000 THEN 86400000 ELSE 3600000 END";
const DEADLINES = `SELECT 'task' AS kind, id, title, due_at AS due, ${NOTIFY_AT} AS at FROM tasks WHERE user_id = ?1 AND status <> 'done' AND due_at > ?2
  UNION ALL SELECT 'project', id, name, due_at, ${NOTIFY_AT} FROM projects WHERE user_id = ?1 AND status = 'active' AND due_at > ?2`;
const UNSAID = `SELECT * FROM (${DEADLINES}) d WHERE NOT EXISTS (SELECT 1 FROM alerts_sent s WHERE s.user_id = ?1 AND s.key = d.kind || ':' || d.id || ':' || d.due)`;
interface Deadline { kind: "task" | "project"; id: string; title: string; due: number; at: number }

export async function nextDeadline(env: Env, user: User): Promise<number | null> {
  if (!user.settings.proactive.deadlines) return null;
  return env.DB.prepare(`SELECT MIN(at) AS at FROM (${UNSAID})`).bind(user.id, Date.now()).first<number | null>("at");
}
export async function deadlines(env: Env, user: User): Promise<Alert[]> {
  if (!user.settings.proactive.deadlines) return [];
  const now = Date.now(), timeZone = user.settings.timezone;
  const { results } = await env.DB.prepare(`SELECT * FROM (${UNSAID}) WHERE at <= ?2`).bind(user.id, now).all<Deadline>();
  return results.map((d) => ({
    key: `${d.kind}:${d.id}:${d.due}`, title: d.kind === "task" ? "Task due soon" : "Project deadline", path: `/${d.kind}s`,
    body: `${d.title}, due ${new Intl.DateTimeFormat("en-GB", { weekday: "long", hour: "2-digit", minute: "2-digit", timeZone }).format(d.due)}`,
  }));
}

/** What to look out for in Google, given what is connected, permitted and switched on. */
export function watching({ settings: { permissions, proactive } }: User, services: Status["google"]["services"]) {
  return { mail: proactive.email && permissions.gmail > 0 && services.includes("gmail"), calendar: proactive.events && permissions.calendar > 0 && services.includes("calendar") };
}

/** Checks Google. Returns what is new and when to look again, or null when there is nothing to watch. */
export async function checkGoogle(env: Env, user: User, firstMailCheck: boolean): Promise<{ alerts: Alert[]; next: number | null; mailChecked: boolean }> {
  const { mail, calendar } = watching(user, (await googleStatus(env, user.id)).services), { eventLead } = user.settings.proactive;
  if (!mail && !calendar) return { alerts: [], next: null, mailChecked: false };
  const now = Date.now(), alerts: Alert[] = [];
  let next = now + POLL_MS, mailChecked = false;
  try {
    if (calendar) for (const e of await listEvents(env, user.id, now, now + eventLead * 60_000 + POLL_MS)) {
      const start = Date.parse(e.start), at = start - eventLead * 60_000;
      if (e.allDay || start <= now) continue;
      if (at > now) next = Math.min(next, at); // look again at exactly the right moment, in case it moves
      else alerts.push({ key: `event:${e.id}:${start}`, title: e.title, body: `Starts at ${utcToLocal(start, user.settings.timezone).slice(11)}${e.location ? `, ${e.location}` : ""}`, path: "/calendar" });
    }
    if (mail) {
      const seen = (ids: string[]) => env.DB.prepare(`SELECT key FROM alerts_sent WHERE user_id = ? AND key IN (${ids.map(() => "?").join(",")})`).bind(user.id, ...ids.map((id) => `mail:${id}`)).all<{ key: string }>().then((r) => new Set(r.results.map((x) => x.key.slice(5))));
      const fresh = await importantUnread(env, user.id, seen);
      // What was already waiting when alerts were switched on is not news.
      if (firstMailCheck) await unsaid(env, user.id, fresh.map((m) => ({ key: `mail:${m.id}` })));
      else alerts.push(...fresh.map((m) => ({ key: `mail:${m.id}`, title: `Email from ${m.from}`, body: m.subject, path: "/emails" })));
      mailChecked = true;
    }
  } catch (error) {
    console.warn(JSON.stringify({ event: "google.check_failed", error: String(error) }));
    if ((await googleStatus(env, user.id)).expired) alerts.push({ key: `google-expired:${new Date().toISOString().slice(0, 10)}`, title: "Google needs reconnecting", body: "Until then I can't see your email or calendar. Reconnect it in Settings.", path: "/settings" });
    next = now + 3 * POLL_MS;
  }
  return { alerts, next, mailChecked };
}

/** Turns a burst of emails into one notification. */
export function gather(alerts: Alert[]): Alert[] {
  const mail = alerts.filter((a) => a.key.startsWith("mail:"));
  if (mail.length < 4) return alerts;
  return [...alerts.filter((a) => !mail.includes(a)), { key: "", title: `${mail.length} important emails`, body: mail.map((m) => m.body).join("; "), path: "/emails" }];
}
