/** Types and constants shared by the Worker and the web client. No runtime dependencies. */

export const VOICES = ["draco", "pandora", "hyperion", "theia", "apollo", "arcas", "atlas", "odysseus", "orion", "zeus", "athena", "luna", "thalia"] as const;
export const AREAS = ["gmail", "calendar", "contacts", "tasks", "memory", "research"] as const;
export type Area = (typeof AREAS)[number];

/** 0 off, 1 read, 2 prepare, 3 execute */
export type Level = 0 | 1 | 2 | 3;

export interface Settings {
  model: string;
  voice: (typeof VOICES)[number];
  speed: number;
  speakReplies: boolean;
  addressAs: string;
  timezone: string;
  permissions: Record<Area, Level>;
}

export interface User { id: string; email: string; name: string; settings: Settings }

export type OrbState = "idle" | "listening" | "thinking" | "speaking" | "executing" | "error";

export interface Step { tool: string; label: string; status: "running" | "done" | "failed" | "awaiting_approval" }
export interface Citation { url: string; title: string }
/** Something only the user's own device can do, offered as a button. */
export type ClientAction =
  | { type: "call"; name: string; number: string }
  | { type: "navigate"; path: string; label: string };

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
export interface Project { id: string; name: string; description: string; status: "active" | "paused" | "done"; createdAt: number; openTasks: number }

export const MEMORY_CATEGORIES = ["preference", "project", "contact", "task", "conversation", "system"] as const;
export interface Memory { id: string; category: (typeof MEMORY_CATEGORIES)[number]; content: string; source: "user" | "jarvis"; createdAt: number; updatedAt: number }

export interface Reminder { id: string; text: string; dueAt: number; status: "pending" | "fired" | "cancelled" }
export interface Notification { id: string; title: string; body: string; readAt: number | null; createdAt: number }
export interface Report { id: string; title: string; content: string; sources: Citation[]; createdAt: number }

export interface EmailSummary { threadId: string; messageId: string; from: string; subject: string; snippet: string; date: string; unread: boolean; important: boolean; attachments: string[] }
export interface CalendarEvent { id: string; title: string; start: string; end: string; allDay: boolean; location: string; attendees: string[]; link: string; conflictsWith: string[] }
export interface Contact { name: string; emails: string[]; phones: string[] }

export interface Status {
  ai: { configured: boolean; model: string };
  google: { configured: boolean; connected: boolean; expired: boolean; account: string | null; services: ("gmail" | "calendar" | "contacts")[] };
  database: "ok" | "error";
}

/** Pushed to every connected device over the hub WebSocket. */
export type HubEvent =
  | { type: "run.started"; runId: string; conversationId: string }
  | { type: "run.delta"; runId: string; conversationId: string; text: string }
  | { type: "run.step"; runId: string; conversationId: string; steps: Step[] }
  | { type: "run.finished"; runId: string; conversationId: string; status: "completed" | "failed" | "stopped" | "interrupted" }
  | { type: "message"; message: Message }
  | { type: "approval"; approval: Approval }
  | { type: "notification"; notification: Notification }
  | { type: "changed"; what: "tasks" | "projects" | "memories" | "reminders" | "reports" | "conversations" | "settings" | "integrations" };
