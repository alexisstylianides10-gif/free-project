import { z } from "zod";
import { cloudLink, continueJob, getJob, listJobs, messageCloud, startJob, stopJob, undoJob } from "../code";
import { command, listComputers } from "../computers";
import { awaitingReply, createDraft, readAttachment, readThread, relabel, searchEmails, sendEmail, threadTitle, unanswered } from "../google/gmail";
import { createEvent, deleteEvent, getEvent, listEvents, searchContacts, updateEvent } from "../google/calendar";
import { fromBase64 } from "../lib/crypto";
import { clock } from "../lib/db";
import { readFile } from "../lib/files";
import { PHONE_APPS, phoneLink, type PhoneApp } from "../phone";
import { createRoutine, getRoutine, listRoutines, updateRoutine } from "../routines";
import { localToUtc, utcToLocal } from "../lib/time";
import { MEMORY_CATEGORIES, PRIORITIES, TASK_STATUSES, VOICE_ABOUT, VOICES, type Routine, type Settings, type Status } from "../shared";
import * as store from "./store";
import { tool, ToolError, type Tool, type ToolContext } from "./tool";

const local = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/).describe("Local date-time in the user's time zone, YYYY-MM-DDTHH:MM");
const toUtc = (value: string, ctx: ToolContext) => localToUtc(value, ctx.user.settings.timezone);
const when = (value: string, ctx: ToolContext) => new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeStyle: "short", timeZone: ctx.user.settings.timezone }).format(toUtc(value, ctx));
/** Shows task times to the model in the user's own time zone. */
const localTask = <T extends { dueAt: number | null }>(t: T, ctx: ToolContext) => ({ ...t, dueAt: t.dueAt && utcToLocal(t.dueAt, ctx.user.settings.timezone) });

/** For addresses JARVIS opens or offers. */
const website = z.url({ protocol: /^https?$/ }).max(2000);
const alertPhone = z.boolean().default(false).describe("True only when the user is at a computer or asks for it on their phone: it is then also sent to the phone as an alert");
const offered = (ctx: ToolContext, truth: string) => ({ status: ctx.opensItself ? `It opens on the phone by itself as soon as you have spoken, so don't mention a button. ${truth}` : `A button is on screen. Ask the user to tap it, and don't say you are opening, calling or sending. ${truth}` });
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const dayNumbers = (days: readonly (typeof DAY_NAMES)[number][]) => days.map((d) => DAY_NAMES.indexOf(d));
const timing = { time: clock.describe("Local time, HH:MM"), days: z.array(z.enum(DAY_NAMES)).min(1).max(7) };
const showRoutine = (r: Routine, ctx: ToolContext) => ({
  id: r.id, name: r.name, kind: r.kind, instructions: r.prompt, time: r.time, days: r.days.map((d) => DAY_NAMES[d]), enabled: r.enabled,
  next: r.nextAt && r.enabled ? utcToLocal(r.nextAt, ctx.user.settings.timezone) : null, lastRun: r.lastRunAt && utcToLocal(r.lastRunAt, ctx.user.settings.timezone), lastResult: r.lastResult,
});

const onComputer = { computer: z.string().max(60).optional().describe("Computer name. Leave out when only one is on") };
const path = z.string().min(1).max(500).describe("Full path, as returned by search_computer_files, inside a folder the user has allowed");
const computerLine = (name?: string) => ({ label: "Computer", value: name ?? "The one that is on" });

const outgoing = z.object({
  to: z.array(z.email()).min(1).max(20), cc: z.array(z.email()).max(20).optional(),
  subject: z.string().min(1).max(300), body: z.string().min(1).max(20_000).describe("Plain text"),
  replyToThreadId: z.string().optional().describe("Set when replying, so the message joins the existing thread"),
});

const eventFields = {
  title: z.string().min(1).max(300), start: local, end: local, location: z.string().max(300).optional(),
  description: z.string().max(4000).optional(), attendees: z.array(z.email()).max(50).optional(),
};

export const TOOLS: Tool[] = [
  // ── Email ───────────────────────────────────────────────
  tool({
    name: "search_emails", area: "gmail", level: 1, requires: "gmail", untrusted: true, label: "Searching your email",
    description: "Search Gmail using Gmail search syntax (is:unread, from:, subject:, has:attachment, newer_than:7d). Returns the exact inbox unread count plus matching emails with attachment names. Use 'in:inbox is:unread' to check email.",
    schema: z.object({ query: z.string().max(300), max: z.int().min(1).max(20).default(12) }),
    run: (a, { env, user }) => searchEmails(env, user.id, a.query, a.max),
  }),
  tool({
    name: "read_email_thread", area: "gmail", level: 1, requires: "gmail", untrusted: true, label: "Reading an email thread",
    description: "Read the full text of an email thread by threadId. Each message lists its attachments by name.",
    schema: z.object({ threadId: z.string() }),
    run: (a, { env, user }) => readThread(env, user.id, a.threadId),
  }),
  tool({
    name: "read_email_attachment", area: "gmail", level: 1, requires: "gmail", untrusted: true, label: "Reading an attachment",
    description: "Read an email attachment: PDF, picture, Word, Excel, PowerPoint or text. Find attachments with search_emails (has:attachment), which returns messageId and attachment names.",
    schema: z.object({ messageId: z.string(), name: z.string().max(300) }),
    run: (a, { env, user }) => readAttachment(env, user.id, a.messageId, a.name),
  }),
  tool({
    name: "find_emails_awaiting_reply", area: "gmail", level: 1, requires: "gmail", untrusted: true, label: "Looking for replies you're owed",
    description: "Find email the user sent two or more days ago that nobody has answered, to suggest follow-ups.",
    schema: z.object({ days: z.int().min(3).max(60).default(14) }),
    run: (a, { env, user }) => awaitingReply(env, user.id, a.days),
  }),
  tool({
    name: "organise_emails", area: "gmail", level: 2, requires: "gmail", label: "Organising your email",
    description: "Categorise email threads with Gmail labels (created if missing), mark them read, or archive them out of the inbox. Marking read and archiving are held for approval.",
    schema: z.object({ threadIds: z.array(z.string()).min(1).max(25), addLabels: z.array(z.string().trim().min(1).max(60)).max(5).default([]), markRead: z.boolean().default(false), archive: z.boolean().default(false) })
      .refine((a) => a.addLabels.length || a.markRead || a.archive, "Say what to change"),
    // Labels hide nothing. Archiving and marking read could bury a warning, which a malicious email might ask for.
    async confirm(a, { env, user }) {
      if (!a.markRead && !a.archive) return null;
      const titles = await Promise.all(a.threadIds.map((id) => threadTitle(env, user.id, id)));
      return { title: a.archive ? "Archive these emails?" : "Mark these emails as read?", details: [{ label: "Emails", value: titles.join("\n") },
        ...(a.archive && a.markRead ? [{ label: "Also", value: "Mark as read" }] : []), ...(a.addLabels.length ? [{ label: "Labels", value: a.addLabels.join(", ") }] : [])] };
    },
    run: (a, { env, user }) => relabel(env, user.id, a.threadIds, a.addLabels, [...(a.markRead ? ["UNREAD"] : []), ...(a.archive ? ["INBOX"] : [])]),
  }),
  tool({
    name: "find_unanswered_emails", area: "gmail", level: 1, requires: "gmail", untrusted: true, label: "Looking for unanswered email",
    description: "Find recent inbox threads the user has not replied to.",
    schema: z.object({ days: z.int().min(1).max(60).default(7) }),
    run: (a, { env, user }) => unanswered(env, user.id, a.days),
  }),
  tool({
    name: "create_email_draft", area: "gmail", level: 2, requires: "gmail", label: "Drafting an email",
    description: "Save a draft in Gmail. This does not send it.",
    schema: outgoing, run: (a, { env, user }) => createDraft(env, user.id, a),
  }),
  tool({
    name: "send_email", area: "gmail", level: 3, requires: "gmail", label: "Sending an email",
    description: "Send an email from the user's Gmail account. Always held for the user's approval.",
    schema: outgoing,
    confirm: (a) => ({ title: "Send this email?", details: [
      { label: "To", value: a.to.join(", ") }, ...(a.cc?.length ? [{ label: "Cc", value: a.cc.join(", ") }] : []), { label: "Subject", value: a.subject }, { label: "Message", value: a.body }] }),
    run: (a, { env, user }) => sendEmail(env, user.id, a),
  }),

  // ── Calendar ────────────────────────────────────────────
  tool({
    name: "list_events", area: "calendar", level: 1, requires: "calendar", untrusted: true, label: "Checking your calendar",
    description: "List events on the user's primary Google Calendar between two times, optionally filtered by text. Overlaps are reported in conflictsWith.",
    schema: z.object({ from: local, to: local, query: z.string().max(200).optional() }),
    run: (a, ctx) => listEvents(ctx.env, ctx.user.id, toUtc(a.from, ctx), toUtc(a.to, ctx), a.query),
  }),
  tool({
    name: "create_event", area: "calendar", level: 3, requires: "calendar", label: "Creating a calendar event",
    description: "Create a calendar event. Held for approval if it invites other people. Reports any conflicts.",
    schema: z.object(eventFields),
    confirm: (a, ctx) => a.attendees?.length || ctx.tainted ? { title: a.attendees?.length ? "Create event and invite people?" : "Create this event?", details: [
      { label: "Event", value: a.title }, { label: "Starts", value: when(a.start, ctx) }, { label: "Ends", value: when(a.end, ctx) },
      ...(a.location ? [{ label: "Where", value: a.location }] : []), ...(a.attendees?.length ? [{ label: "Invites", value: a.attendees.join(", ") }] : []),
      ...(a.description ? [{ label: "Notes", value: a.description }] : [])] } : null,
    async run(a, ctx) {
      const [from, to] = [toUtc(a.start, ctx), toUtc(a.end, ctx)];
      if (to <= from) throw new ToolError("The event must end after it starts");
      const clashes = (await listEvents(ctx.env, ctx.user.id, from, to)).filter((e) => !e.allDay).map((e) => e.title);
      return { ...(await createEvent(ctx.env, ctx.user.id, a, ctx.user.settings.timezone)), conflictsWith: clashes };
    },
  }),
  tool({
    name: "update_event", area: "calendar", level: 3, requires: "calendar", label: "Changing a calendar event",
    description: "Reschedule or edit an event by id. To move an event give both start and end. Always held for approval.",
    schema: z.object({ id: z.string(), title: eventFields.title.optional(), start: local.optional(), end: local.optional(), location: eventFields.location, description: eventFields.description })
      .refine((a) => Boolean(a.start) === Boolean(a.end), "Give both start and end when moving an event"),
    async confirm(a, ctx) {
      const e = await getEvent(ctx.env, ctx.user.id, a.id);
      return { title: "Change this event?", details: [
        { label: "Event", value: e.title }, ...(a.title ? [{ label: "New title", value: a.title }] : []),
        ...(a.start && a.end ? [{ label: "New time", value: `${when(a.start, ctx)} to ${when(a.end, ctx)}` }] : []),
        ...(a.location ? [{ label: "New location", value: a.location }] : []), ...(a.description ? [{ label: "New notes", value: a.description }] : []),
        ...(e.attendees.length ? [{ label: "Google will notify", value: e.attendees.join(", ") }] : [])] };
    },
    run: ({ id, ...a }, ctx) => updateEvent(ctx.env, ctx.user.id, id, a, ctx.user.settings.timezone),
  }),
  tool({
    name: "cancel_event", area: "calendar", level: 3, requires: "calendar", label: "Cancelling a calendar event",
    description: "Delete a calendar event by id. Always held for approval.",
    schema: z.object({ id: z.string() }),
    async confirm(a, ctx) {
      const e = await getEvent(ctx.env, ctx.user.id, a.id);
      return { title: "Cancel this event?", details: [{ label: "Event", value: e.title }, { label: "Starts", value: e.start }, ...(e.attendees.length ? [{ label: "Google will notify", value: e.attendees.join(", ") }] : [])] };
    },
    async run(a, { env, user }) { await deleteEvent(env, user.id, a.id); return { cancelled: true }; },
  }),

  // ── Contacts and calls ──────────────────────────────────
  tool({
    name: "search_contacts", area: "contacts", level: 1, requires: "contacts", untrusted: true, label: "Looking up contacts",
    description: "Find people in the user's Google Contacts by name, email or number.",
    schema: z.object({ query: z.string().min(1).max(100) }),
    run: (a, { env, user }) => searchContacts(env, user.id, a.query),
  }),
  tool({
    name: "prepare_call", area: "contacts", level: 2, label: "Preparing a call",
    description: "Set up a phone call for the user, who starts it with one tap. Look the number up in contacts or memory first; if several match, ask which. If you don't have the number, ask for it and remember it.",
    schema: z.object({ name: z.string().max(100), number: z.string().regex(/^\+?[\d\s().-]{3,25}$/), alert: alertPhone }),
    async run(a, ctx) { ctx.offer({ type: "call", name: a.name, number: a.number.replace(/[^\d+]/g, ""), alert: a.alert }); return offered(ctx, "The call has not been placed."); },
  }),
  tool({
    name: "use_phone", area: "contacts", level: 2, label: "Setting that up on your phone",
    description: "Do something on the user's iPhone, which they start with one tap: open an app; write a text or WhatsApp message (they press send); start a FaceTime call; get directions; run one of their own Shortcuts by name, which is how to reach things such as alarms, timers, lights, focus modes, or apps not on the list.",
    schema: z.object({ request: z.discriminatedUnion("do", [
      z.object({ do: z.literal("open_app"), app: z.enum(Object.keys(PHONE_APPS) as [PhoneApp, ...PhoneApp[]]) }),
      z.object({ do: z.literal("message"), name: z.string().max(100), to: z.string().regex(/^\+?[\d\s().-]{3,25}$/).describe("Phone number; for WhatsApp with the country code"), text: z.string().max(2000), with: z.enum(["Messages", "WhatsApp"]).default("Messages") }),
      z.object({ do: z.literal("facetime"), name: z.string().max(100), to: z.union([z.email(), z.string().regex(/^\+?[\d\s().-]{3,25}$/)]).describe("Phone number or Apple account email"), audio: z.boolean().default(false).describe("True for sound only") }),
      z.object({ do: z.literal("directions"), destination: z.string().min(1).max(300) }),
      z.object({ do: z.literal("shortcut"), shortcut: z.string().min(1).max(100).describe("Its exact name in the Shortcuts app"), input: z.string().max(1000).optional() }),
    ]), alert: alertPhone }),
    async run({ request, alert }, ctx) {
      // An app, a route or an unsent message does no harm by opening. Calls and shortcuts take effect, so they wait for a tap.
      const auto = !ctx.tainted && !alert && ["open_app", "directions", "message"].includes(request.do);
      ctx.offer({ type: "phone", ...phoneLink(request), alert, ...(auto && { auto }) });
      if (!auto || ctx.opensItself) return offered(ctx, "Nothing has been opened, sent or started, and you will not hear whether it worked.");
      return { status: `If the user is on their iPhone it tries to open by itself once you stop speaking; there is also a button. Say it's on its way, and to tap the button if nothing happens. You will not hear whether it worked.${request.do === "message" ? " The message is written but not sent: the user presses send." : ""}` };
    },
  }),

  // ── Tasks, projects, reminders ──────────────────────────
  tool({
    name: "list_tasks", area: "tasks", level: 1, label: "Reviewing your tasks", description: "List tasks, optionally by status or project id.",
    schema: z.object({ status: z.enum(TASK_STATUSES).optional(), projectId: z.string().optional() }),
    run: async (a, ctx) => (await store.listTasks(ctx.env, ctx.user.id, a.status, a.projectId)).map((t) => localTask(t, ctx)),
  }),
  tool({
    name: "create_task", area: "tasks", level: 2, label: "Adding a task", description: "Add a task to the user's task list.",
    schema: z.object({ title: z.string().min(1).max(300), description: z.string().max(4000).optional(), priority: z.enum(PRIORITIES).optional(), due: local.optional(), projectId: z.string().optional() }),
    run: async ({ due, ...a }, ctx) => localTask(await store.createTask(ctx.env, ctx.user.id, { ...a, dueAt: due ? toUtc(due, ctx) : null }, "jarvis"), ctx),
  }),
  tool({
    name: "update_task", area: "tasks", level: 2, label: "Updating a task", description: "Change a task, or add a progress note to its history. Use due: null to remove the due date.",
    schema: z.object({ id: z.string(), title: z.string().min(1).max(300).optional(), description: z.string().max(4000).optional(), status: z.enum(TASK_STATUSES).optional(), priority: z.enum(PRIORITIES).optional(), due: local.nullable().optional(), projectId: z.string().nullable().optional(), note: z.string().max(1000).optional() }),
    run: async ({ id, due, note, ...a }, ctx) => localTask(await store.updateTask(ctx.env, ctx.user.id, id, { ...a, dueAt: due == null ? due : toUtc(due, ctx) }, "jarvis", note), ctx),
  }),
  tool({
    name: "delete_task", area: "tasks", level: 3, label: "Deleting a task", description: "Permanently delete a task. Prefer marking it done. Always held for approval.",
    schema: z.object({ id: z.string() }),
    confirm: async (a, ctx) => ({ title: "Delete this task?", details: [{ label: "Task", value: (await store.getTask(ctx.env, ctx.user.id, a.id)).title }] }),
    async run(a, { env, user }) { await store.remove(env, user.id, "tasks", a.id); return { deleted: true }; },
  }),
  tool({ name: "list_projects", area: "tasks", level: 1, label: "Reviewing your projects", description: "List the user's projects.", schema: z.object({}), run: async (_, ctx) => (await store.listProjects(ctx.env, ctx.user.id)).map((p) => localTask(p, ctx)) }),
  tool({
    name: "create_project", area: "tasks", level: 2, label: "Creating a project", description: "Create a project that tasks can belong to.",
    schema: z.object({ name: z.string().min(1).max(120), description: z.string().max(2000).default(""), deadline: local.optional() }),
    run: (a, ctx) => store.createProject(ctx.env, ctx.user.id, a.name, a.description, a.deadline ? toUtc(a.deadline, ctx) : null),
  }),
  tool({
    name: "update_project", area: "tasks", level: 2, label: "Updating a project", description: "Rename a project, or change its description, status or deadline. Use deadline: null to remove it.",
    schema: z.object({ id: z.string(), name: z.string().min(1).max(120).optional(), description: z.string().max(2000).optional(), status: z.enum(["active", "paused", "done"]).optional(), deadline: local.nullable().optional() }),
    async run({ id, deadline, ...a }, ctx) { await store.updateProject(ctx.env, ctx.user.id, id, { ...a, dueAt: deadline == null ? deadline : toUtc(deadline, ctx) }); return { updated: true }; },
  }),
  tool({
    name: "create_reminder", area: "tasks", level: 2, label: "Setting a reminder", description: "Remind the user of something at a given time.",
    schema: z.object({ text: z.string().min(1).max(500), at: local }),
    async run(a, ctx) { const r = await store.createReminder(ctx.env, ctx.user.id, a.text, toUtc(a.at, ctx)); return { id: r.id, text: r.text, at: a.at, note: "It appears in JARVIS, and as an alert on devices where the user has switched alerts on." }; },
  }),
  tool({
    name: "list_reminders", area: "tasks", level: 1, label: "Checking reminders", description: "List pending and recent reminders.", schema: z.object({}),
    run: async (_, ctx) => (await store.listReminders(ctx.env, ctx.user.id)).map((r) => ({ ...r, dueAt: utcToLocal(r.dueAt, ctx.user.settings.timezone) })),
  }),
  tool({
    name: "cancel_reminder", area: "tasks", level: 2, label: "Cancelling a reminder", description: "Cancel a pending reminder by id.", schema: z.object({ id: z.string() }),
    async run(a, { env, user }) { await store.cancelReminder(env, user.id, a.id); return { cancelled: true }; },
  }),

  // ── Memory ──────────────────────────────────────────────
  tool({
    name: "remember", area: "memory", level: 2, label: "Committing that to memory",
    description: "Save a durable fact about the user: preferences, people, projects, decisions, standing instructions. One fact per call, written so it makes sense on its own. Never save credentials.",
    schema: z.object({ category: z.enum(MEMORY_CATEGORIES), content: z.string().min(3).max(1000) }),
    // Stops an email or web page from planting instructions that would persist into later conversations.
    confirm: (a, ctx) => ctx.tainted ? { title: "Remember this?", details: [{ label: "Memory", value: a.content }] } : null,
    run: (a, { env, user }) => store.saveMemory(env, user.id, a.category, a.content, "jarvis"),
  }),
  tool({
    name: "search_memory", area: "memory", level: 1, label: "Searching memory", description: "Search saved memories by keywords.",
    schema: z.object({ query: z.string().min(1).max(200) }), run: (a, { env, user }) => store.searchMemories(env, user.id, a.query, 20),
  }),
  tool({
    name: "forget", area: "memory", level: 3, label: "Removing a memory", description: "Delete a saved memory by id. Always held for approval.",
    schema: z.object({ id: z.string() }),
    async confirm(a, { env, user }) {
      const m = (await store.listMemories(env, user.id)).find((x) => x.id === a.id);
      if (!m) throw new ToolError("No memory with that id");
      return { title: "Forget this?", details: [{ label: "Memory", value: m.content }] };
    },
    async run(a, { env, user }) { await store.remove(env, user.id, "memories", a.id); return { forgotten: true }; },
  }),
  tool({
    name: "search_conversations", area: "memory", level: 1, label: "Recalling earlier conversations", description: "Search everything said in earlier conversations by keywords.",
    schema: z.object({ query: z.string().min(1).max(200) }), run: (a, { env, user }) => store.searchConversations(env, user.id, a.query),
  }),

  // ── Research and navigation ─────────────────────────────
  tool({
    name: "save_report", area: "research", level: 2, label: "Saving a report",
    description: "Save a finished research report or comparison to the Research page, in Markdown. Cite sources inline as links. The pages you cited are attached automatically. State clearly what is verified and what is assumption.",
    schema: z.object({ title: z.string().min(1).max(200), content: z.string().min(50).max(60_000) }),
    async run(a, { env, user, citations }) {
      const id = crypto.randomUUID();
      const inline = [...a.content.matchAll(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g)].map((m) => ({ title: m[1]!, url: m[2]! }));
      const sources = [...new Map([...inline, ...citations].map((s) => [s.url, s])).values()];
      await env.DB.prepare("INSERT INTO reports (id, user_id, title, content, sources, created_at) VALUES (?,?,?,?,?,?)").bind(id, user.id, a.title, a.content, JSON.stringify(sources), Date.now()).run();
      return { id, saved: true, sources: sources.length };
    },
  }),
  tool({
    name: "open_page", area: "tasks", level: 1, label: "Opening a page", description: "Offer a button that opens a section of the JARVIS dashboard.",
    schema: z.object({ page: z.enum(["home", "emails", "calendar", "contacts", "tasks", "projects", "research", "memory", "automation", "devices", "settings"]) }),
    async run(a, ctx) { ctx.offer({ type: "navigate", path: a.page === "home" ? "/" : a.page === "automation" ? "/reminders" : `/${a.page}`, label: a.page[0]!.toUpperCase() + a.page.slice(1) }); return { status: "Button shown" }; },
  }),
  tool({
    name: "change_voice", area: "tasks", level: 1, label: "Changing my voice",
    description: `Change how you sound: your voice, how fast you talk, or both. Voices: ${VOICES.map((v) => `${v} (${VOICE_ABOUT[v]})`).join("; ")}. If the user only dislikes the present one, pick a clearly different one and offer to try another.`,
    schema: z.object({ voice: z.enum(VOICES).optional(), speed: z.number().min(0.8).max(1.5).optional().describe("1 is natural; now and then the user says faster or slower: move by about 0.15") }),
    async run(a, ctx) {
      const { voice, speed } = { ...ctx.user.settings, ...a };
      await ctx.env.DB.prepare("UPDATE users SET settings = json_set(settings, '$.voice', ?, '$.speed', ?) WHERE id = ?").bind(voice, speed, ctx.user.id).run();
      await ctx.env.HUB.getByName(ctx.user.id).broadcast({ type: "changed", what: "settings" });
      return { voice, about: VOICE_ABOUT[voice], speed, note: "What you say next is in this voice." };
    },
  }),
  tool({
    name: "offer_website", area: "tasks", level: 1, label: "Finding that website",
    description: "Offer a button that opens a website on the device the user is holding, such as \"my business dashboard\" when its address is in memory. If you don't know the address, ask for it and remember it.",
    schema: z.object({ url: website, label: z.string().min(1).max(60) }),
    async run(a, ctx) { ctx.offer({ type: "link", url: a.url, label: a.label }); return { status: "Button shown" }; },
  }),

  // ── Automation ──────────────────────────────────────────
  tool({
    name: "list_routines", area: "automation", level: 1, label: "Checking your routines", description: "List the routines JARVIS runs by itself on a schedule.", schema: z.object({}),
    run: async (_, ctx) => (await listRoutines(ctx.env, ctx.user.id)).map((r) => showRoutine(r, ctx)),
  }),
  tool({
    name: "create_routine", area: "automation", level: 2, label: "Setting up a routine",
    description: "Set up something you will do by yourself on chosen days, then alert the user with the result. Use kind \"watch\" to monitor a topic on the web and alert only when something meaningful is new; \"briefing\" for a summary of the day; \"custom\" for any other instructions. For a one-off nudge use create_reminder.",
    schema: z.object({ name: z.string().min(1).max(80), kind: z.enum(["watch", "briefing", "custom"]), instructions: z.string().min(3).max(2000).describe("Complete instructions, written so they make sense without this conversation"), ...timing }),
    // A routine outlives this conversation, so text from an email or web page must not be able to plant one.
    confirm: (a, ctx) => ctx.tainted ? { title: "Set up this routine?", details: [{ label: "Name", value: a.name }, { label: "When", value: `${a.time}, ${a.days.join(", ")}` }, { label: "Instructions", value: a.instructions }] } : null,
    run: async (a, ctx) => showRoutine(await createRoutine(ctx.env, ctx.user.id, { name: a.name, kind: a.kind, prompt: a.instructions, time: a.time, days: dayNumbers(a.days) }), ctx),
  }),
  tool({
    name: "update_routine", area: "automation", level: 2, label: "Changing a routine", description: "Change a routine's name, instructions, time or days, or switch it on or off.",
    schema: z.object({ id: z.string(), name: z.string().min(1).max(80).optional(), instructions: z.string().min(3).max(2000).optional(), time: timing.time.optional(), days: timing.days.optional(), enabled: z.boolean().optional() }),
    async confirm(a, ctx) {
      if (!ctx.tainted) return null;
      const r = await getRoutine(ctx.env, ctx.user.id, a.id);
      return { title: "Change this routine?", details: [{ label: "Routine", value: r.name }, ...Object.entries(a).filter(([k, v]) => k !== "id" && v !== undefined).map(([k, v]) => ({ label: `New ${k}`, value: String(v) }))] };
    },
    run: async ({ id, instructions, days, ...a }, ctx) => showRoutine(await updateRoutine(ctx.env, ctx.user.id, id, { ...a, prompt: instructions, days: days && dayNumbers(days) }), ctx),
  }),
  tool({
    name: "delete_routine", area: "automation", level: 3, label: "Deleting a routine", description: "Delete a routine. Prefer switching it off. Always held for approval.", schema: z.object({ id: z.string() }),
    confirm: async (a, ctx) => ({ title: "Delete this routine?", details: [{ label: "Routine", value: (await getRoutine(ctx.env, ctx.user.id, a.id)).name }] }),
    async run(a, { env, user }) { await store.remove(env, user.id, "routines", a.id); return { deleted: true }; },
  }),

  // ── The user's computers ────────────────────────────────
  tool({
    name: "list_computers", area: "computer", level: 1, private: true, label: "Checking your computers",
    description: "List the user's paired computers, whether each is on, and the folders, apps and workflows it lets you use.", schema: z.object({}),
    run: async (_, { env, user }) => (await listComputers(env, user.id)).map(({ name, online, abilities }) => ({ name, online, ...abilities })),
  }),
  tool({
    name: "open_on_computer", area: "computer", level: 2, label: "Opening it on your computer",
    description: "Open an allowed app, a website, a document or a folder on the user's computer. An app can be given a folder, for example to open a project in a code editor. Give exactly one of app, website or path.",
    schema: z.object({ ...onComputer, app: z.string().max(60).optional().describe("App name exactly as listed by list_computers"), folder: path.optional().describe("With app: the folder to open in it"), website: website.optional(), path: path.optional() })
      .refine((a) => [a.app, a.website, a.path].filter(Boolean).length === 1, "Give exactly one of app, website or path"),
    // An address can carry data out, so one chosen after reading other people's text is shown to the user first.
    confirm: (a, ctx) => a.website && ctx.tainted ? { title: "Open this website on your computer?", details: [{ label: "Address", value: a.website }, computerLine(a.computer)] } : null,
    run: ({ computer, ...a }, { env, user }) => command(env, user.id, computer, "open", a),
  }),
  tool({
    name: "search_computer_files", area: "computer", level: 1, untrusted: true, private: true, label: "Searching your computer",
    description: "Find files and folders by name in the folders the user has allowed. Every word must appear in the name; * lists everything. Set inside to look in one folder. Returns paths, sizes and dates.",
    schema: z.object({ ...onComputer, words: z.string().min(1).max(200), inside: path.optional(), subfolders: z.boolean().default(true) }),
    run: ({ computer, ...a }, { env, user }) => command(env, user.id, computer, "search", a),
  }),
  tool({
    name: "read_computer_file", area: "computer", level: 1, untrusted: true, private: true, label: "Reading a file on your computer",
    description: "Read a file on the user's computer: text, code, PDF, picture, Word, Excel or PowerPoint.",
    schema: z.object({ ...onComputer, path }),
    async run({ computer, ...a }, { env, user }) { const f = await command<{ name: string; data: string }>(env, user.id, computer, "read", a); return readFile(f.name, fromBase64(f.data)); },
  }),
  tool({
    name: "organise_computer_files", area: "computer", level: 3, label: "Organising files on your computer",
    description: "Move or rename files and folders within the allowed folders. Missing destination folders are created and nothing is ever overwritten. Put all the moves in one call. Always held for approval.",
    schema: z.object({ ...onComputer, moves: z.array(z.object({ from: path, to: path.describe("Full new path including the file name") })).min(1).max(100) }),
    confirm: (a) => ({ title: a.moves.length === 1 ? "Move this file?" : `Move these ${a.moves.length} files?`, details: [{ label: "Moves", value: a.moves.map((m) => `${m.from}\n   to ${m.to}`).join("\n") }, computerLine(a.computer)] }),
    run: ({ computer, ...a }, { env, user }) => command(env, user.id, computer, "move", a),
  }),
  tool({
    name: "delete_computer_files", area: "computer", level: 3, label: "Moving files to the Recycle Bin",
    description: "Move files or folders to the Recycle Bin. Always held for approval.",
    schema: z.object({ ...onComputer, paths: z.array(path).min(1).max(50) }),
    confirm: (a) => ({ title: "Move to the Recycle Bin?", details: [{ label: "Files", value: a.paths.join("\n") }, computerLine(a.computer)] }),
    run: ({ computer, ...a }, { env, user }) => command(env, user.id, computer, "recycle", a),
  }),
  tool({
    name: "write_computer_file", area: "computer", level: 3, label: "Writing a file on your computer",
    description: "Create or replace a text or code file in an allowed folder. A replaced file goes to the Recycle Bin. Programs and Windows scripts such as .exe, .bat and .ps1 are refused. Always held for approval.",
    schema: z.object({ ...onComputer, path, content: z.string().max(200_000), replace: z.boolean().default(false).describe("True to replace a file that already exists") }),
    confirm: (a) => ({ title: a.replace ? "Replace this file?" : "Create this file?", details: [{ label: "File", value: a.path }, computerLine(a.computer), { label: "Contents", value: a.content }] }),
    run: ({ computer, ...a }, { env, user }) => command(env, user.id, computer, "write", a),
  }),
  tool({
    name: "run_computer_workflow", area: "computer", level: 3, untrusted: true, private: true, label: "Running a workflow on your computer",
    description: "Run one of the workflows the user has set up on their computer, such as starting a development server or running tests. You cannot define or change workflows. Always held for approval.",
    schema: z.object({ ...onComputer, workflow: z.string().max(60) }),
    confirm: (a) => ({ title: "Run this workflow?", details: [{ label: "Workflow", value: a.workflow }, computerLine(a.computer)] }),
    run: ({ computer, ...a }, { env, user }) => command(env, user.id, computer, "workflow", a, 150_000),
  }),

  // ── Coding ──────────────────────────────────────────────
  tool({
    name: "start_coding", area: "computer", level: 3, label: "Handing it to Claude Code",
    description: "Have Claude Code build or change software in a project on the user's computer: websites, apps, scripts, fixes, tests. It works by itself for minutes and the user is alerted when it is done or needs an OK, so say it has started, not that it is finished. Write the task as a complete brief, with everything the user said and what you know that matters. To go on with an earlier job, give its id in job. Projects are listed by list_computers under code.",
    schema: z.object({ ...onComputer, project: z.string().min(1).max(1000).optional().describe("Name or path of the project, or a short name for a new one"), fresh: z.boolean().default(false).describe("True to make a new project"), job: z.uuid().optional().describe("Go on with this job, instead of project"), task: z.string().min(3).max(20_000) })
      .refine((a) => Boolean(a.project) !== Boolean(a.job), "Give either project or job"),
    // Other people's text must not be able to set code running.
    confirm: (a, ctx) => ctx.tainted ? { title: "Have Claude Code do this?", details: [{ label: "Task", value: a.task }, { label: "Project", value: a.project ?? "The same project as before" }, computerLine(a.computer)] } : null,
    async run(a, { env, user, conversationId, offer }) {
      if (a.job && (await getJob(env, user.id, a.job)).kind === "cloud") throw new ToolError("That is a session on claude.ai. Use message_claude_session.");
      const job = a.job ? await continueJob(env, user, a.job, a.task) : await startJob(env, user, { computer: a.computer, project: a.project!, fresh: a.fresh, task: a.task, conversationId });
      offer({ type: "navigate", path: `/code?job=${job.id}`, label: "Code" });
      return { job: job.id, project: job.project, status: "Started, not finished" };
    },
  }),
  tool({
    name: "check_coding", area: "computer", level: 1, untrusted: true, private: true, label: "Checking on the code",
    description: "How coding jobs are going. Without job, lists recent ones; with it, says what Claude Code did and answered lately.",
    schema: z.object({ job: z.uuid().optional() }),
    async run(a, { env, user }) {
      if (!a.job) return (await listJobs(env, user.id)).slice(0, 15).map(({ id, project, title, status, cost, updatedAt }) => ({ job: id, project, title, status, costUsd: cost, updated: new Date(updatedAt).toISOString() }));
      const { events, status, project, title } = await getJob(env, user.id, a.job);
      return { project, title, status, latest: events.slice(-25).map((e) => ({ kind: e.kind, text: e.text.slice(0, 1500) })) };
    },
  }),
  tool({
    name: "stop_coding", area: "computer", level: 2, label: "Stopping Claude Code", description: "Stop a coding job that is running. What it has already changed stays, and can be undone.",
    schema: z.object({ job: z.uuid() }), run: (a, { env, user }) => stopJob(env, user.id, a.job),
  }),
  tool({
    name: "undo_coding", area: "computer", level: 3, label: "Undoing the changes", description: "Take back the changes the last message of a coding job led to. Always held for approval.",
    schema: z.object({ job: z.uuid() }),
    async confirm(a, { env, user }) { const j = await getJob(env, user.id, a.job); return { title: "Undo Claude's last changes?", details: [{ label: "Job", value: j.title }, { label: "Project", value: j.project }] }; },
    run: (a, { env, user }) => undoJob(env, user.id, a.job),
  }),
  tool({
    name: "message_claude_session", area: "computer", level: 3, label: "Writing to your Claude session",
    description: "Leave a message in one of the user's own Claude Code sessions on claude.ai, for example the one that builds JARVIS. The answer appears in that session, not here: you can't read it. Sessions used before are listed by check_coding with their link as the project; for another, ask for its link. Always held for approval.",
    schema: z.object({ session: cloudLink, text: z.string().min(1).max(20_000) }),
    confirm: (a) => ({ title: "Send this to your Claude session?", details: [{ label: "Message", value: a.text }, { label: "Session", value: a.session }] }),
    async run(a, { env, user }) { await messageCloud(env, user, a.session, a.text); return { delivered: true, note: "The answer will appear in that session." }; },
  }),
];

const byName = new Map(TOOLS.map((t) => [t.name, t]));
export const findTool = (name: string) => byName.get(name);

/** The single permission rule. Applied when offering tools, when running them, and again when an approval is executed. */
export function permitted(t: Tool, settings: Settings, services: Status["google"]["services"]): boolean {
  return t.level <= settings.permissions[t.area] && (!t.requires || services.includes(t.requires));
}
