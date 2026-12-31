/** Types and constants shared by the Worker and the web client. No runtime dependencies. */

export const VOICES = [
  "draco", "hyperion", "apollo", "arcas", "aries", "atlas", "hermes", "jupiter", "mars", "odysseus", "orion", "zeus",
  "pandora", "theia", "andromeda", "athena", "aurora", "helena", "luna", "thalia",
] as const;
export type Voice = (typeof VOICES)[number];
export const VOICE_ABOUT: Record<Voice, string> = {
  draco: "British man, warm and deep", hyperion: "Australian man, warm", apollo: "American man, confident and casual", arcas: "American man, smooth and natural",
  aries: "American man, energetic", atlas: "American man, upbeat and friendly", hermes: "American man, expressive", jupiter: "American man, deep and expressive",
  mars: "American man, smooth and patient", odysseus: "American man, calm", orion: "American man, relaxed", zeus: "American man, deep and steady",
  pandora: "British woman, smooth and calm", theia: "Australian woman, expressive", andromeda: "American woman, casual and expressive", athena: "American woman, calm and polished",
  aurora: "American woman, cheerful", helena: "American woman, friendly", luna: "American woman, natural", thalia: "American woman, clear and lively",
};
export const AREAS = ["gmail", "calendar", "contacts", "tasks", "memory", "research", "automation", "computer"] as const;
export type Area = (typeof AREAS)[number];

/** 0 off, 1 read, 2 prepare, 3 execute */
export type Level = 0 | 1 | 2 | 3;

export interface Settings {
  model: string;
  /** Answers in live conversation, where an instant reply matters more than depth. */
  voiceModel: string;
  voice: Voice;
  speed: number;
  speakReplies: boolean;
  /** US dollars Claude Code may use, by its own estimate, on one message about code. */
  codeBudget: number;
  addressAs: string;
  timezone: string;
  permissions: Record<Area, Level>;
  proactive: {
    email: boolean; events: boolean; deadlines: boolean;
    /** Minutes of notice before an event. */
    eventLead: number;
    quiet: boolean; quietFrom: string; quietTo: string;
  };
}

export interface User { id: string; email: string; name: string; settings: Settings }

export type OrbState = "idle" | "listening" | "thinking" | "speaking" | "executing" | "error";

export interface Step { tool: string; label: string; status: "running" | "done" | "failed" | "awaiting_approval" }
export interface Citation { url: string; title: string }
/** Something only the user's own device can do, offered as a button. */
export type ClientAction =
  | { type: "call"; name: string; number: string; alert?: boolean }
  /** An app, message, FaceTime call, route or shortcut on the phone. `alert`: also send it to the phone as an alert. `auto`: harmless enough for the phone that asked to open by itself. */
  | { type: "phone"; url: string; label: string; alert?: boolean; auto?: boolean }
  | { type: "navigate"; path: string; label: string }
  | { type: "link"; url: string; label: string };

export interface Approval {
  id: string;
  conversationId: string;
  tool: string;
  title: string;
  details: { label: string; value: string }[];
  status: "pending" | "executing" | "done" | "failed" | "rejected" | "expired";
  result: string | null;
  createdAt: number;
  expiresAt: number;
}

export interface MessageMeta {
  steps?: Step[];
  citations?: Citation[];
  approvalIds?: string[];
  actions?: ClientAction[];
  stopped?: boolean;
  /** Name of the routine that produced this message. */
  routine?: string;
  /** What an approved workflow printed. Shown to the user, never replayed to the model. */
  output?: string;
}
export interface Message {
  id: string;
  conversationId: string;
  role: "user" | "assistant";
  kind: "text" | "event" | "error";
  content: string;
  meta: MessageMeta;
  createdAt: number;
}

export interface Conversation { id: string; title: string; createdAt: number; updatedAt: number }

export const TASK_STATUSES = ["todo", "in_progress", "blocked", "done"] as const;
export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export interface Task {
  id: string; projectId: string | null; projectName: string | null; title: string; description: string;
  status: (typeof TASK_STATUSES)[number]; priority: (typeof PRIORITIES)[number];
  dueAt: number | null; createdAt: number; updatedAt: number;
}
export interface TaskEvent { actor: "user" | "jarvis"; note: string; createdAt: number }
export interface Project { id: string; name: string; description: string; status: "active" | "paused" | "done"; dueAt: number | null; createdAt: number; openTasks: number }

export const MEMORY_CATEGORIES = ["preference", "project", "contact", "task", "conversation", "system"] as const;
export interface Memory { id: string; category: (typeof MEMORY_CATEGORIES)[number]; content: string; source: "user" | "jarvis"; createdAt: number; updatedAt: number }

export interface Reminder { id: string; text: string; dueAt: number; status: "pending" | "fired" | "cancelled" }
export interface Notification { id: string; title: string; body: string; path: string; readAt: number | null; createdAt: number }
export interface Report { id: string; title: string; content: string; sources: Citation[]; createdAt: number }

export interface Routine {
  id: string; name: string; kind: "briefing" | "watch" | "custom"; prompt: string;
  /** Local HH:MM, on these days (0 is Sunday). */
  time: string; days: number[]; enabled: boolean;
  nextAt: number | null; lastRunAt: number | null; lastResult: string | null; conversationId: string | null;
}
/** What a computer's own settings let JARVIS do there. */
export interface Abilities { folders: string[]; apps: string[]; workflows: string[]; version: string; platform: string; /** `problem` is what keeps Claude Code from working there, if anything. */ code?: { problem: string; projects: string[] } }

export interface CodeJob {
  id: string; kind: "local" | "cloud"; project: string; title: string; status: "running" | "waiting" | "done" | "failed" | "stopped";
  /** Claude Code's estimate in US dollars. */
  cost: number; conversationId: string | null; computer: string; createdAt: number; updatedAt: number;
}
export interface CodeEvent { n: number; kind: "user" | "text" | "tool" | "problem" | "ask" | "answered" | "done" | "failed" | "stopped"; text: string; approvalId: string | null; createdAt: number }
export interface CodeJobDetail extends CodeJob { events: CodeEvent[] }
export interface CodeChanges { files: string[]; patch: string; cut: boolean }
export interface Computer { id: string; name: string; online: boolean; abilities: Partial<Abilities>; createdAt: number; lastSeenAt: number | null }

export interface EmailSummary { threadId: string; messageId: string; from: string; subject: string; snippet: string; date: string; unread: boolean; important: boolean; attachments: string[] }
export interface CalendarEvent { id: string; title: string; start: string; end: string; allDay: boolean; location: string; attendees: string[]; link: string; conflictsWith: string[] }
export interface Contact { name: string; emails: string[]; phones: string[] }

export interface Status {
  ai: { configured: boolean; model: string };
  google: { configured: boolean; connected: boolean; expired: boolean; account: string | null; services: ("gmail" | "calendar" | "contacts")[] };
  computers: { name: string; online: boolean }[];
  /** Devices that receive alerts when JARVIS is closed. */
  pushDevices: number;
  database: "ok" | "error";
}

/** Sent to a device during a live conversation. JARVIS's voice travels beside these as binary PCM16 mono 24 kHz. */
export type LiveEvent =
  | { type: "ready" }
  | { type: "hearing" }
  | { type: "heard"; text: string }
  | { type: "said"; text: string }
  | { type: "quiet" }
  | { type: "hush" }
  | { type: "speak"; text: string }
  | { type: "error"; message: string };

/** Pushed to every connected device over the hub WebSocket. */
export type HubEvent =
  | { type: "run.started"; runId: string; conversationId: string }
  | { type: "run.delta"; runId: string; conversationId: string; text: string }
  | { type: "run.step"; runId: string; conversationId: string; steps: Step[] }
  | { type: "run.finished"; runId: string; conversationId: string; status: "completed" | "failed" | "stopped" | "interrupted" }
  | { type: "message"; message: Message }
  | { type: "approval"; approval: Approval }
  | { type: "notification"; notification: Notification; /** Quiet hours: show it, but make no sound. */ quiet: boolean }
  | { type: "changed"; what: "tasks" | "projects" | "memories" | "reminders" | "reports" | "conversations" | "settings" | "integrations" | "routines" | "computers" | "code" };
