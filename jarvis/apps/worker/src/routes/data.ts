import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import Anthropic from "@anthropic-ai/sdk";
import { claudeKey, forgetClaudeKey, saveClaudeKey } from "../agent/key";
import { claude, publicMessage } from "../agent/run";
import * as store from "../agent/store";
import { listComputers } from "../computers";
import { isPushEndpoint, push, pushPublicKey } from "../lib/push";
import { createRoutine, getRoutine, listRoutines, updateRoutine } from "../routines";
import { body, requireUser, type App } from "../session";
import { listEvents, searchContacts } from "../google/calendar";
import { readThread, searchEmails } from "../google/gmail";
import { googleStatus } from "../google/oauth";
import { allow, audit, clock, settingsPatch, toApproval, toMessage, type ApprovalRow } from "../lib/db";
import { MEMORY_CATEGORIES, PRIORITIES, TASK_STATUSES, type Conversation, type HubEvent, type Notification, type Status } from "../shared";

const HOUR = 3600_000;
const due = z.int().positive().nullable();
const taskFields = z.object({ title: z.string().trim().min(1).max(300), description: z.string().max(4000).optional(), status: z.enum(TASK_STATUSES).optional(), priority: z.enum(PRIORITIES).optional(), dueAt: due.optional(), projectId: z.string().nullable().optional() });
const routineFields = z.object({ name: z.string().trim().min(1).max(80), kind: z.enum(["briefing", "watch", "custom"]), prompt: z.string().trim().min(3).max(2000), time: clock, days: z.array(z.int().min(0).max(6)).min(1).max(7) });
const memoryFields = z.object({ content: z.string().trim().min(3).max(1000), category: z.enum(MEMORY_CATEGORIES) });

export const dataRoutes = new Hono<App>().use("/*", requireUser);
const hub = (env: Env, userId: string) => env.HUB.getByName(userId);
const tell = (c: { env: Env; get(k: "user"): { id: string } }, what: Extract<HubEvent, { type: "changed" }>["what"]) => hub(c.env, c.get("user").id).broadcast({ type: "changed", what });

dataRoutes
  .get("/ws", (c) => {
    if (c.req.header("Upgrade") !== "websocket") throw new HTTPException(426, { message: "Expected a WebSocket" });
    const request = new Request(c.req.raw);
    request.headers.delete("X-Computer-Id"); // only computers.ts may vouch for a computer
    request.headers.set("X-Session-Id", c.get("sessionId"));
    request.headers.set("X-User-Id", c.get("user").id);
    return hub(c.env, c.get("user").id).fetch(request);
  })
  .get("/status", async (c) => {
    const { id, settings } = c.get("user");
    const [key, google, computers, pushDevices] = await Promise.all([claudeKey(c.env), googleStatus(c.env, id), listComputers(c.env, id), c.env.DB.prepare("SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id = ?").bind(id).first<number>("n")]);
    return c.json<Status>({ ai: { configured: Boolean(key), model: settings.model }, google, computers: computers.map(({ name, online }) => ({ name, online })), pushDevices: pushDevices ?? 0, database: "ok" });
  })

  // Conversations
  .get("/conversations", async (c) => c.json((await c.env.DB.prepare("SELECT id, title, created_at AS createdAt, updated_at AS updatedAt FROM conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 200").bind(c.get("user").id).all<Conversation>()).results))
  .get("/conversations/:id", async (c) => {
    const args = [c.req.param("id"), c.get("user").id] as const;
    const [messages, approvals] = await c.env.DB.batch([
      c.env.DB.prepare("SELECT * FROM (SELECT *, rowid AS r FROM messages WHERE conversation_id = ? AND user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 300) ORDER BY created_at, r").bind(...args),
      c.env.DB.prepare("SELECT * FROM approvals WHERE conversation_id = ? AND user_id = ?").bind(...args),
    ]);
    return c.json({ messages: (messages!.results as Parameters<typeof toMessage>[0][]).map(toMessage), approvals: (approvals!.results as ApprovalRow[]).map(toApproval) });
  })
  .delete("/conversations/:id", async (c) => {
    await hub(c.env, c.get("user").id).stop(c.req.param("id"));
    await store.remove(c.env, c.get("user").id, "conversations", c.req.param("id"));
    await tell(c, "conversations");
    return c.json({ ok: true });
  })
  .post("/chat", async (c) => {
    const { id } = c.get("user");
    const input = await body(c, z.object({ conversationId: z.uuid().optional(), text: z.string().trim().min(1).max(16_000), wait: z.boolean().default(false) }));
    if (!(await allow(c.env, `chat:${id}`, 200, HOUR))) throw new HTTPException(429, { message: "Message limit reached for this hour" });
    let { conversationId } = input;
    if (conversationId) {
      if (!(await c.env.DB.prepare("SELECT 1 FROM conversations WHERE id = ? AND user_id = ?").bind(conversationId, id).first())) throw new HTTPException(404, { message: "That conversation no longer exists" });
    } else {
      conversationId = crypto.randomUUID();
      const title = input.text.replace(/\s+/g, " ").slice(0, 70);
      await c.env.DB.prepare("INSERT INTO conversations (id, user_id, title, created_at, updated_at) VALUES (?,?,?,?,?)").bind(conversationId, id, title, Date.now(), Date.now()).run();
    }
    const { runId, reply } = await hub(c.env, id).chat(id, conversationId, input.text, input.wait);
    return c.json({ conversationId, runId, ...(input.wait ? { reply } : {}) });
  })
  .post("/conversations/:id/stop", async (c) => { await hub(c.env, c.get("user").id).stop(c.req.param("id")); return c.json({ ok: true }); })

  // Approvals
  .get("/approvals", async (c) => c.json((await c.env.DB.prepare("SELECT * FROM approvals WHERE user_id = ? AND status = 'pending' AND expires_at > ? ORDER BY created_at DESC").bind(c.get("user").id, Date.now()).all<ApprovalRow>()).results.map(toApproval)))
  .post("/approvals/:id", async (c) => {
    const { approve } = await body(c, z.object({ approve: z.boolean() }));
    return c.json(await hub(c.env, c.get("user").id).decide(c.get("user").id, c.req.param("id"), approve));
  })

  // Tasks and projects
  .get("/tasks", async (c) => { const s = c.req.query("status"); return c.json(await store.listTasks(c.env, c.get("user").id, store.isTaskStatus(s) ? s : undefined)); })
  .post("/tasks", async (c) => { const t = await store.createTask(c.env, c.get("user").id, await body(c, taskFields), "user"); await tell(c, "tasks"); return c.json(t, 201); })
  .get("/tasks/:id/history", async (c) => c.json(await store.taskHistory(c.env, (await store.getTask(c.env, c.get("user").id, c.req.param("id"))).id)))
  .patch("/tasks/:id", async (c) => { const t = await store.updateTask(c.env, c.get("user").id, c.req.param("id"), await body(c, taskFields.partial()), "user"); await tell(c, "tasks"); return c.json(t); })
  .delete("/tasks/:id", async (c) => { await store.remove(c.env, c.get("user").id, "tasks", c.req.param("id")); await tell(c, "tasks"); return c.json({ ok: true }); })
  .get("/projects", async (c) => c.json(await store.listProjects(c.env, c.get("user").id)))
  .post("/projects", async (c) => { const p = await body(c, z.object({ name: z.string().trim().min(1).max(120), description: z.string().max(2000).default(""), dueAt: due.default(null) })); const made = await store.createProject(c.env, c.get("user").id, p.name, p.description, p.dueAt); await tell(c, "projects"); return c.json(made, 201); })
  .patch("/projects/:id", async (c) => { await store.updateProject(c.env, c.get("user").id, c.req.param("id"), await body(c, z.object({ name: z.string().trim().min(1).max(120), description: z.string().max(2000), status: z.enum(["active", "paused", "done"]), dueAt: due }).partial())); await tell(c, "projects"); return c.json({ ok: true }); })
  .delete("/projects/:id", async (c) => { await store.remove(c.env, c.get("user").id, "projects", c.req.param("id")); await tell(c, "projects"); return c.json({ ok: true }); })

  // Memory
  .get("/memories", async (c) => c.json(await store.listMemories(c.env, c.get("user").id)))
  .post("/memories", async (c) => { const m = await body(c, memoryFields); const made = await store.saveMemory(c.env, c.get("user").id, m.category, m.content, "user"); await tell(c, "memories"); return c.json(made, 201); })
  .put("/memories/:id", async (c) => { const m = await body(c, memoryFields); const made = await store.updateMemory(c.env, c.get("user").id, c.req.param("id"), m.content, m.category); await tell(c, "memories"); return c.json(made); })
  .delete("/memories/:id", async (c) => { await store.remove(c.env, c.get("user").id, "memories", c.req.param("id")); await tell(c, "memories"); return c.json({ ok: true }); })

  // Reminders, notifications, reports
  .get("/reminders", async (c) => c.json(await store.listReminders(c.env, c.get("user").id)))
  .post("/reminders", async (c) => { const r = await body(c, z.object({ text: z.string().trim().min(1).max(500), dueAt: z.int() })); const made = await store.createReminder(c.env, c.get("user").id, r.text, r.dueAt); await tell(c, "reminders"); return c.json(made, 201); })
  .delete("/reminders/:id", async (c) => { await store.cancelReminder(c.env, c.get("user").id, c.req.param("id")); await tell(c, "reminders"); return c.json({ ok: true }); })
  .get("/notifications", async (c) => c.json((await c.env.DB.prepare("SELECT id, title, body, path, read_at AS readAt, created_at AS createdAt FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50").bind(c.get("user").id).all<Notification>()).results))
  .post("/notifications/read", async (c) => { await c.env.DB.prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL").bind(Date.now(), c.get("user").id).run(); return c.json({ ok: true }); })

  // Routines
  .get("/routines", async (c) => c.json(await listRoutines(c.env, c.get("user").id)))
  .post("/routines", async (c) => { const r = await createRoutine(c.env, c.get("user").id, await body(c, routineFields)); await tell(c, "routines"); return c.json(r, 201); })
  .patch("/routines/:id", async (c) => { const r = await updateRoutine(c.env, c.get("user").id, c.req.param("id"), await body(c, routineFields.omit({ kind: true }).extend({ enabled: z.boolean() }).partial())); await tell(c, "routines"); return c.json(r); })
  .delete("/routines/:id", async (c) => { await store.remove(c.env, c.get("user").id, "routines", c.req.param("id")); await tell(c, "routines"); return c.json({ ok: true }); })
  .post("/routines/:id/run", async (c) => {
    const { id } = c.get("user");
    if (!(await allow(c.env, `chat:${id}`, 200, HOUR))) throw new HTTPException(429, { message: "Message limit reached for this hour" });
    await getRoutine(c.env, id, c.req.param("id"));
    await hub(c.env, id).runRoutine(id, c.req.param("id"));
    return c.json({ ok: true });
  })

  // Alerts on this device while JARVIS is closed
  .get("/push", async (c) => c.json({ key: await pushPublicKey(c.env) }))
  .post("/push", async (c) => {
    const s = await body(c, z.object({ endpoint: z.string().max(1000).refine(isPushEndpoint, "That is not a push service JARVIS knows"), p256dh: z.string().regex(/^[\w-]{87}=?$/), auth: z.string().regex(/^[\w-]{22}={0,2}$/) }));
    await c.env.DB.prepare("INSERT INTO push_subscriptions (endpoint, user_id, session_id, p256dh, auth, created_at) VALUES (?,?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, session_id = excluded.session_id, p256dh = excluded.p256dh, auth = excluded.auth")
      .bind(s.endpoint, c.get("user").id, c.get("sessionId"), s.p256dh, s.auth, Date.now()).run();
    return c.json({ ok: true }, 201);
  })
  .delete("/push", async (c) => { const { endpoint } = await body(c, z.object({ endpoint: z.string().max(1000) })); await c.env.DB.prepare("DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?").bind(endpoint, c.get("user").id).run(); return c.json({ ok: true }); })
  .post("/push/test", async (c) => {
    if (!(await allow(c.env, `push-test:${c.get("user").id}`, 10, HOUR))) throw new HTTPException(429, { message: "That's enough tests for this hour" });
    return c.json({ sent: await push(c.env, c.get("user").id, { title: "JARVIS", body: "Alerts are working on this device.", path: "/reminders" }) });
  })
  .get("/reports", async (c) => c.json(await store.listReports(c.env, c.get("user").id)))
  .delete("/reports/:id", async (c) => { await store.remove(c.env, c.get("user").id, "reports", c.req.param("id")); await tell(c, "reports"); return c.json({ ok: true }); })

  // Google data for the dashboard pages
  .get("/emails", async (c) => c.json(await searchEmails(c.env, c.get("user").id, c.req.query("q") || "in:inbox", 20)))
  .get("/emails/:threadId", async (c) => c.json(await readThread(c.env, c.get("user").id, c.req.param("threadId"))))
  .get("/events", async (c) => {
    const days = Math.min(Math.max(Number(c.req.query("days")) || 14, 1), 60);
    return c.json(await listEvents(c.env, c.get("user").id, Date.now(), Date.now() + days * 86400_000));
  })
  .get("/contacts", async (c) => c.json(await searchContacts(c.env, c.get("user").id, c.req.query("q")?.slice(0, 100) ?? "")))

  // Settings and account
  .get("/models", async (c) => {
    try {
      const usable: string[] = [];
      // Only models that take the settings run.ts sends.
      for await (const m of (await claude(c.env)).models.list()) if (m.capabilities?.thinking.types.adaptive.supported && m.lifecycle !== "retired") usable.push(m.id);
      return c.json(usable);
    } catch (error) { throw new HTTPException(502, { message: publicMessage(error) }); }
  })
  // Write-only: the key is checked, stored encrypted, and never sent back.
  .put("/claude-key", async (c) => {
    const { id } = c.get("user"), { key } = await body(c, z.object({ key: z.string().trim().regex(/^sk-ant-[\w-]{20,300}$/, "That doesn't look like a Claude key. It starts with sk-ant-.") }));
    if (!(await allow(c.env, `claude-key:${id}`, 10, HOUR))) throw new HTTPException(429, { message: "Too many attempts. Try again in an hour." });
    try { await (await claude(c.env, key)).models.list({ limit: 1 }); } catch (error) {
      if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) throw new HTTPException(400, { message: "Claude doesn't accept that key. Check that you copied all of it and that it hasn't been deleted." });
      throw new HTTPException(502, { message: publicMessage(error) });
    }
    await saveClaudeKey(c.env, key);
    await audit(c.env, id, "claude_key.saved", "ok");
    await tell(c, "settings");
    return c.json({ ok: true });
  })
  .delete("/claude-key", async (c) => { await forgetClaudeKey(c.env); await audit(c.env, c.get("user").id, "claude_key.removed", "ok"); await tell(c, "settings"); return c.json({ ok: true }); })
  .patch("/settings", async (c) => {
    const { id } = c.get("user");
    const patch = await body(c, settingsPatch);
    const row = await c.env.DB.prepare("UPDATE users SET settings = json_patch(settings, ?) WHERE id = ? RETURNING settings").bind(JSON.stringify(patch), id).first<{ settings: string }>();
    if (patch.timezone) await c.env.DB.prepare("UPDATE routines SET next_at = NULL WHERE user_id = ?").bind(id).run();
    if (patch.timezone || patch.proactive || patch.permissions) await hub(c.env, id).settingsChanged(id);
    await tell(c, "settings");
    return c.json(JSON.parse(row!.settings));
  })
  .get("/activity", async (c) => c.json((await c.env.DB.prepare("SELECT action, outcome, detail, created_at AS createdAt FROM audit_log WHERE user_id = ? ORDER BY id DESC LIMIT 200").bind(c.get("user").id).all()).results))
  .get("/export", async (c) => {
    const { id, email, name, settings } = c.get("user");
    const tables = ["conversations", "messages", "projects", "tasks", "memories", "reminders", "notifications", "reports", "routines", "approvals", "audit_log"] as const;
    const rows = await c.env.DB.batch(tables.map((t) => c.env.DB.prepare(`SELECT * FROM ${t} WHERE user_id = ?`).bind(id)));
    return c.json({ exportedAt: new Date().toISOString(), user: { email, name, settings }, ...Object.fromEntries(tables.map((t, i) => [t, rows[i]!.results])) }, 200, { "Content-Disposition": 'attachment; filename="jarvis-export.json"' });
  });
