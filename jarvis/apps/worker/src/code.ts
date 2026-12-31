import { Hono } from "hono";
import { z } from "zod";
import { ToolError } from "./agent/tool";
import { command, listComputers } from "./computers";
import { allow, audit } from "./lib/db";
import { body, requireUser, type App } from "./session";
import type { CodeChanges, CodeEvent, CodeJob, CodeJobDetail, User } from "./shared";

const COLUMNS = "j.id, j.kind, j.project, j.title, j.status, j.cost, j.conversation_id AS conversationId, j.created_at AS createdAt, j.updated_at AS updatedAt, c.name AS computer";
export const CODE_APPROVAL = "code_permission";
/** The computer gives up on an answer after half an hour. */
export const CODE_APPROVAL_MS = 29 * 60_000;
export const cloudLink = z.string().trim().regex(/^(https:\/\/claude\.ai\/code\/)?(session|cse)_[A-Za-z0-9]{8,64}$/, "Use the link of a Claude Code session, like https://claude.ai/code/session_…");
const task = z.string().trim().min(1).max(20_000);

/** What a computer may say about a job. */
export const codeMessage = z.object({
  type: z.literal("code"), job: z.uuid(), n: z.int().positive(),
  kind: z.enum(["text", "tool", "problem", "ask", "answered", "done", "failed", "stopped"]),
  text: z.string().max(20_000), ask: z.string().max(60).optional(), title: z.string().max(120).optional(),
  session: z.string().max(60).optional(), cost: z.number().min(0).max(100_000).optional(),
});
export type CodeMessage = z.infer<typeof codeMessage>;

const changed = (env: Env, userId: string) => env.HUB.getByName(userId).broadcast({ type: "changed", what: "code" });

export const listJobs = async (env: Env, userId: string) =>
  (await env.DB.prepare(`SELECT ${COLUMNS} FROM code_jobs j JOIN computers c ON c.id = j.computer_id WHERE j.user_id = ? ORDER BY j.updated_at DESC LIMIT 60`).bind(userId).all<CodeJob>()).results;

interface Row extends CodeJob { session: string | null }
async function find(env: Env, userId: string, id: string): Promise<Row> {
  const row = await env.DB.prepare(`SELECT ${COLUMNS}, j.session FROM code_jobs j JOIN computers c ON c.id = j.computer_id WHERE j.id = ? AND j.user_id = ?`).bind(id, userId).first<Row>();
  if (!row) throw new ToolError("There is no such coding job");
  return row;
}

export async function getJob(env: Env, userId: string, id: string): Promise<CodeJobDetail> {
  const { session: _, ...job } = await find(env, userId, id);
  const { results } = await env.DB.prepare("SELECT * FROM (SELECT n, kind, text, approval_id AS approvalId, created_at AS createdAt FROM code_events WHERE job_id = ? ORDER BY n DESC LIMIT 400) ORDER BY n").bind(id).all<CodeEvent>();
  return { ...job, events: results };
}

/** Events the server adds take the time in microseconds, as the computer's do. */
const addEvent = (env: Env, job: string, kind: CodeEvent["kind"], text: string) =>
  env.DB.prepare("INSERT INTO code_events (job_id, n, kind, text, created_at) SELECT ?1, MAX(?2, COALESCE((SELECT MAX(n) FROM code_events WHERE job_id = ?1), 0) + 1), ?3, ?4, ?5").bind(job, Date.now() * 1000, kind, text, Date.now());

async function conversationFor(env: Env, userId: string, title: string) {
  const id = crypto.randomUUID(), now = Date.now();
  await env.DB.prepare("INSERT INTO conversations (id, user_id, title, created_at, updated_at) VALUES (?,?,?,?,?)").bind(id, userId, title.slice(0, 70), now, now).run();
  await env.HUB.getByName(userId).broadcast({ type: "changed", what: "conversations" });
  return id;
}

async function coder(env: Env, userId: string, name?: string) {
  const all = await listComputers(env, userId), fits = all.filter((c) => (name ? c.name.toLowerCase() === name.toLowerCase() : c.online && c.abilities.code && !c.abilities.code.problem));
  if (fits.length === 1 && fits[0]!.online) {
    const { code } = fits[0]!.abilities;
    if (!code) throw new ToolError(`${fits[0]!.name} has an older JARVIS agent. Download the newest one from the Devices page.`);
    if (code.problem) throw new ToolError(code.problem);
    return { ...fits[0]!, code };
  }
  if (fits.length > 1) throw new ToolError(`More than one computer can do that. Say which: ${fits.map((c) => c.name).join(", ")}`);
  throw new ToolError(all.length ? "No computer that is set up for coding is connected. It must be switched on, and Coding chosen in the JARVIS agent there." : "No computer is paired. The user can pair one on the Devices page.");
}

const base = (path: string) => path.split(/[\\/]/).at(-1)!;
/** Finds a project by its path or its folder's name. */
function match(projects: string[], wanted: string): string | undefined {
  const w = wanted.trim().toLowerCase(), fits = projects.filter((p) => p.toLowerCase() === w || base(p).toLowerCase() === w);
  if (fits.length > 1) throw new ToolError(`Two projects have that name. Give the whole path: ${fits.join(", ")}`);
  return fits[0];
}

export interface NewJob { computer?: string; project: string; fresh: boolean; task: string; conversationId?: string }
export async function startJob(env: Env, user: User, a: NewJob): Promise<CodeJob> {
  if (!(await allow(env, `code:${user.id}`, 40, 3600_000))) throw new ToolError("The limit for coding jobs this hour is reached");
  const computer = await coder(env, user.id, a.computer), known = a.fresh ? undefined : match(computer.code.projects, a.project);
  if (!a.fresh && !known) throw new ToolError(`${computer.name} has no project called ${a.project}. Projects there: ${computer.code.projects.map(base).join(", ") || "none yet"}. A new one can be made.`);
  const id = crypto.randomUUID(), now = Date.now();
  const conversationId = a.conversationId ?? await conversationFor(env, user.id, `Code: ${base(a.project)}`);
  // Written down before the computer starts, so that its first event finds the job.
  await env.DB.batch([
    env.DB.prepare("INSERT INTO code_jobs (id, user_id, computer_id, conversation_id, kind, project, title, status, created_at, updated_at) VALUES (?,?,?,?,'local',?,?,'running',?,?)").bind(id, user.id, computer.id, conversationId, known ?? a.project, a.task.replace(/\s+/g, " ").slice(0, 120), now, now),
    addEvent(env, id, "user", a.task),
  ]);
  try {
    const { project } = await command<{ project: string }>(env, user.id, computer.name, "code.start", { job: id, task: a.task, budget: user.settings.codeBudget, ...(known ? { project: known } : { name: a.project }) });
    await env.DB.prepare("UPDATE code_jobs SET project = ? WHERE id = ?").bind(project, id).run();
  } catch (error) {
    await env.DB.prepare("DELETE FROM code_jobs WHERE id = ?").bind(id).run();
    throw error;
  }
  await audit(env, user.id, "code.started", "ok", base(known ?? a.project));
  await changed(env, user.id);
  return find(env, user.id, id);
}

/** Says something more in a job that has finished, or in a cloud session. */
export async function continueJob(env: Env, user: User, id: string, text: string): Promise<CodeJob> {
  const job = await find(env, user.id, id);
  if (job.kind === "cloud") return messageCloud(env, user, job.session!, text);
  if (!(await allow(env, `code:${user.id}`, 40, 3600_000))) throw new ToolError("The limit for coding jobs this hour is reached");
  const now = Date.now();
  // The condition is the lock: two devices can't both set it going.
  const taken = await env.DB.prepare("UPDATE code_jobs SET status = 'running', updated_at = ? WHERE id = ? AND status NOT IN ('running','waiting') RETURNING id").bind(now, id).first();
  if (!taken) throw new ToolError("Claude is still working on that. Wait for it, or stop it first.");
  try {
    await addEvent(env, id, "user", text).run();
    await command(env, user.id, job.computer, "code.start", { job: id, task: text, project: job.project, budget: user.settings.codeBudget, ...(job.session && { session: job.session }) });
  } catch (error) {
    await env.DB.batch([env.DB.prepare("UPDATE code_jobs SET status = ? WHERE id = ?").bind(job.status, id), addEvent(env, id, "problem", error instanceof Error ? error.message : "That did not start")]);
    await changed(env, user.id);
    throw error;
  }
  await changed(env, user.id);
  return find(env, user.id, id);
}

export async function stopJob(env: Env, userId: string, id: string) {
  const job = await find(env, userId, id);
  await command(env, userId, job.computer, "code.stop", { job: id });
  return { stopping: true };
}
export async function undoJob(env: Env, userId: string, id: string) {
  const job = await find(env, userId, id);
  await command(env, userId, job.computer, "code.undo", { job: id }, 200_000);
  await addEvent(env, id, "answered", "The last changes were undone.").run();
  await audit(env, userId, "code.undone", "ok", base(job.project));
  await changed(env, userId);
  return { undone: true };
}
export async function jobChanges(env: Env, userId: string, id: string) {
  const job = await find(env, userId, id);
  return command<CodeChanges>(env, userId, job.computer, "code.changes", { job: id }, 120_000);
}

/** Leaves a message in one of the user's own Claude Code sessions on claude.ai, through Claude Code on their computer. */
export async function messageCloud(env: Env, user: User, link: string, text: string): Promise<CodeJob> {
  const session = link.split("/").at(-1)!, computer = await coder(env, user.id);
  if (!(await allow(env, `code:${user.id}`, 40, 3600_000))) throw new ToolError("The limit for coding jobs this hour is reached");
  const { said } = await command<{ said: string }>(env, user.id, computer.name, "code.message", { session, text }, 100_000);
  const known = await env.DB.prepare("SELECT id FROM code_jobs WHERE user_id = ? AND kind = 'cloud' AND session = ?").bind(user.id, session).first<{ id: string }>();
  const id = known?.id ?? crypto.randomUUID(), now = Date.now();
  await env.DB.batch([
    known ? env.DB.prepare("UPDATE code_jobs SET updated_at = ?, computer_id = ? WHERE id = ?").bind(now, computer.id, id)
      : env.DB.prepare("INSERT INTO code_jobs (id, user_id, computer_id, kind, project, title, status, session, created_at, updated_at) VALUES (?,?,?,'cloud',?,?,'done',?,?,?)").bind(id, user.id, computer.id, `https://claude.ai/code/${session}`, "Claude in the cloud", session, now, now),
    addEvent(env, id, "user", text),
  ]);
  if (said) await addEvent(env, id, "text", said).run();
  await audit(env, user.id, "code.cloud_message", "ok", session);
  await changed(env, user.id);
  return find(env, user.id, id);
}
/** Stores one event. Null when the computer has no such job, or has told this before. */
export async function record(env: Env, computer: string, m: CodeMessage, approvalId: string | null) {
  const job = await env.DB.prepare("SELECT id, user_id AS userId, conversation_id AS conversationId, project, title, status FROM code_jobs WHERE id = ? AND computer_id = ?").bind(m.job, computer)
    .first<{ id: string; userId: string; conversationId: string | null; project: string; title: string; status: CodeJob["status"] }>();
  if (!job) return null;
  const ends = m.kind === "done" || m.kind === "failed" || m.kind === "stopped";
  const status = ends ? m.kind : m.kind === "ask" ? "waiting" : m.kind === "answered" ? "running" : null;
  // `changes()` keeps a repeated event from touching the job again.
  const [stored] = await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO code_events (job_id, n, kind, text, approval_id, created_at) VALUES (?,?,?,?,?,?)").bind(m.job, m.n, m.kind, m.text, approvalId, Date.now()),
    env.DB.prepare("UPDATE code_jobs SET status = COALESCE(?1, status), session = COALESCE(?2, session), cost = MAX(cost, ?3), updated_at = ?4 WHERE id = ?5 AND changes() > 0").bind(status, m.session || null, m.cost ?? 0, Date.now(), m.job),
  ]);
  return stored!.meta.changes ? { ...job, ends, name: base(job.project) } : null;
}
/** Where approvals and news about a job go, if the conversation it began in is gone. */
export async function homeFor(env: Env, job: { id: string; userId: string; conversationId: string | null; name: string }) {
  if (job.conversationId) return job.conversationId;
  const id = await conversationFor(env, job.userId, `Code: ${job.name}`);
  await env.DB.prepare("UPDATE code_jobs SET conversation_id = ? WHERE id = ?").bind(id, job.id).run();
  return id;
}

/** A computer that has just connected names the jobs it still has. Any other was lost, for example when it was switched off. */
export async function settle(env: Env, computer: string, alive: string[]): Promise<boolean> {
  const { results } = await env.DB.prepare("SELECT id FROM code_jobs WHERE computer_id = ? AND status IN ('running','waiting') AND updated_at < ?").bind(computer, Date.now() - 15_000).all<{ id: string }>();
  const lost = results.filter((r) => !alive.includes(r.id));
  for (const { id } of lost) await env.DB.batch([env.DB.prepare("UPDATE code_jobs SET status = 'failed' WHERE id = ?").bind(id), addEvent(env, id, "failed", "The JARVIS agent or the computer was restarted, so this stopped part way. Send a message to carry on.")]);
  return lost.length > 0;
}

export const codeRoutes = new Hono<App>()
  .use("/*", requireUser)
  .get("/", async (c) => c.json(await listJobs(c.env, c.get("user").id)))
  .post("/", async (c) => c.json(await startJob(c.env, c.get("user"), await body(c, z.object({ computer: z.string().max(60).optional(), project: z.string().trim().min(1).max(1000), fresh: z.boolean(), task }))), 201))
  .post("/cloud", async (c) => { const a = await body(c, z.object({ link: cloudLink, text: task })); return c.json(await messageCloud(c.env, c.get("user"), a.link, a.text), 201); })
  .get("/:id", async (c) => c.json(await getJob(c.env, c.get("user").id, c.req.param("id"))))
  .post("/:id", async (c) => c.json(await continueJob(c.env, c.get("user"), c.req.param("id"), (await body(c, z.object({ text: task }))).text)))
  .post("/:id/stop", async (c) => c.json(await stopJob(c.env, c.get("user").id, c.req.param("id"))))
  .post("/:id/undo", async (c) => c.json(await undoJob(c.env, c.get("user").id, c.req.param("id"))))
  .get("/:id/changes", async (c) => c.json(await jobChanges(c.env, c.get("user").id, c.req.param("id"))))
  .delete("/:id", async (c) => {
    const { id } = c.get("user"), job = await find(c.env, id, c.req.param("id"));
    if (job.status === "running" || job.status === "waiting") throw new ToolError("Stop the job first");
    await c.env.DB.prepare("DELETE FROM code_jobs WHERE id = ? AND user_id = ?").bind(job.id, id).run();
    await changed(c.env, id);
    return c.json({ ok: true });
  });
