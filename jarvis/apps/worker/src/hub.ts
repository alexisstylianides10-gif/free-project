import { DurableObject } from "cloudflare:workers";
import { allow, audit, readSettings, toApproval, toMessage, type ApprovalRow } from "./lib/db";
import { CODE_APPROVAL, CODE_APPROVAL_MS, codeMessage, homeFor, record, settle, type CodeMessage } from "./code";
import { claudeKey } from "./agent/key";
import { executeApproved, headStart, loadContext, publicMessage, runAgent, type HeadStart, type RunContext } from "./agent/run";
import { LiveSession, type LiveHost } from "./live";
import type { Tool } from "./agent/tool";
import { findTool } from "./agent/tools";
import { z } from "zod";
import { googleStatus } from "./google/oauth";
import { push } from "./lib/push";
import { nextOccurrence } from "./lib/time";
import { checkGoogle, deadlines, gather, isQuiet, nextDeadline, unsaid, watching } from "./proactive";
import { getRoutine, NOTHING_NEW, planRoutines, routinePrompt } from "./routines";
import type { ClientAction, HubEvent, Message, MessageMeta, Notification, Routine, Step, User } from "./shared";

const WATCHDOG_MS = 20_000;
/** Deliberately narrow: a bare "yes" may be answering a different question. */
const CONFIRM = /^(jarvis[, ]+)?(yes[, ]+)?(please )?(confirm(ed)?|approved?|go ahead|send it|do it)( it| that)?( please)?( jarvis)?[.! ]*$/i;
const REJECT = /^(jarvis[, ]+)?(no[, ]+)?(cancel( that| it)|reject( it| that)?|don'?t send( it)?|don'?t do( it| that))[.! ]*$/i;

/** Longer than this with nobody watching, and the user is told when the answer is ready. */
const LONG_RUN_MS = 20_000;
const names = z.array(z.string().max(260)).max(300);
const fromComputer = z.union([
  z.object({ type: z.literal("hello"), abilities: z.object({ folders: names, apps: names, workflows: names, version: z.string().max(40), platform: z.string().max(80), code: z.object({ problem: z.string().max(300), projects: z.array(z.string().max(1000)).max(400) }).optional() }), jobs: z.array(z.string().max(60)).max(50).optional() }),
  codeMessage,
  z.object({ type: z.literal("result"), id: z.string(), ok: z.boolean(), data: z.unknown().optional(), error: z.string().max(1000).optional() }),
]);
export type CommandResult = { ok: true; data: unknown } | { ok: false; error: string };

interface ActiveRun { id: string; abort: AbortController; done: Promise<unknown> }
/** What a spoken turn needs, gathered while the user is still talking. */
interface Prepared { user: User; context: RunContext; allowed: boolean; exists: boolean; early?: HeadStart }
/** `say` hears the reply as it is written. `saved` is whatever must be in the database before the run can be. */
/** `offered`, when given, collects what a phone shortcut should open. */
interface How { early?: HeadStart; offered?: ClientAction[]; routine?: Routine; voice?: boolean; context?: Promise<RunContext>; saved?: Promise<unknown>; say?: (delta: string) => void }
export interface ChatResult { runId: string; reply: string }

/**
 * One per user. Runs the agent, keeps every signed-in device in step over WebSockets, relays commands to paired
 * computers, and is the clock for reminders, routines and alerts.
 * D1 holds all durable data; this object only holds live runs, which the alarm recovers if it is evicted.
 */
export class UserHub extends DurableObject<Env> {
  private runs = new Map<string, ActiveRun>();
  private live = new Map<LiveSession<Prepared>, string>(); // with the sign-in each belongs to
  private commands = new Map<string, { computer: string; done(r: CommandResult): void }>();

  // ── Live connections ────────────────────────────────────
  override async fetch(request: Request): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    const computer = request.headers.get("X-Computer-Id"), userId = request.headers.get("X-User-Id")!, live = request.headers.get("X-Live");
    if (computer) {
      const older = this.ctx.getWebSockets(`computer:${computer}`);
      this.ctx.acceptWebSocket(server, [`computer:${computer}`]);
      for (const ws of older) ws.close(4000, "Connected again elsewhere");
      return new Response(null, { status: 101, webSocket: client });
    }
    if (live) {
      server.binaryType = "arraybuffer";
      server.accept(); // not hibernating: it is only open while somebody is talking
      const session: LiveSession<Prepared> = new LiveSession(server, this.env, await this.user(userId), live, this.host(userId), () => this.live.delete(session));
      this.live.set(session, request.headers.get("X-Session-Id")!);
      this.ctx.waitUntil(session.open());
      return new Response(null, { status: 101, webSocket: client });
    }
    this.ctx.acceptWebSocket(server, [`session:${request.headers.get("X-Session-Id")}`, "device"]);
    this.ctx.waitUntil(this.schedule(userId));
    // A device joining mid-reply still shows JARVIS as busy.
    for (const [conversationId, run] of this.runs) server.send(JSON.stringify({ type: "run.started", runId: run.id, conversationId } satisfies HubEvent));
    return new Response(null, { status: 101, webSocket: client });
  }
  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (message === "ping") return ws.send("pong");
    const computer = this.computerOf(ws);
    if (!computer || typeof message !== "string") return;
    let json: unknown;
    try { json = JSON.parse(message); } catch { return; }
    const { data } = fromComputer.safeParse(json);
    if (data?.type === "hello") {
      await this.env.DB.prepare("UPDATE computers SET abilities = ?, last_seen_at = ? WHERE id = ?").bind(JSON.stringify(data.abilities), Date.now(), computer).run();
      if (await settle(this.env, computer, data.jobs ?? [])) this.broadcast({ type: "changed", what: "code" });
      this.broadcast({ type: "changed", what: "computers" });
    } else if (data?.type === "code") {
      // One at a time and in order. If one can't be stored, reconnecting makes the computer send it and the rest again.
      await (this.coding = this.coding.then(async () => {
        if (ws.readyState !== WebSocket.OPEN) return;
        try {
          await this.codeEvent(computer, data);
          ws.send(JSON.stringify({ id: "ack", action: "code.ack", args: { ack: data.n } }));
        } catch (error) {
          console.error(error);
          ws.close(1011, "Not stored");
        }
      }));
    } else if (data) {
      const waiting = this.commands.get(data.id);
      // A computer may only answer what it was asked.
      if (waiting?.computer === computer) waiting.done(data.ok ? { ok: true, data: data.data } : { ok: false, error: data.error ?? "The computer could not do that" });
    }
  }
  override async webSocketClose(ws: WebSocket) {
    const computer = this.computerOf(ws);
    if (!computer) return;
    await this.env.DB.prepare("UPDATE computers SET last_seen_at = ? WHERE id = ?").bind(Date.now(), computer).run();
    this.broadcast({ type: "changed", what: "computers" });
  }

  // ── Paired computers ────────────────────────────────────
  private computerOf = (ws: WebSocket) => this.ctx.getTags(ws).find((t) => t.startsWith("computer:"))?.slice(9);
  private computerSocket = (id: string) => this.ctx.getWebSockets(`computer:${id}`).find((ws) => ws.readyState === WebSocket.OPEN);
  onlineComputers(): string[] {
    return this.ctx.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN).map(this.computerOf).filter((id) => id !== undefined);
  }
  /** Asks a computer to do something and waits for its answer. The computer applies its own rules as well. */
  async command(computer: string, action: string, args: object, timeoutMs: number): Promise<CommandResult> {
    const ws = this.computerSocket(computer);
    if (!ws) return { ok: false, error: "That computer is not connected right now" };
    const id = crypto.randomUUID();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await new Promise<CommandResult>((done) => {
        this.commands.set(id, { computer, done });
        timer = setTimeout(() => done({ ok: false, error: "The computer did not answer in time, so I can't tell whether it finished" }), timeoutMs);
        ws.send(JSON.stringify({ id, action, args }));
      });
    } finally { clearTimeout(timer); this.commands.delete(id); }
  }
  /** Something happened in a coding job. Claude's questions become approvals like any other. */
  private async codeEvent(computer: string, m: CodeMessage) {
    const approvalId = m.kind === "ask" ? crypto.randomUUID() : null, job = await record(this.env, computer, m, approvalId);
    if (!job) return;
    const { DB } = this.env, now = Date.now(), path = `/code?job=${m.job}`;
    if (approvalId) {
      const row = await DB.prepare("INSERT INTO approvals (id, user_id, conversation_id, run_id, tool, args, title, details, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING *")
        .bind(approvalId, job.userId, await homeFor(this.env, job), m.job, CODE_APPROVAL, JSON.stringify({ computer, job: m.job, ask: m.ask }), m.title || "Let Claude do this?", JSON.stringify([{ label: "Request", value: m.text }, { label: "Project", value: job.name }]), now, now + CODE_APPROVAL_MS).first<ApprovalRow>();
      this.broadcast({ type: "approval", approval: toApproval(row!) });
      await this.notify(await this.user(job.userId), { title: `${job.name}: Claude needs your OK`, body: m.text, path }, true);
    }
    if (job.ends || m.kind === "answered") {
      const { results } = await DB.prepare("UPDATE approvals SET expires_at = ? WHERE run_id = ? AND tool = ? AND status = 'pending' RETURNING *").bind(now, m.job, CODE_APPROVAL).all<ApprovalRow>();
      for (const row of results) this.broadcast({ type: "approval", approval: toApproval(row) });
    }
    if (job.ends && m.kind !== "stopped") {
      const ok = m.kind === "done";
      // What Claude wrote stays on the Code page: it may quote other people's text, which this conversation must not take in as JARVIS's own.
      await this.addMessage(job.userId, await homeFor(this.env, job), "assistant", "event", ok ? `Claude finished in ${job.name}. The result is on the Code page.` : `Claude could not finish in ${job.name}. The Code page says why.`, { actions: [{ type: "navigate", path, label: "Code" }] });
      await this.notify(await this.user(job.userId), { title: ok ? `${job.name} is ready` : `${job.name}: something went wrong`, body: m.text.replace(/[*#`]+/g, ""), path }, true);
    }
    this.broadcast({ type: "changed", what: "code" });
  }

  /** Passes the user's answer to the computer, where Claude is waiting for it. */
  private async decideCode(userId: string, row: ApprovalRow, approve: boolean): Promise<{ ok: boolean; reply: string }> {
    const { computer, job, ask } = JSON.parse(row.args) as { computer: string; job: string; ask: string };
    const answer = await this.command(computer, "code.answer", { job, ask, approve }, 20_000);
    const reply = !answer.ok ? `Claude did not get your answer. ${answer.error}` : approve ? "Allowed." : "Declined.";
    const saved = await this.env.DB.prepare("UPDATE approvals SET status = ?, result = ? WHERE id = ? RETURNING *").bind(!answer.ok ? "failed" : approve ? "done" : "rejected", reply, row.id).first<ApprovalRow>();
    if (answer.ok) await this.env.DB.prepare("UPDATE code_jobs SET status = 'running' WHERE id = ?1 AND status = 'waiting' AND NOT EXISTS (SELECT 1 FROM approvals WHERE run_id = ?1 AND status = 'pending' AND expires_at > ?2)").bind(job, Date.now()).run();
    await audit(this.env, userId, CODE_APPROVAL, !answer.ok ? "failed" : approve ? "ok" : "denied", (JSON.parse(row.details) as { value: string }[])[0]!.value);
    if (saved) this.broadcast({ type: "approval", approval: toApproval(saved) });
    this.broadcast({ type: "changed", what: "code" });
    return { ok: answer.ok, reply };
  }

  private coding: Promise<void> = Promise.resolve();

  unpair(computer: string) {
    for (const ws of this.ctx.getWebSockets(`computer:${computer}`)) ws.close(4001, "Unpaired");
    this.broadcast({ type: "changed", what: "computers" });
  }

  broadcast(event: HubEvent) {
    if (event.type === "changed" && event.what === "settings") for (const session of this.live.keys()) this.ctx.waitUntil(this.user(session.user.id).then((user) => session.use(user), () => {}));
    const data = JSON.stringify(event);
    for (const ws of this.ctx.getWebSockets("device")) try { ws.send(data); } catch { /* already closing */ }
  }

  disconnect(which: { only: string } | { except: string }) {
    const keep = "except" in which ? new Set(this.ctx.getWebSockets(`session:${which.except}`)) : null;
    const targets = "only" in which ? this.ctx.getWebSockets(`session:${which.only}`) : this.ctx.getWebSockets("device").filter((ws) => !keep!.has(ws));
    for (const ws of targets) ws.close(4001, "Signed out");
    for (const [session, id] of this.live) if ("only" in which ? id === which.only : id !== which.except) session.close(4001, "Signed out");
  }

  async erase() {
    for (const run of this.runs.values()) run.abort.abort();
    await Promise.allSettled([...this.runs.values()].map((r) => r.done));
    for (const session of this.live.keys()) session.close(4001, "Account deleted");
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

  // ── Live conversation ───────────────────────────────────
  private host = (userId: string): LiveHost<Prepared> => ({
    busy: (id) => this.runs.has(id),
    stop: (id) => this.stop(id),
    prepare: async (id) => {
      const user = await this.user(userId);
      const [context, allowed, exists] = await Promise.all([
        loadContext(this.env, user, id, ""), allow(this.env, `chat:${userId}`, 200, 3600_000),
        this.env.DB.prepare("SELECT 1 FROM conversations WHERE id = ? AND user_id = ?").bind(id, userId).first(),
      ]);
      return { user, context, allowed, exists: Boolean(exists) };
    },
    // A bare yes or no may be about an approval, which is not Claude's to answer.
    anticipate: (text, ready) => !ready.allowed || CONFIRM.test(text) || REJECT.test(text) ? ready
      : { ...ready, early: headStart(ready.user, { ...ready.context, messages: [...ready.context.messages, { role: "user", content: text }] }) },
    drop: (ready) => ready.early?.drop(),
    converse: (id, text, ready, say) => this.converse(userId, id, text, ready, say),
  });

  /** The spoken counterpart of `chat`: it starts Claude first and does the bookkeeping meanwhile. */
  private async converse(userId: string, conversationId: string, text: string, ready: Prepared | null, say: (delta: string, final: boolean) => void) {
    if (this.runs.has(conversationId)) { ready?.early?.drop(); await this.stop(conversationId); ready = null; }
    const verdict = CONFIRM.test(text.trim()) ? true : REJECT.test(text.trim()) ? false : null;
    const pending = verdict === null ? null : await this.solePending(userId, conversationId);
    if (verdict !== null && pending) {
      await this.addMessage(userId, conversationId, "user", "text", text);
      return say((await this.decide(userId, pending, verdict)).reply, true);
    }
    let failure = "";
    ready ??= await this.host(userId).prepare(conversationId).catch((e: unknown) => { failure = publicMessage(e); return null; });
    if (!ready) return say(failure, true);
    if (!ready.allowed) return say("You've hit the message limit for this hour. Give it a little while.", true);
    const { user, context, exists } = ready, now = Date.now();
    const message: Message = { id: crypto.randomUUID(), conversationId, role: "user", kind: "text", content: text, meta: {}, createdAt: now };
    this.broadcast({ type: "message", message });
    const { DB } = this.env;
    const saved = DB.batch([
      ...(exists ? [] : [DB.prepare("INSERT INTO conversations (id, user_id, title, created_at, updated_at) VALUES (?,?,?,?,?)").bind(conversationId, userId, text.replace(/\s+/g, " ").slice(0, 70), now, now)]),
      DB.prepare("INSERT INTO messages (id, conversation_id, user_id, role, kind, content, meta, created_at) VALUES (?,?,?,'user','text',?,'{}',?)").bind(message.id, conversationId, userId, text, now),
      DB.prepare("UPDATE conversations SET updated_at = ? WHERE id = ?").bind(now, conversationId),
    ]).then(() => this.broadcast({ type: "changed", what: "conversations" }));
    let spoken = "";
    const { reply } = await this.start(user, conversationId, { voice: true, saved, early: ready.early, context: Promise.resolve({ ...context, messages: [...context.messages, { role: "user", content: text }] }), say: (d) => { spoken += d; say(d, false); } });
    const whole = await reply;
    say(spoken ? "" : whole, true); // a failure is only known at the end
  }

  /** Accepts a message from the user. With `wait`, resolves once JARVIS has finished replying. */
  async chat(userId: string, conversationId: string, text: string, wait: boolean): Promise<ChatResult> {
    await this.stop(conversationId); // Speaking over JARVIS replaces the reply in progress.
    const [user] = await Promise.all([this.user(userId), this.addMessage(userId, conversationId, "user", "text", text)]);
    this.broadcast({ type: "changed", what: "conversations" });
    const verdict = CONFIRM.test(text.trim()) ? true : REJECT.test(text.trim()) ? false : null;
    const pending = verdict === null ? null : await this.solePending(userId, conversationId);
    if (verdict !== null && pending) {
      const decided = this.decide(userId, pending, verdict);
      if (wait) return { runId: "", reply: (await decided).reply };
      this.ctx.waitUntil(decided);
      return { runId: "", reply: "" };
    }
    const run = await this.start(user, conversationId, { context: loadContext(this.env, user, conversationId, text) });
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

  /**
   * A question by voice from a phone that may be locked. It can't approve anything: whoever is near the phone could say "confirm".
   * If the answer takes longer than `waitMs` the work goes on, and the usual alert says when it is ready.
   */
  async ask(userId: string, conversationId: string, text: string, waitMs: number, opens: boolean): Promise<{ say: string; open: string }> {
    if (CONFIRM.test(text.trim()) && await this.solePending(userId, conversationId)) return { say: "For that I need you to open JARVIS and approve it there.", open: "" };
    await this.stop(conversationId);
    const [user] = await Promise.all([this.user(userId), this.addMessage(userId, conversationId, "user", "text", text)]);
    this.broadcast({ type: "changed", what: "conversations" });
    const offered: ClientAction[] = [];
    const { reply } = await this.start(user, conversationId, { voice: true, context: loadContext(this.env, user, conversationId, text), ...(opens && { offered }) });
    const say = await Promise.race([reply, new Promise<string>((r) => setTimeout(r, waitMs, "I'm still working on that. The answer will be in JARVIS."))]);
    const first = offered.find((a) => a.type !== "navigate");
    return { say, open: !first ? "" : first.type === "call" ? `tel:${first.number}` : first.url };
  }

  private async start(user: User, conversationId: string, how: How = {}) {
    how.context?.catch(() => {}); // reported by the run
    const id = crypto.randomUUID(), abort = new AbortController();
    // Two devices can send at once; from here to `runs.set` nothing awaits, so only one run is ever live per conversation.
    while (this.runs.has(conversationId)) await this.stop(conversationId);
    const saved = Promise.resolve(how.saved).then(() => this.env.DB.prepare("INSERT INTO runs (id, user_id, conversation_id, status, model, started_at) VALUES (?,?,?,'running',?,?)")
      .bind(id, user.id, conversationId, how.voice ? user.settings.voiceModel : user.settings.model, Date.now()).run());
    saved.catch(() => {}); // the run waits for it and reports it
    const reply = this.drive(user, conversationId, id, abort.signal, { ...how, saved }).finally(() => { if (this.runs.get(conversationId)?.id === id) this.runs.delete(conversationId); });
    this.runs.set(conversationId, { id, abort, done: reply });
    this.ctx.waitUntil(reply);
    this.broadcast({ type: "run.started", runId: id, conversationId });
    this.ctx.waitUntil(this.schedule(user.id));
    return { id, reply };
  }

  private async drive(user: User, conversationId: string, runId: string, signal: AbortSignal, { routine, voice, context, saved, say, offered, early }: How): Promise<string> {
    const started = Date.now();
    let held = 0;
    let steps: Step[] = [], status: "completed" | "failed" | "stopped" = "completed", error: string | null = null, reply = "", tokens = [0, 0];
    try {
      const result = await runAgent(this.env, user, conversationId, runId, {
        delta: (text) => { say?.(text); this.broadcast({ type: "run.delta", runId, conversationId, text }); },
        steps: (s) => { steps = s; this.broadcast({ type: "run.step", runId, conversationId, steps: s }); },
        changed: (t) => this.announce(t),
        approval: async ({ args, ...a }) => {
          held++;
          await saved;
          await this.env.DB.prepare("INSERT INTO approvals (id, user_id, conversation_id, run_id, tool, args, title, details, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
            .bind(a.id, user.id, conversationId, runId, a.tool, args, a.title, JSON.stringify(a.details), a.createdAt, a.expiresAt).run();
          this.broadcast({ type: "approval", approval: { ...a, status: "pending", result: null } });
        },
      }, signal, { voice, context: await context, opensItself: Boolean(offered), early });
      if (!result.tainted) offered?.push(...result.meta.actions ?? []);
      for (const a of result.meta.actions ?? []) if (a.type !== "navigate" && a.type !== "link" && a.alert) await this.notify(user, { title: a.type === "call" ? `Call ${a.name}` : a.label, body: "Tap, then press the button.", path: `/conversations?id=${conversationId}` }, true);
      await saved;
      status = result.stopped ? "stopped" : "completed";
      tokens = [result.inputTokens, result.outputTokens];
      reply = result.text;
      if (routine && reply.includes(NOTHING_NEW) && !held) reply = "";
      if (routine && !reply) await this.addMessage(user.id, conversationId, "assistant", "text", "Nothing new to report.", result.meta);
      else if (reply || Object.keys(result.meta).length > (result.stopped ? 1 : 0)) await this.addMessage(user.id, conversationId, "assistant", "text", reply, result.meta);
    } catch (e) {
      status = "failed";
      reply = error = publicMessage(e);
      await saved?.catch(() => {});
      await this.addMessage(user.id, conversationId, "assistant", "error", error, steps.length ? { steps } : {}).catch(() => {});
    }
    await this.env.DB.prepare("UPDATE runs SET status = ?, steps = ?, error = ?, input_tokens = ?, output_tokens = ?, finished_at = ? WHERE id = ?")
      .bind(status, JSON.stringify(steps), error, tokens[0], tokens[1], Date.now(), runId).run()
      .catch((e: unknown) => console.error(JSON.stringify({ event: "run.save_failed", runId, error: String(e) })));
    this.broadcast({ type: "run.finished", runId, conversationId, status });
    const path = `/conversations?id=${conversationId}`, body = held ? `${held === 1 ? "Something needs" : `${held} things need`} your approval. ${reply}` : reply;
    if (routine) {
      await this.env.DB.prepare("UPDATE routines SET last_result = ? WHERE id = ?").bind(status === "completed" ? (reply ? "done" : "nothing new") : status, routine.id).run();
      this.broadcast({ type: "changed", what: "routines" });
      if (body) await this.notify(user, { title: routine.name, body, path });
    } else if (status !== "stopped" && Date.now() - started > LONG_RUN_MS && !this.ctx.getWebSockets("device").length) {
      await this.notify(user, { title: status === "failed" ? "That didn't work" : "Your answer is ready", body, path });
    }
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
    if (t.area === "automation") this.broadcast({ type: "changed", what: "routines" });
    if (t.area === "research") this.broadcast({ type: "changed", what: "reports" });
  }

  // ── Approvals ───────────────────────────────────────────
  async decide(userId: string, approvalId: string, approve: boolean): Promise<{ ok: boolean; reply: string }> {
    // The conditional update is the lock: two taps, or two devices, can only claim it once.
    const row = await this.env.DB.prepare("UPDATE approvals SET status = ?, decided_at = ? WHERE id = ? AND user_id = ? AND status = 'pending' AND expires_at > ? RETURNING *")
      .bind(approve ? "executing" : "rejected", Date.now(), approvalId, userId, Date.now()).first<ApprovalRow>();
    if (!row) return { ok: false, reply: "That request has already been dealt with or has expired." };
    this.broadcast({ type: "approval", approval: toApproval(row) });
    if (row.tool === CODE_APPROVAL) return this.decideCode(userId, row, approve);
    const about = (JSON.parse(row.details) as { value: string }[])[0]?.value.slice(0, 200) ?? "";
    const subject = row.title.replace(/\?$/, "") + (about && !about.includes("\n") ? ` (${about})` : ""); // a list stays on the approval card
    if (!approve) {
      await audit(this.env, userId, row.tool, "denied", "rejected by user");
      const reply = `Declined: ${subject}. Nothing was changed.`;
      await this.addMessage(userId, row.conversation_id, "assistant", "event", reply);
      return { ok: true, reply };
    }
    let status: "done" | "failed" = "done", reply = `Done: ${subject}.`, output: string | undefined;
    try {
      const result = await executeApproved(this.env, await this.user(userId), row);
      if (result && typeof result === "object" && "output" in result && typeof result.output === "string") output = result.output || undefined;
      if (result && typeof result === "object" && "exitCode" in result && result.exitCode) {
        status = "failed";
        reply = `Failed: ${subject} ended with exit code ${String(result.exitCode)}.`;
      }
      const t = findTool(row.tool);
      if (t) this.announce(t);
    } catch (error) {
      status = "failed";
      reply = `Failed: ${subject}. ${publicMessage(error)}`;
    }
    const saved = await this.env.DB.prepare("UPDATE approvals SET status = ?, result = ? WHERE id = ? RETURNING *").bind(status, reply, row.id).first<ApprovalRow>();
    if (saved) this.broadcast({ type: "approval", approval: toApproval(saved) });
    await this.addMessage(userId, row.conversation_id, "assistant", "event", reply, output ? { output } : {});
    return { ok: status === "done", reply };
  }

  // ── Alerts ──────────────────────────────────────────────
  /** Tells the user something, in the app and on their devices. Quiet hours hold back everything they did not time themselves. */
  private async notify(user: User, what: { title: string; body: string; path: string }, timedByUser = false) {
    const quiet = isQuiet(user) && !timedByUser;
    const n: Notification = { id: crypto.randomUUID(), ...what, body: what.body.slice(0, 600), readAt: null, createdAt: Date.now() };
    await this.env.DB.prepare("INSERT INTO notifications (id, user_id, title, body, path, held, created_at) VALUES (?,?,?,?,?,?,?)").bind(n.id, user.id, n.title, n.body, n.path, Number(quiet), n.createdAt).run();
    this.broadcast({ type: "notification", notification: n, quiet });
    if (!quiet) await push(this.env, user.id, n);
  }

  /** Once quiet hours end, mentions in one alert whatever arrived during them and is still unread. */
  private async releaseHeld(user: User) {
    if (isQuiet(user)) return;
    const { results } = await this.env.DB.prepare("UPDATE notifications SET held = 0 WHERE user_id = ? AND held = 1 RETURNING title, body, path, read_at").bind(user.id).all<{ title: string; body: string; path: string; read_at: number | null }>();
    const unread = results.filter((n) => !n.read_at);
    if (unread.length) await push(this.env, user.id, unread.length === 1 ? unread[0]! : { title: `${unread.length} things while you were away`, body: unread.map((n) => n.title).join(", "), path: "/" });
  }

  /** Runs a routine now, in its own conversation. */
  async runRoutine(userId: string, id: string) {
    const r = await getRoutine(this.env, userId, id);
    let { conversationId } = r;
    if (!conversationId) {
      conversationId = crypto.randomUUID();
      const now = Date.now();
      await this.env.DB.batch([
        this.env.DB.prepare("INSERT INTO conversations (id, user_id, title, created_at, updated_at) VALUES (?,?,?,?,?)").bind(conversationId, userId, r.name, now, now),
        this.env.DB.prepare("UPDATE routines SET conversation_id = ? WHERE id = ?").bind(conversationId, id),
      ]);
    }
    if (this.runs.has(conversationId)) return; // the user is talking in it, or the last run is still going
    await this.env.DB.prepare("UPDATE routines SET last_run_at = ?, last_result = 'running' WHERE id = ?").bind(Date.now(), id).run();
    await this.addMessage(userId, conversationId, "user", "text", routinePrompt(r), { routine: r.name });
    for (const what of ["conversations", "routines"] as const) this.broadcast({ type: "changed", what });
    await this.start(await this.user(userId), conversationId, { routine: r });
  }

  // ── Clock ───────────────────────────────────────────────
  /** Call after changing settings: looks afresh at what to watch. */
  async settingsChanged(userId: string) {
    await this.ctx.storage.delete("googleNext");
    if (!(await this.user(userId)).settings.proactive.email) await this.ctx.storage.delete("mailWatched");
    await this.schedule(userId);
  }

  /** There is one alarm, so it is always set for whatever comes next. */
  async schedule(userId: string) {
    await this.ctx.storage.put("userId", userId);
    const user = await this.user(userId), now = Date.now();
    await planRoutines(this.env, userId, user.settings.timezone);
    let googleNext = await this.ctx.storage.get<number>("googleNext");
    if (!googleNext && Object.values(watching(user, (await googleStatus(this.env, userId)).services)).includes(true)) await this.ctx.storage.put("googleNext", googleNext = now);
    const [row, deadline] = await Promise.all([
      this.env.DB.prepare(`SELECT (SELECT MIN(due_at) FROM reminders WHERE user_id = ?1 AND status = 'pending') AS reminder,
        (SELECT MIN(next_at) FROM routines WHERE user_id = ?1 AND enabled = 1) AS routine,
        EXISTS (SELECT 1 FROM notifications WHERE user_id = ?1 AND held = 1) AS held`).bind(userId).first<{ reminder: number | null; routine: number | null; held: number }>(),
      nextDeadline(this.env, user),
    ]);
    const release = !row?.held ? null : isQuiet(user) ? nextOccurrence(user.settings.proactive.quietTo, [0, 1, 2, 3, 4, 5, 6], user.settings.timezone) : now;
    const times = [row?.reminder, row?.routine, deadline, googleNext, release, this.runs.size ? now + WATCHDOG_MS : null].filter((t) => t != null);
    if (times.length) await this.ctx.storage.setAlarm(Math.max(Math.min(...times), now + 1)); else await this.ctx.storage.deleteAlarm();
  }

  override async alarm() {
    const userId = await this.ctx.storage.get<string>("userId");
    if (!userId) return;
    // One failing job must not stop the others, or stop the clock.
    const jobs = [this.recoverRuns, this.fireReminders, this.fireAlerts, this.releaseHeld, this.fireRoutines];
    const user = await this.user(userId);
    for (const job of jobs) await job.call(this, user).catch((e: unknown) => console.error(JSON.stringify({ event: "clock.failed", job: job.name, error: e instanceof Error ? e.stack : String(e) })));
    await this.schedule(userId);
  }

  private async fireReminders(user: User) {
    const { results: due } = await this.env.DB.prepare("UPDATE reminders SET status = 'fired' WHERE user_id = ? AND status = 'pending' AND due_at <= ? RETURNING text").bind(user.id, Date.now()).all<{ text: string }>();
    for (const r of due) await this.notify(user, { title: "Reminder", body: r.text, path: "/reminders" }, true);
    if (due.length) this.broadcast({ type: "changed", what: "reminders" });
  }

  private async fireAlerts(user: User) {
    const alerts = await deadlines(this.env, user);
    const googleNext = await this.ctx.storage.get<number>("googleNext");
    if (googleNext && googleNext <= Date.now()) {
      const found = await checkGoogle(this.env, user, !(await this.ctx.storage.get("mailWatched")));
      if (found.mailChecked) await this.ctx.storage.put("mailWatched", true);
      if (found.next) await this.ctx.storage.put("googleNext", found.next); else await this.ctx.storage.delete("googleNext");
      alerts.push(...found.alerts);
    }
    for (const a of gather(await unsaid(this.env, user.id, alerts))) await this.notify(user, a);
    if (alerts.length) await this.env.DB.prepare("DELETE FROM alerts_sent WHERE user_id = ? AND created_at < ?").bind(user.id, Date.now() - 60 * 86400_000).run();
  }

  private async fireRoutines(user: User) {
    const { results: due } = await this.env.DB.prepare("UPDATE routines SET next_at = NULL WHERE user_id = ? AND enabled = 1 AND next_at <= ? RETURNING id").bind(user.id, Date.now()).all<{ id: string }>();
    for (const { id } of due) {
      if (await claudeKey(this.env)) await this.runRoutine(user.id, id);
      else await this.env.DB.prepare("UPDATE routines SET last_run_at = ?, last_result = 'skipped: no Claude key' WHERE id = ?").bind(Date.now(), id).run();
    }
  }

  /** Runs lost to a restart are reported rather than left hanging. */
  private async recoverRuns(user: User) {
    const live = new Set([...this.runs.values()].map((r) => r.id));
    const { results: running } = await this.env.DB.prepare("SELECT id, conversation_id FROM runs WHERE user_id = ? AND status = 'running'").bind(user.id).all<{ id: string; conversation_id: string }>();
    for (const run of running.filter((r) => !live.has(r.id))) {
      await this.env.DB.prepare("UPDATE runs SET status = 'interrupted', finished_at = ? WHERE id = ?").bind(Date.now(), run.id).run();
      await this.env.DB.prepare("UPDATE routines SET last_result = 'interrupted' WHERE conversation_id = ? AND last_result = 'running'").bind(run.conversation_id).run();
      await this.addMessage(user.id, run.conversation_id, "assistant", "error", "I was interrupted before I could finish. Some steps may have completed; the activity log in Settings has the record. Please ask me again.");
      this.broadcast({ type: "run.finished", runId: run.id, conversationId: run.conversation_id, status: "interrupted" });
    }
  }
}
