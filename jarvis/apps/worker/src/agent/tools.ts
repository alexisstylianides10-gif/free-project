import { z } from "zod";
import { createDraft, readThread, searchEmails, sendEmail, unanswered } from "../google/gmail";
import { createEvent, deleteEvent, getEvent, listEvents, searchContacts, updateEvent } from "../google/calendar";
import { localToUtc, utcToLocal } from "../lib/time";
import { MEMORY_CATEGORIES, PRIORITIES, TASK_STATUSES, type Settings, type Status } from "../shared";
import * as store from "./store";
import { tool, ToolError, type Tool, type ToolContext } from "./tool";

const local = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/).describe("Local date-time in the user's time zone, YYYY-MM-DDTHH:MM");
const toUtc = (value: string, ctx: ToolContext) => localToUtc(value, ctx.user.settings.timezone);
const when = (value: string, ctx: ToolContext) => new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeStyle: "short", timeZone: ctx.user.settings.timezone }).format(toUtc(value, ctx));
/** Shows task times to the model in the user's own time zone. */
const localTask = <T extends { dueAt: number | null }>(t: T, ctx: ToolContext) => ({ ...t, dueAt: t.dueAt && utcToLocal(t.dueAt, ctx.user.settings.timezone) });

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
    description: "Read the full text of an email thread by threadId.",
    schema: z.object({ threadId: z.string() }),
    run: (a, { env, user }) => readThread(env, user.id, a.threadId),
  }),
  tool({
    name: "find_unanswered_emails", area: "gmail", level: 1, requires: "gmail", untrusted: true, label: "Looking for unanswered email",
    description: "Find recent inbox threads where the last message is from someone else, i.e. the user has not replied.",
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
    description: "Offer a call button that opens the phone's own dialler. You cannot place calls: the user must tap it. Look the number up first; if several match, ask which.",
    schema: z.object({ name: z.string().max(100), number: z.string().regex(/^\+?[\d\s().-]{3,25}$/) }),
    async run(a, ctx) { ctx.offer({ type: "call", name: a.name, number: a.number.replace(/[^\d+]/g, "") }); return { status: "Call button shown. The call has not been placed." }; },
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
  tool({ name: "list_projects", area: "tasks", level: 1, label: "Reviewing your projects", description: "List the user's projects.", schema: z.object({}), run: (_, { env, user }) => store.listProjects(env, user.id) }),
  tool({
    name: "create_project", area: "tasks", level: 2, label: "Creating a project", description: "Create a project that tasks can belong to.",
    schema: z.object({ name: z.string().min(1).max(120), description: z.string().max(2000).default("") }),
    run: (a, { env, user }) => store.createProject(env, user.id, a.name, a.description),
  }),
  tool({
    name: "create_reminder", area: "tasks", level: 2, label: "Setting a reminder", description: "Remind the user of something at a given time.",
    schema: z.object({ text: z.string().min(1).max(500), at: local }),
    async run(a, ctx) { const r = await store.createReminder(ctx.env, ctx.user.id, a.text, toUtc(a.at, ctx)); return { id: r.id, text: r.text, at: a.at, note: "It appears inside JARVIS. It reaches the user only while a JARVIS window is open, or next time they open it." }; },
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
    schema: z.object({ page: z.enum(["home", "emails", "calendar", "contacts", "tasks", "projects", "research", "memory", "reminders", "settings"]) }),
    async run(a, ctx) { ctx.offer({ type: "navigate", path: a.page === "home" ? "/" : `/${a.page}`, label: a.page[0]!.toUpperCase() + a.page.slice(1) }); return { status: "Button shown" }; },
  }),
];

const byName = new Map(TOOLS.map((t) => [t.name, t]));
export const findTool = (name: string) => byName.get(name);

/** The single permission rule. Applied when offering tools, when running them, and again when an approval is executed. */
export function permitted(t: Tool, settings: Settings, services: Status["google"]["services"]): boolean {
  return t.level <= settings.permissions[t.area] && (!t.requires || services.includes(t.requires));
}
