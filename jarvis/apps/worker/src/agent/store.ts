import { ftsQuery } from "../lib/db";
import { looksLikeSecret } from "../lib/secrets";
import { TASK_STATUSES, type Memory, type Project, type Reminder, type Report, type Task, type TaskEvent } from "../shared";
import { ToolError } from "./tool";

/** Data access for JARVIS's own records. Used by both the agent's tools and the HTTP routes. */

const TASK = `SELECT t.id, t.project_id AS projectId, p.name AS projectName, t.title, t.description, t.status, t.priority, t.due_at AS dueAt,
  t.created_at AS createdAt, t.updated_at AS updatedAt FROM tasks t LEFT JOIN projects p ON p.id = t.project_id`;
type Actor = TaskEvent["actor"];
export interface TaskInput { title?: string; description?: string; status?: Task["status"]; priority?: Task["priority"]; dueAt?: number | null; projectId?: string | null }

export const listTasks = async (env: Env, userId: string, status?: Task["status"], projectId?: string) =>
  (await env.DB.prepare(`${TASK} WHERE t.user_id = ?1 AND (?2 IS NULL OR t.status = ?2) AND (?3 IS NULL OR t.project_id = ?3)
    ORDER BY t.status = 'done', t.due_at IS NULL, t.due_at, t.created_at DESC LIMIT 300`).bind(userId, status ?? null, projectId ?? null).all<Task>()).results;

export async function getTask(env: Env, userId: string, id: string): Promise<Task> {
  const task = await env.DB.prepare(`${TASK} WHERE t.id = ? AND t.user_id = ?`).bind(id, userId).first<Task>();
  if (!task) throw new ToolError("No task with that id");
  return task;
}

export const taskHistory = async (env: Env, taskId: string) =>
  (await env.DB.prepare("SELECT actor, note, created_at AS createdAt FROM task_events WHERE task_id = ? ORDER BY id").bind(taskId).all<TaskEvent>()).results;

async function ownProject(env: Env, userId: string, projectId: string | null | undefined) {
  if (projectId && !(await env.DB.prepare("SELECT 1 FROM projects WHERE id = ? AND user_id = ?").bind(projectId, userId).first())) throw new ToolError("No project with that id");
}
const taskEvent = (env: Env, taskId: string, actor: Actor, note: string) =>
  env.DB.prepare("INSERT INTO task_events (task_id, actor, note, created_at) VALUES (?,?,?,?)").bind(taskId, actor, note, Date.now());

export async function createTask(env: Env, userId: string, input: TaskInput & { title: string }, actor: Actor): Promise<Task> {
  await ownProject(env, userId, input.projectId);
  const id = crypto.randomUUID(), now = Date.now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO tasks (id, user_id, project_id, title, description, status, priority, due_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .bind(id, userId, input.projectId ?? null, input.title, input.description ?? "", input.status ?? "todo", input.priority ?? "normal", input.dueAt ?? null, now, now),
    taskEvent(env, id, actor, "Created"),
  ]);
  if (input.dueAt) await env.HUB.getByName(userId).schedule(userId); // the deadline alert
  return getTask(env, userId, id);
}

export async function updateTask(env: Env, userId: string, id: string, input: TaskInput, actor: Actor, note?: string): Promise<Task> {
  const before = await getTask(env, userId, id);
  await ownProject(env, userId, input.projectId);
  const next = { ...before, ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) } as Task;
  const changes = (["title", "description", "status", "priority", "dueAt", "projectId"] as const).filter((k) => next[k] !== before[k]);
  const describe = { title: "Renamed", description: "Description edited", status: `Status: ${next.status.replace("_", " ")}`, priority: `Priority: ${next.priority}`, dueAt: next.dueAt ? `Due ${new Date(next.dueAt).toISOString()}` : "Due date removed", projectId: "Moved project" };
  const events = [...changes.map((k) => describe[k]), ...(note ? [note] : [])];
  if (!events.length) return before;
  await env.DB.batch([
    env.DB.prepare("UPDATE tasks SET title=?, description=?, status=?, priority=?, due_at=?, project_id=?, updated_at=? WHERE id=? AND user_id=?")
      .bind(next.title, next.description, next.status, next.priority, next.dueAt, next.projectId, Date.now(), id, userId),
    ...events.map((e) => taskEvent(env, id, actor, e)),
  ]);
  if (changes.includes("dueAt")) await env.HUB.getByName(userId).schedule(userId);
  return getTask(env, userId, id);
}

export async function remove(env: Env, userId: string, table: "tasks" | "projects" | "memories" | "reports" | "conversations" | "routines", id: string) {
  const gone = await env.DB.prepare(`DELETE FROM ${table} WHERE id = ? AND user_id = ? RETURNING id`).bind(id, userId).first();
  if (!gone) throw new ToolError("Nothing with that id");
}

export const listProjects = async (env: Env, userId: string) =>
  (await env.DB.prepare(`SELECT p.id, p.name, p.description, p.status, p.due_at AS dueAt, p.created_at AS createdAt,
    (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status <> 'done') AS openTasks
    FROM projects p WHERE p.user_id = ? ORDER BY p.status = 'done', p.created_at DESC`).bind(userId).all<Project>()).results;

export async function createProject(env: Env, userId: string, name: string, description: string, dueAt: number | null = null) {
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO projects (id, user_id, name, description, due_at, created_at) VALUES (?,?,?,?,?,?)").bind(id, userId, name, description, dueAt, Date.now()).run();
  if (dueAt) await env.HUB.getByName(userId).schedule(userId);
  return { id, name, description };
}
export async function updateProject(env: Env, userId: string, id: string, input: { name?: string; description?: string; status?: Project["status"]; dueAt?: number | null }) {
  const row = await env.DB.prepare("UPDATE projects SET name = COALESCE(?, name), description = COALESCE(?, description), status = COALESCE(?, status), due_at = CASE WHEN ? THEN ? ELSE due_at END WHERE id = ? AND user_id = ? RETURNING id")
    .bind(input.name ?? null, input.description ?? null, input.status ?? null, Number(input.dueAt !== undefined), input.dueAt ?? null, id, userId).first();
  if (!row) throw new ToolError("No project with that id");
  if (input.dueAt) await env.HUB.getByName(userId).schedule(userId);
}

const MEMORY = "id, category, content, source, created_at AS createdAt, updated_at AS updatedAt";
export const listMemories = async (env: Env, userId: string) =>
  (await env.DB.prepare(`SELECT ${MEMORY} FROM memories WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1000`).bind(userId).all<Memory>()).results;

function refuseSecrets(content: string) {
  if (looksLikeSecret(content)) throw new ToolError("That looks like a password, key or card number. JARVIS does not store credentials in memory.");
}

export async function saveMemory(env: Env, userId: string, category: Memory["category"], content: string, source: Memory["source"]) {
  refuseSecrets(content);
  const same = await env.DB.prepare(`SELECT ${MEMORY} FROM memories WHERE user_id = ? AND lower(content) = lower(?)`).bind(userId, content).first<Memory>();
  if (same) return same;
  const now = Date.now();
  return (await env.DB.prepare(`INSERT INTO memories (id, user_id, category, content, source, created_at, updated_at) VALUES (?,?,?,?,?,?,?) RETURNING ${MEMORY}`)
    .bind(crypto.randomUUID(), userId, category, content, source, now, now).first<Memory>())!;
}

export async function updateMemory(env: Env, userId: string, id: string, content: string, category?: Memory["category"]) {
  refuseSecrets(content);
  const row = await env.DB.prepare(`UPDATE memories SET content = ?, category = COALESCE(?, category), updated_at = ? WHERE id = ? AND user_id = ? RETURNING ${MEMORY}`)
    .bind(content, category ?? null, Date.now(), id, userId).first<Memory>();
  if (!row) throw new ToolError("No memory with that id");
  return row;
}

export async function searchMemories(env: Env, userId: string, text: string, limit = 10): Promise<Memory[]> {
  const q = ftsQuery(text);
  if (!q) return [];
  return (await env.DB.prepare(`SELECT ${MEMORY.replace("id,", "m.id,").replace("content,", "m.content,")} FROM memories_fts f JOIN memories m ON m.id = f.id
    WHERE memories_fts MATCH ? AND f.user_id = ? ORDER BY bm25(memories_fts) LIMIT ?`).bind(q, userId, limit).all<Memory>()).results;
}

/** Standing preferences always apply; everything else is recalled only when relevant to the message. */
export async function recall(env: Env, userId: string, text: string): Promise<Memory[]> {
  // In live conversation this is fetched before the user has finished speaking, so the newest are taken instead.
  if (!text) return (await env.DB.prepare(`SELECT ${MEMORY} FROM memories WHERE user_id = ? ORDER BY category IN ('preference','system') DESC, updated_at DESC LIMIT 80`).bind(userId).all<Memory>()).results;
  const [standing, relevant] = await Promise.all([
    env.DB.prepare(`SELECT ${MEMORY} FROM memories WHERE user_id = ? AND category IN ('preference','system') ORDER BY updated_at DESC LIMIT 40`).bind(userId).all<Memory>(),
    searchMemories(env, userId, text),
  ]);
  return [...new Map([...standing.results, ...relevant].map((m) => [m.id, m])).values()];
}

export async function searchConversations(env: Env, userId: string, text: string) {
  const q = ftsQuery(text);
  if (!q) return [];
  return (await env.DB.prepare(`SELECT c.title AS conversation, m.role, substr(m.content, 1, 700) AS content, m.created_at AS createdAt
    FROM messages_fts f JOIN messages m ON m.id = f.id JOIN conversations c ON c.id = m.conversation_id
    WHERE messages_fts MATCH ? AND f.user_id = ? ORDER BY bm25(messages_fts) LIMIT 12`).bind(q, userId).all<{ conversation: string; role: string; content: string; createdAt: number }>()).results;
}

export const listReminders = async (env: Env, userId: string) =>
  (await env.DB.prepare("SELECT id, text, due_at AS dueAt, status FROM reminders WHERE user_id = ? AND (status = 'pending' OR due_at > ?) ORDER BY due_at LIMIT 200")
    .bind(userId, Date.now() - 7 * 86400_000).all<Reminder>()).results;

export async function createReminder(env: Env, userId: string, text: string, dueAt: number): Promise<Reminder> {
  if (dueAt <= Date.now()) throw new ToolError("That time has already passed");
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO reminders (id, user_id, text, due_at, created_at) VALUES (?,?,?,?,?)").bind(id, userId, text, dueAt, Date.now()).run();
  await env.HUB.getByName(userId).schedule(userId);
  return { id, text, dueAt, status: "pending" };
}
export async function cancelReminder(env: Env, userId: string, id: string) {
  const row = await env.DB.prepare("UPDATE reminders SET status = 'cancelled' WHERE id = ? AND user_id = ? AND status = 'pending' RETURNING id").bind(id, userId).first();
  if (!row) throw new ToolError("No pending reminder with that id");
}

export const listReports = async (env: Env, userId: string) =>
  (await env.DB.prepare("SELECT id, title, content, sources, created_at AS createdAt FROM reports WHERE user_id = ? ORDER BY created_at DESC LIMIT 100").bind(userId).all<Omit<Report, "sources"> & { sources: string }>())
    .results.map((r): Report => ({ ...r, sources: JSON.parse(r.sources) }));

export const isTaskStatus = (v: string | undefined): v is Task["status"] => TASK_STATUSES.includes(v as Task["status"]);
