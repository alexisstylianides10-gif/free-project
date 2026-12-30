import { DurableObject } from "cloudflare:workers";
import { audit, readSettings, toApproval, toMessage, type ApprovalRow } from "./lib/db";
import { executeApproved, publicMessage, runAgent } from "./agent/run";
import type { Tool } from "./agent/tool";
import { findTool } from "./agent/tools";
import type { HubEvent, Message, MessageMeta, Step, User } from "./shared";

const WATCHDOG_MS = 20_000;
/** Deliberately narrow: a bare "yes" may be answering a different question. */
const CONFIRM = /^(jarvis[, ]+)?(yes[, ]+)?(please )?(confirm(ed)?|approved?|go ahead|send it|do it)( it| that)?( please)?( jarvis)?[.! ]*$/i;
const REJECT = /^(jarvis[, ]+)?(no[, ]+)?(cancel( that| it)|reject( it| that)?|don'?t send( it)?|don'?t do( it| that))[.! ]*$/i;

interface ActiveRun { id: string; abort: AbortController; done: Promise<unknown> }
export interface ChatResult { runId: string; reply: string }

/**
 * One per user. Runs the agent, keeps every signed-in device in step over WebSockets, and fires reminders.
 * D1 holds all durable data; this object only holds live runs, which the alarm recovers if it is evicted.
 */
export class UserHub extends DurableObject<Env> {
  private runs = new Map<string, ActiveRun>();

  // ── Live connections ────────────────────────────────────
  override async fetch(request: Request): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [`session:${request.headers.get("X-Session-Id")}`]);
    // A device joining mid-reply still shows JARVIS as busy.
    for (const [conversationId, run] of this.runs) server.send(JSON.stringify({ type: "run.started", runId: run.id, conversationId } satisfies HubEvent));
    return new Response(null, { status: 101, webSocket: client });
  }
  override webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) { if (message === "ping") ws.send("pong"); }

  broadcast(event: HubEvent) {
    const data = JSON.stringify(event);
    for (const ws of this.ctx.getWebSockets()) try { ws.send(data); } catch { /* already closing */ }
  }

  disconnect(which: { only: string } | { except: string }) {
    const keep = "except" in which ? new Set(this.ctx.getWebSockets(`session:${which.except}`)) : null;
    const targets = "only" in which ? this.ctx.getWebSockets(`session:${which.only}`) : this.ctx.getWebSockets().filter((ws) => !keep!.has(ws));
    for (const ws of targets) ws.close(4001, "Signed out");
  }

  async erase() {
    for (const run of this.runs.values()) run.abort.abort();
    await Promise.allSettled([...this.runs.values()].map((r) => r.done));
    for (const ws of this.ctx.getWebSockets()) ws.close(4001, "Account deleted");
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  // ── Conversation ────────────────────────────────────────
  private async user(userId: string): Promise<User> {
    const row = await this.env.DB.prepare("SELECT id, email, name, settings FROM users WHERE id = ?").bind(userId).first<{ id: string; email: string; name: string; settings: string }>();
    if (!row) throw new Error("User no longer exists");
    return { ...row, settings: readSettings(row.settings, this.env) };
  }

  private async addMessage(userId: string, conversationId: string, role: Message["role"], kind: Message["kind"], content: string, meta: MessageMeta = {}) {
    const now = Date.now();
    const [inserted] = await this.env.DB.batch<Parameters<typeof toMessage>[0]>([
      this.env.DB.prepare("INSERT INTO messages (id, conversation_id, user_id, role, kind, content, meta, created_at) VALUES (?,?,?,?,?,?,?,?) RETURNING *")
        .bind(crypto.randomUUID(), conversationId, userId, role, kind, content, JSON.stringify(meta), now),
      this.env.DB.prepare("UPDATE conversations SET updated_at = ? WHERE id = ?").bind(now, conversationId),
    ]);
    const message = toMessage(inserted!.results[0]!);
    this.broadcast({ type: "message", message });
    return message;
  }

  /** Accepts a message from the user. With `wait`, resolves once JARVIS has finished replying. */
  async chat(userId: string, conversationId: string, text: string, wait: boolean): Promise<ChatResult> {
    await this.stop(conversationId); // Speaking over JARVIS replaces the reply in progress.
    await this.addMessage(userId, conversationId, "user", "text", text);
    this.broadcast({ type: "changed", what: "conversations" });
    const verdict = CONFIRM.test(text.trim()) ? true : REJECT.test(text.trim()) ? false : null;
    const pending = verdict === null ? null : await this.solePending(userId, conversationId);
    if (verdict !== null && pending) {
      const decided = this.decide(userId, pending, verdict);
      if (wait) return { runId: "", reply: (await decided).reply };
      this.ctx.waitUntil(decided);
      return { runId: "", reply: "" };
    }
    const run = await this.start(userId, conversationId);
    return { runId: run.id, reply: wait ? await run.reply : "" };
  }

  /** Spoken approval only counts when the latest reply asked for exactly one thing. */
  private async solePending(userId: string, conversationId: string): Promise<string | null> {
    const { results } = await this.env.DB.prepare(
      `SELECT id FROM approvals WHERE user_id = ?1 AND conversation_id = ?2 AND status = 'pending' AND expires_at > ?3
       AND run_id = (SELECT id FROM runs WHERE conversation_id = ?2 ORDER BY started_at DESC, rowid DESC LIMIT 1)`,
    ).bind(userId, conversationId, Date.now()).all<{ id: string }>();
    return results.length === 1 ? results[0]!.id : null;
  }

  private async start(userId: string, conversationId: string) {
    const user = await this.user(userId);
    const id = crypto.randomUUID(), abort = new AbortController();
    await this.env.DB.prepare("INSERT INTO runs (id, user_id, conversation_id, status, model, started_at) VALUES (?,?,?,'running',?,?)").bind(id, userId, conversationId, user.settings.model, Date.now()).run();
    // Two devices can send at once; from here to `runs.set` nothing awaits, so only one run is ever live per conversation.
    while (this.runs.has(conversationId)) await this.stop(conversationId);
    const reply = this.drive(user, conversationId, id, abort.signal).finally(() => { if (this.runs.get(conversationId)?.id === id) this.runs.delete(conversationId); });
    this.runs.set(conversationId, { id, abort, done: reply });
    this.ctx.waitUntil(reply);
    this.broadcast({ type: "run.started", runId: id, conversationId });
    await this.schedule(userId);
    return { id, reply };
  }

  private async drive(user: User, conversationId: string, runId: string, signal: AbortSignal): Promise<string> {
    let steps: Step[] = [], status: "completed" | "failed" | "stopped" = "completed", error: string | null = null, reply = "", tokens = [0, 0];
    try {
      const result = await runAgent(this.env, user, conversationId, runId, {
        delta: (text) => this.broadcast({ type: "run.delta", runId, conversationId, text }),
        steps: (s) => { steps = s; this.broadcast({ type: "run.step", runId, conversationId, steps: s }); },
        changed: (t) => this.announce(t),
        approval: async ({ args, ...a }) => {
          await this.env.DB.prepare("INSERT INTO approvals (id, user_id, conversation_id, run_id, tool, args, title, details, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
            .bind(a.id, user.id, conversationId, runId, a.tool, args, a.title, JSON.stringify(a.details), a.createdAt, a.expiresAt).run();
          this.broadcast({ type: "approval", approval: { ...a, status: "pending", result: null } });
        },
      }, signal);
      status = result.stopped ? "stopped" : "completed";
      tokens = [result.inputTokens, result.outputTokens];
      reply = result.text;
      if (reply || Object.keys(result.meta).length > (result.stopped ? 1 : 0)) await this.addMessage(user.id, conversationId, "assistant", "text", reply, result.meta);
    } catch (e) {
      status = "failed";
      reply = error = publicMessage(e);
      await this.addMessage(user.id, conversationId, "assistant", "error", error, steps.length ? { steps } : {}).catch(() => {});
    }
    await this.env.DB.prepare("UPDATE runs SET status = ?, steps = ?, error = ?, input_tokens = ?, output_tokens = ?, finished_at = ? WHERE id = ?")
      .bind(status, JSON.stringify(steps), error, tokens[0], tokens[1], Date.now(), runId).run()
      .catch((e: unknown) => console.error(JSON.stringify({ event: "run.save_failed", runId, error: String(e) })));
    this.broadcast({ type: "run.finished", runId, conversationId, status });
    return reply;
  }

  async stop(conversationId: string) {
    const run = this.runs.get(conversationId);
    if (!run) return;
    run.abort.abort();
    await run.done.catch(() => {});
  }

  private announce(t: Tool) {
    if (t.area === "tasks") for (const what of ["tasks", "projects", "reminders"] as const) this.broadcast({ type: "changed", what });
    if (t.area === "memory") this.broadcast({ type: "changed", what: "memories" });
    if (t.area === "research") this.broadcast({ type: "changed", what: "reports" });
  }

  // ── Approvals ───────────────────────────────────────────
  async decide(userId: string, approvalId: string, approve: boolean): Promise<{ ok: boolean; reply: string }> {
    // The conditional update is the lock: two taps, or two devices, can only claim it once.
    const row = await this.env.DB.prepare("UPDATE approvals SET status = ?, decided_at = ? WHERE id = ? AND user_id = ? AND status = 'pending' AND expires_at > ? RETURNING *")
      .bind(approve ? "executing" : "rejected", Date.now(), approvalId, userId, Date.now()).first<ApprovalRow>();
    if (!row) return { ok: false, reply: "That request has already been dealt with or has expired." };
    this.broadcast({ type: "approval", approval: toApproval(row) });
    const subject = `${row.title.replace(/\?$/, "")} (${(JSON.parse(row.details) as { value: string }[])[0]?.value.slice(0, 120) ?? ""})`;
    if (!approve) {
      await audit(this.env, userId, row.tool, "denied", "rejected by user");
      const reply = `Declined: ${subject}. Nothing was changed.`;
      await this.addMessage(userId, row.conversation_id, "assistant", "event", reply);
      return { ok: true, reply };
    }
    let status: "done" | "failed" = "done", reply = `Done: ${subject}.`;
    try {
      await executeApproved(this.env, await this.user(userId), row);
      const t = findTool(row.tool);
      if (t) this.announce(t);
    } catch (error) {
      status = "failed";
      reply = `Failed: ${subject}. ${publicMessage(error)}`;
    }
    const saved = await this.env.DB.prepare("UPDATE approvals SET status = ?, result = ? WHERE id = ? RETURNING *").bind(status, reply, row.id).first<ApprovalRow>();
    if (saved) this.broadcast({ type: "approval", approval: toApproval(saved) });
    await this.addMessage(userId, row.conversation_id, "assistant", "event", reply);
    return { ok: status === "done", reply };
  }

  // ── Clock: reminders and recovery of runs lost to a restart ─────────────
  async schedule(userId: string) {
    await this.ctx.storage.put("userId", userId);
    const next = await this.env.DB.prepare("SELECT MIN(due_at) AS due FROM reminders WHERE user_id = ? AND status = 'pending'").bind(userId).first<{ due: number | null }>();
    const times = [next?.due, this.runs.size ? Date.now() + WATCHDOG_MS : null].filter((t) => t != null);
    if (times.length) await this.ctx.storage.setAlarm(Math.max(Math.min(...times), Date.now() + 1)); else await this.ctx.storage.deleteAlarm();
  }

  override async alarm() {
    const userId = await this.ctx.storage.get<string>("userId");
    if (!userId) return;
    const now = Date.now();
    const { results: due } = await this.env.DB.prepare("SELECT id, text, due_at FROM reminders WHERE user_id = ? AND status = 'pending' AND due_at <= ?").bind(userId, now).all<{ id: string; text: string; due_at: number }>();
    for (const r of due) {
      const n = { id: crypto.randomUUID(), title: "Reminder", body: r.text, readAt: null, createdAt: now };
      await this.env.DB.batch([
        this.env.DB.prepare("INSERT INTO notifications (id, user_id, title, body, created_at) SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM reminders WHERE id = ? AND status = 'pending')").bind(n.id, userId, n.title, n.body, n.createdAt, r.id),
        this.env.DB.prepare("UPDATE reminders SET status = 'fired' WHERE id = ?").bind(r.id),
      ]);
      this.broadcast({ type: "notification", notification: n });
    }
    if (due.length) this.broadcast({ type: "changed", what: "reminders" });

    const live = new Set([...this.runs.values()].map((r) => r.id));
    const { results: running } = await this.env.DB.prepare("SELECT id, conversation_id FROM runs WHERE user_id = ? AND status = 'running'").bind(userId).all<{ id: string; conversation_id: string }>();
    for (const run of running.filter((r) => !live.has(r.id))) {
      await this.env.DB.prepare("UPDATE runs SET status = 'interrupted', finished_at = ? WHERE id = ?").bind(now, run.id).run();
      await this.addMessage(userId, run.conversation_id, "assistant", "error", "I was interrupted before I could finish. Some steps may have completed; the activity log in Settings has the record. Please ask me again.");
      this.broadcast({ type: "run.finished", runId: run.id, conversationId: run.conversation_id, status: "interrupted" });
    }
    await this.schedule(userId);
  }
}
