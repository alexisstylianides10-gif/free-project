import { fromBase64, toBase64Url } from "../lib/crypto";
import type { EmailSummary } from "../shared";
import { MAX_FILE, readFile } from "../lib/files";
import { google, GoogleError } from "./oauth";

const API = "https://gmail.googleapis.com/gmail/v1/users/me";
interface Part { mimeType?: string; filename?: string; headers?: { name: string; value: string }[]; body?: { data?: string; size?: number; attachmentId?: string }; parts?: Part[] }
interface GmailMessage { id: string; threadId: string; labelIds?: string[]; snippet?: string; internalDate: string; payload?: Part }
interface Thread { id: string; messages: GmailMessage[] }

const header = (m: GmailMessage, name: string) => m.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";
const walk = (p?: Part): Part[] => (p ? [p, ...(p.parts ?? []).flatMap(walk)] : []);
const attachments = (m: GmailMessage) => walk(m.payload).map((p) => p.filename ?? "").filter(Boolean);
const decodeEntities = (s: string) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");

export function bodyText(m: { payload?: Part }): string {
  const parts = walk(m.payload).filter((p) => p.body?.data && !p.filename);
  const plain = parts.find((p) => p.mimeType === "text/plain");
  const decode = (p: Part) => new TextDecoder().decode(fromBase64(p.body!.data!));
  if (plain) return decode(plain).trim();
  const html = parts.find((p) => p.mimeType === "text/html");
  if (!html) return "";
  return decodeEntities(decode(html).replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "").replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)[^>]*>/gi, "\n").replace(/<[^>]+>/g, ""))
    .replace(/[ \t]+/g, " ").replace(/\n\s*\n\s*/g, "\n\n").trim();
}

const summary = (m: GmailMessage): EmailSummary => ({
  threadId: m.threadId, messageId: m.id, from: header(m, "From"), subject: header(m, "Subject") || "(no subject)",
  snippet: decodeEntities(m.snippet ?? ""), date: new Date(Number(m.internalDate)).toISOString(),
  unread: m.labelIds?.includes("UNREAD") ?? false, important: m.labelIds?.includes("IMPORTANT") ?? false, attachments: attachments(m),
});

export async function searchEmails(env: Env, userId: string, query: string, max: number) {
  const q = new URLSearchParams({ q: query, maxResults: String(max) });
  const [list, inbox] = await Promise.all([
    google<{ messages?: { id: string }[] }>(env, userId, "gmail", `${API}/messages?${q}`),
    google<{ messagesUnread: number }>(env, userId, "gmail", `${API}/labels/INBOX`),
  ]);
  // format=full so attachment names are available; bodies are dropped by summary().
  const messages = await Promise.all((list.messages ?? []).map((m) => google<GmailMessage>(env, userId, "gmail", `${API}/messages/${m.id}?format=full`)));
  return { unreadInInbox: inbox.messagesUnread, emails: messages.map(summary) };
}

/** Unread inbox mail from the last day that Gmail considers important, leaving out ids that `seen` recognises. */
export async function importantUnread(env: Env, userId: string, seen: (ids: string[]) => Promise<Set<string>>) {
  const q = new URLSearchParams({ q: "in:inbox is:unread is:important newer_than:1d", maxResults: "20" });
  const { messages = [] } = await google<{ messages?: { id: string }[] }>(env, userId, "gmail", `${API}/messages?${q}`);
  if (!messages.length) return [];
  const old = await seen(messages.map((m) => m.id));
  const fresh = await Promise.all(messages.filter((m) => !old.has(m.id)).map((m) => google<GmailMessage>(env, userId, "gmail", `${API}/messages/${m.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`)));
  return fresh.map((m) => ({ id: m.id, from: header(m, "From").replace(/\s*<[^>]*>$/, "").replace(/^"|"$/g, "") || "someone", subject: header(m, "Subject") || "(no subject)" }));
}

/** Adds and removes labels on whole threads. Labels the user doesn't have yet are created. */
export async function relabel(env: Env, userId: string, threadIds: string[], add: string[], removeLabels: string[]) {
  const { labels } = await google<{ labels: { id: string; name: string }[] }>(env, userId, "gmail", `${API}/labels`);
  const ids: string[] = [];
  for (const name of add) {
    const found = labels.find((l) => l.name.toLowerCase() === name.toLowerCase());
    ids.push((found ?? await google<{ id: string }>(env, userId, "gmail", `${API}/labels`, { method: "POST", json: { name } })).id);
  }
  await Promise.all(threadIds.map((id) => google(env, userId, "gmail", `${API}/threads/${encodeURIComponent(id)}/modify`, { method: "POST", json: { addLabelIds: ids, removeLabelIds: removeLabels } })));
  return { threads: threadIds.length };
}

export const threadTitle = async (env: Env, userId: string, id: string) => {
  const t = await google<Thread>(env, userId, "gmail", `${API}/threads/${encodeURIComponent(id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`);
  return `${header(t.messages[0]!, "Subject") || "(no subject)"} (${header(t.messages[0]!, "From")})`;
};

export async function readThread(env: Env, userId: string, threadId: string) {
  const thread = await google<Thread>(env, userId, "gmail", `${API}/threads/${encodeURIComponent(threadId)}?format=full`);
  return {
    threadId: thread.id, subject: header(thread.messages[0]!, "Subject") || "(no subject)",
    messages: thread.messages.slice(-12).map((m) => {
      const text = bodyText(m);
      return { messageId: m.id, from: header(m, "From"), to: header(m, "To"), date: new Date(Number(m.internalDate)).toISOString(), attachments: attachments(m), body: text.slice(0, 6000), truncated: text.length > 6000 };
    }),
  };
}

export async function readAttachment(env: Env, userId: string, messageId: string, name: string) {
  const at = `${API}/messages/${encodeURIComponent(messageId)}`;
  const part = walk((await google<GmailMessage>(env, userId, "gmail", `${at}?format=full`)).payload).find((p) => p.filename === name);
  if (!part) throw new GoogleError(`That email has no attachment called ${name}`);
  if ((part.body?.size ?? 0) > MAX_FILE) throw new GoogleError(`${name} is too large to read`);
  const data = part.body?.data ?? (await google<{ data: string }>(env, userId, "gmail", `${at}/attachments/${part.body?.attachmentId}`)).data;
  return readFile(name, fromBase64(data));
}

/** Threads the user started or answered that have had no reply for two days or more. */
export async function awaitingReply(env: Env, userId: string, days: number) {
  const { threads = [] } = await google<{ threads?: { id: string }[] }>(env, userId, "gmail", `${API}/threads?${new URLSearchParams({ q: `in:sent older_than:2d newer_than:${days}d`, maxResults: "20" })}`);
  const full = await Promise.all(threads.map((t) => google<Thread>(env, userId, "gmail", `${API}/threads/${t.id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject`)));
  return full.map((t) => t.messages.filter((m) => !m.labelIds?.includes("DRAFT")).at(-1)).filter((m) => m?.labelIds?.includes("SENT")).map((m) => ({ ...summary(m!), to: header(m!, "To") }));
}

/** Inbox threads whose latest message was sent by someone else. */
export async function unanswered(env: Env, userId: string, days: number) {
  const q = new URLSearchParams({ q: `in:inbox newer_than:${days}d -category:promotions -category:social -category:updates -category:forums`, maxResults: "20" });
  const { threads = [] } = await google<{ threads?: { id: string }[] }>(env, userId, "gmail", `${API}/threads?${q}`);
  const full = await Promise.all(threads.map((t) => google<Thread>(env, userId, "gmail", `${API}/threads/${t.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`)));
  return full.map((t) => t.messages.filter((m) => !m.labelIds?.includes("DRAFT")).at(-1)).filter((m) => m !== undefined)
    .filter((m) => !m.labelIds?.includes("SENT") && !/no-?reply|do-?not-?reply/i.test(header(m, "From"))).map(summary);
}

export interface OutgoingEmail { to: string[]; cc?: string[]; subject: string; body: string; replyToThreadId?: string }

const utf8Base64 = (s: string) => { let out = ""; for (const b of new TextEncoder().encode(s)) out += String.fromCharCode(b); return btoa(out); };
const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim();
/** RFC 2047 encoded-words must stay under 75 characters, so long subjects are split on code points. */
function encodeSubject(subject: string): string {
  const clean = oneLine(subject);
  if (/^[\x20-\x7e]*$/.test(clean)) return clean;
  const chunks: string[] = [];
  let chunk = "";
  for (const ch of clean) {
    if (new TextEncoder().encode(chunk + ch).length > 42) { chunks.push(chunk); chunk = ""; }
    chunk += ch;
  }
  return [...chunks, chunk].map((c) => `=?UTF-8?B?${utf8Base64(c)}?=`).join("\r\n ");
}

export function buildMime(email: OutgoingEmail, inReplyTo?: string, references?: string): string {
  const headers = [
    `To: ${email.to.map(oneLine).join(", ")}`,
    ...(email.cc?.length ? [`Cc: ${email.cc.map(oneLine).join(", ")}`] : []),
    `Subject: ${encodeSubject(email.subject)}`,
    ...(inReplyTo ? [`In-Reply-To: ${oneLine(inReplyTo)}`, `References: ${oneLine(`${references ?? ""} ${inReplyTo}`)}`] : []),
    "MIME-Version: 1.0", 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64",
  ];
  return `${headers.join("\r\n")}\r\n\r\n${utf8Base64(email.body.replace(/\r?\n/g, "\r\n")).replace(/.{76}/g, "$&\r\n")}`;
}

async function toGmail(env: Env, userId: string, email: OutgoingEmail) {
  let inReplyTo: string | undefined, references: string | undefined;
  if (email.replyToThreadId) {
    const t = await google<Thread>(env, userId, "gmail", `${API}/threads/${encodeURIComponent(email.replyToThreadId)}?format=metadata&metadataHeaders=Message-ID&metadataHeaders=References`);
    const last = t.messages.at(-1);
    if (last) { inReplyTo = header(last, "Message-ID"); references = header(last, "References"); }
  }
  return { raw: toBase64Url(new TextEncoder().encode(buildMime(email, inReplyTo, references))), threadId: email.replyToThreadId };
}

export async function createDraft(env: Env, userId: string, email: OutgoingEmail) {
  const draft = await google<{ id: string }>(env, userId, "gmail", `${API}/drafts`, { method: "POST", json: { message: await toGmail(env, userId, email) } });
  return { draftId: draft.id, note: "Saved in Gmail drafts. Not sent." };
}

export async function sendEmail(env: Env, userId: string, email: OutgoingEmail) {
  const sent = await google<{ id: string }>(env, userId, "gmail", `${API}/messages/send`, { method: "POST", json: await toGmail(env, userId, email) });
  return { sent: true, messageId: sent.id };
}
