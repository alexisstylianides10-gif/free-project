import { z } from "zod";
import { AREAS, VOICES, type Approval, type Message, type Settings } from "../shared";
import { isTimeZone } from "./time";

const level = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);
export const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 07:30");
export const settingsPatch = z.object({
  model: z.string().min(1).max(80).regex(/^claude-[\w.-]+$/),
  voiceModel: z.string().min(1).max(80).regex(/^claude-[\w.-]+$/),
  voice: z.enum(VOICES),
  speed: z.number().min(0.5).max(1.5),
  speakReplies: z.boolean(),
  codeBudget: z.number().min(0.5).max(50),
  addressAs: z.string().trim().max(40),
  timezone: z.string().refine(isTimeZone, "Unknown time zone"),
  permissions: z.partialRecord(z.enum(AREAS), level),
  proactive: z.object({ email: z.boolean(), events: z.boolean(), deadlines: z.boolean(), eventLead: z.int().min(5).max(120), quiet: z.boolean(), quietFrom: clock, quietTo: clock }).partial().strict(),
}).partial().strict();

export function readSettings(json: string, env: Env): Settings {
  const raw = JSON.parse(json);
  // Retired choices fall back alone. Failing the whole parse would also discard the user's permission limits.
  for (const key of ["model", "voiceModel", "voice"] as const) if (!settingsPatch.shape[key].safeParse(raw[key]).success) delete raw[key];
  const saved = settingsPatch.safeParse(raw);
  const s = saved.success ? saved.data : {};
  return {
    model: env.DEFAULT_MODEL, voiceModel: env.VOICE_MODEL, voice: "draco", speed: 1.15, speakReplies: true, codeBudget: 5, addressAs: "", timezone: "UTC",
    ...s,
    permissions: { gmail: 3, calendar: 3, contacts: 3, tasks: 3, memory: 3, research: 3, automation: 3, computer: 3, ...s.permissions },
    proactive: { email: true, events: true, deadlines: true, eventLead: 15, quiet: true, quietFrom: "22:30", quietTo: "07:00", ...s.proactive },
  };
}

export async function audit(env: Env, userId: string, action: string, outcome: "ok" | "denied" | "failed" | "pending", detail = "") {
  await env.DB.prepare("INSERT INTO audit_log (user_id, action, outcome, detail, created_at) VALUES (?,?,?,?,?)")
    .bind(userId, action, outcome, detail.slice(0, 500), Date.now()).run();
}

/** Fixed-window limiter. Returns false once `limit` is exceeded inside the window. */
export async function allow(env: Env, key: string, limit: number, windowMs: number): Promise<boolean> {
  const now = Date.now();
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (key, count, resets_at) VALUES (?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN resets_at <= ?3 THEN 1 ELSE count + 1 END,
       resets_at = CASE WHEN resets_at <= ?3 THEN ?2 ELSE resets_at END
     RETURNING count`,
  ).bind(key, now + windowMs, now).first<{ count: number }>();
  return (row?.count ?? 1) <= limit;
}

/** Turns free text into a safe FTS5 query: quoted terms joined by OR. */
export function ftsQuery(text: string): string | null {
  const words = [...new Set(text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])].filter((w) => !STOP.has(w)).slice(0, 24);
  return words.length ? words.map((w) => `"${w}"`).join(" OR ") : null;
}
const STOP = new Set("the and for you your are was were with that this what when where who how can could would should please jarvis have has had about from into not but any all out get got let just".split(" "));

interface MessageRow { id: string; conversation_id: string; role: Message["role"]; kind: Message["kind"]; content: string; meta: string; created_at: number }
export const toMessage = (r: MessageRow): Message => ({
  id: r.id, conversationId: r.conversation_id, role: r.role, kind: r.kind, content: r.content, meta: JSON.parse(r.meta), createdAt: r.created_at,
});

export interface ApprovalRow {
  id: string; user_id: string; conversation_id: string; run_id: string; tool: string; args: string; title: string; details: string;
  status: Exclude<Approval["status"], "expired">; result: string | null; created_at: number; expires_at: number;
}
export const toApproval = (r: ApprovalRow): Approval => ({
  id: r.id, conversationId: r.conversation_id, tool: r.tool, title: r.title, details: JSON.parse(r.details),
  status: r.status === "pending" && r.expires_at < Date.now() ? "expired" : r.status,
  result: r.result, createdAt: r.created_at, expiresAt: r.expires_at,
});
