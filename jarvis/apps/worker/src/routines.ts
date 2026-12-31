import { ToolError } from "./agent/tool";
import { nextOccurrence } from "./lib/time";
import type { Routine } from "./shared";

export const MAX_ROUTINES = 25;
export const NOTHING_NEW = "NOTHING_NEW";
export interface RoutineInput { name: string; kind: Routine["kind"]; prompt: string; time: string; days: number[] }

/** Every account starts with this one. Kept in step with migration 0002, which gave it to existing accounts. */
export const MORNING_BRIEFING: RoutineInput = {
  name: "Morning briefing", kind: "briefing", time: "07:30", days: [0, 1, 2, 3, 4, 5, 6],
  prompt: "Give me my morning briefing: today's events and any clashes, tasks due today or overdue, and important unread email. Mention what matters most first.",
};

const ROUTINE = "id, name, kind, prompt, time, days, enabled, next_at AS nextAt, last_run_at AS lastRunAt, last_result AS lastResult, conversation_id AS conversationId";
type Row = Omit<Routine, "days" | "enabled"> & { days: string; enabled: number };
const read = (r: Row): Routine => ({ ...r, days: JSON.parse(r.days), enabled: Boolean(r.enabled) });

export const listRoutines = async (env: Env, userId: string) =>
  (await env.DB.prepare(`SELECT ${ROUTINE} FROM routines WHERE user_id = ? ORDER BY time, created_at`).bind(userId).all<Row>()).results.map(read);

export async function getRoutine(env: Env, userId: string, id: string): Promise<Routine> {
  const row = await env.DB.prepare(`SELECT ${ROUTINE} FROM routines WHERE id = ? AND user_id = ?`).bind(id, userId).first<Row>();
  if (!row) throw new ToolError("No routine with that id");
  return read(row);
}

export async function createRoutine(env: Env, userId: string, r: RoutineInput): Promise<Routine> {
  const id = crypto.randomUUID();
  const made = await env.DB.prepare(`INSERT INTO routines (id, user_id, name, kind, prompt, time, days, created_at)
    SELECT ?1,?2,?3,?4,?5,?6,?7,?8 WHERE (SELECT COUNT(*) FROM routines WHERE user_id = ?2) < ${MAX_ROUTINES} RETURNING id`)
    .bind(id, userId, r.name, r.kind, r.prompt, r.time, JSON.stringify(days(r.days)), Date.now()).first();
  if (!made) throw new ToolError(`There can be at most ${MAX_ROUTINES} routines. Delete one first.`);
  await env.HUB.getByName(userId).schedule(userId);
  return getRoutine(env, userId, id);
}

export async function updateRoutine(env: Env, userId: string, id: string, patch: Partial<RoutineInput & { enabled: boolean }>): Promise<Routine> {
  const next = { ...await getRoutine(env, userId, id), ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) };
  await env.DB.prepare("UPDATE routines SET name = ?, prompt = ?, time = ?, days = ?, enabled = ?, next_at = NULL WHERE id = ? AND user_id = ?")
    .bind(next.name, next.prompt, next.time, JSON.stringify(days(next.days)), Number(next.enabled), id, userId).run();
  await env.HUB.getByName(userId).schedule(userId);
  return getRoutine(env, userId, id);
}
const days = (d: number[]) => [...new Set(d)].sort();

/** Gives every enabled routine without a next time one, in the user's own time zone. */
export async function planRoutines(env: Env, userId: string, timeZone: string) {
  const { results } = await env.DB.prepare("SELECT id, time, days FROM routines WHERE user_id = ? AND enabled = 1 AND next_at IS NULL").bind(userId).all<{ id: string; time: string; days: string }>();
  if (results.length) await env.DB.batch(results.map((r) => env.DB.prepare("UPDATE routines SET next_at = ? WHERE id = ?").bind(nextOccurrence(r.time, JSON.parse(r.days), timeZone), r.id)));
}

/** What JARVIS is asked when a routine runs. */
export function routinePrompt(r: Routine): string {
  const watch = `Search the web for this topic. Report only what is new and matters since your earlier reports in this conversation, with sources. If nothing meaningful is new, reply with exactly ${NOTHING_NEW} and nothing else.`;
  return `[Scheduled routine "${r.name}". The user is not present, so don't ask questions.${r.kind === "watch" ? ` ${watch}` : ""}]\n\n${r.prompt}`;
}
