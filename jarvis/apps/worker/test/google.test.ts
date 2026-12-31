import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { markConflicts } from "../src/google/calendar";
import { bodyText, buildMime } from "../src/google/gmail";
import { localToUtc, utcToLocal } from "../src/lib/time";
import { looksLikeSecret } from "../src/lib/secrets";
import { call, connectGoogle, say, script, signUp } from "./helpers";

const decodeRaw = (raw: string) => atob(raw.replace(/-/g, "+").replace(/_/g, "/"));

describe("google sign-in", () => {
  it("connects, storing tokens encrypted and never returning them", async () => {
    const c = await signUp();
    expect(await connectGoogle(c)).toBe("/settings?google=connected");
    const status = await c.api("/status");
    expect(status.google).toMatchObject({ connected: true, account: "tony@gmail.com", services: ["gmail", "calendar", "contacts"] });
    const { id } = await c.api("/auth/me");
    const row = JSON.stringify(await env.DB.prepare("SELECT * FROM integrations WHERE user_id = ?").bind(id).first());
    expect(row).not.toContain("rt-secret");
    expect(JSON.stringify([status, await c.api("/export")])).not.toMatch(/rt-secret|at-1/);
  });

  it("rejects a state that is forged, reused, or started by someone else", async () => {
    const [a, b] = [await signUp(), await signUp()];
    const state = new URL((await a.api("/google/connect", "POST")).url).searchParams.get("state");
    expect((await b.raw(`/google/callback?code=x&state=${state}`)).headers.get("Location")).toBe("/settings?google=invalid");
    expect((await a.raw("/google/callback?code=x&state=forged")).headers.get("Location")).toBe("/settings?google=invalid");
    expect((await a.raw(`/google/callback?error=access_denied&state=${state}`)).headers.get("Location")).toBe("/settings?google=declined");
    expect((await a.raw(`/google/callback?code=x&state=${state}`)).headers.get("Location")).toBe("/settings?google=invalid");
  });

  it("only offers the services the user actually granted", async () => {
    const c = await signUp();
    expect(await connectGoogle(c, "openid https://www.googleapis.com/auth/calendar.events")).toBe("/settings?google=partial");
    const requests = script([[say("ok")]]);
    await c.say("hi");
    const names = requests[0]!.tools.map((t) => t.name);
    expect(names).toContain("list_events");
    expect(names).not.toContain("send_email");
  });

  it("refreshes expired tokens, and reports revoked access", async () => {
    const c = await signUp();
    await connectGoogle(c, undefined, 1);
    const seen: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url.includes("oauth2.googleapis.com/token")) return Response.json({ access_token: "at-2", expires_in: 3600, scope: "" });
      seen.push(new Headers(init?.headers).get("Authorization")!);
      return Response.json({ items: [] });
    });
    await c.api("/events");
    expect(seen).toEqual(["Bearer at-2"]);

    const d = await signUp();
    await connectGoogle(d, undefined, 1);
    vi.stubGlobal("fetch", async () => Response.json({ error: "invalid_grant" }, { status: 400 }));
    await expect(d.api("/events")).rejects.toThrow("Reconnect");
    expect((await d.api("/status")).google).toMatchObject({ connected: false, expired: true });
  });
});

describe("email", () => {
  it("sends exactly what the user approved, and nothing before that", async () => {
    const c = await signUp();
    await connectGoogle(c);
    const sends: { raw: string }[] = [];
    const google = async (url: URL, req: Request) => { if (url.pathname.endsWith("/messages/send")) { sends.push(await req.json()); return Response.json({ id: "sent1" }); } throw new Error(url.href); };
    script([[call("send_email", { to: ["pepper@stark.com"], subject: "Dinner", body: "Eight o'clock?" })], [say("Ready when you are.")]], google);
    const { conversationId } = await c.say("Email Pepper about dinner");
    expect(sends).toHaveLength(0);
    const [approval] = await c.api("/approvals");
    expect(approval.details).toEqual([{ label: "To", value: "pepper@stark.com" }, { label: "Subject", value: "Dinner" }, { label: "Message", value: "Eight o'clock?" }]);
    expect((await c.say("send it", conversationId)).reply).toContain("Done");
    const mime = decodeRaw(sends[0]!.raw);
    expect(mime).toContain("To: pepper@stark.com\r\nSubject: Dinner");
    expect(atob(mime.split("\r\n\r\n")[1]!)).toBe("Eight o'clock?");
  });

  it("says so when sending fails", async () => {
    const c = await signUp();
    await connectGoogle(c);
    script([[call("send_email", { to: ["a@b.com"], subject: "x", body: "y" })], [say("Ready.")]], () => Response.json({ error: { message: "Quota exceeded" } }, { status: 429 }));
    await c.say("send");
    const [approval] = await c.api("/approvals");
    expect(await c.api(`/approvals/${approval.id}`, "POST", { approve: true })).toMatchObject({ ok: false, reply: expect.stringContaining("Quota exceeded") });
  });

  it("cannot be tricked into extra headers, and encodes non-ASCII subjects", () => {
    const head = buildMime({ to: ["a@b.com"], subject: "Hi\r\nBcc: evil@example.com", body: "x" }).split("\r\n\r\n")[0]!;
    expect(head).not.toMatch(/^Bcc:/m);
    const long = "Καλημέρα σας, αγαπητέ κύριε, πώς είστε σήμερα;";
    const subject = buildMime({ to: ["a@b.com"], subject: long, body: "x" }).match(/Subject: ([\s\S]*?)\r\nMIME/)![1]!;
    const decoded = subject.split("\r\n ").map((w) => new TextDecoder().decode(Uint8Array.from(atob(w.slice(10, -2)), (ch) => ch.charCodeAt(0)))).join("");
    expect(decoded).toBe(long);
    expect(subject.split("\r\n ").every((w) => w.length <= 75)).toBe(true);
  });

  it("reads HTML-only mail as text", () => {
    expect(bodyText({ payload: { mimeType: "text/html", body: { data: btoa("<style>p{}</style><p>Hello &amp; welcome</p><p>Bye</p>") } } })).toBe("Hello & welcome\nBye");
  });
});

describe("calendar", () => {
  it("creates solo events directly in the user's time zone, but holds invitations", async () => {
    const c = await signUp();
    await connectGoogle(c);
    const posts: { start: unknown }[] = [];
    const google = async (_: URL, req: Request) => {
      if (req.method === "GET") return Response.json({ items: [{ id: "e0", summary: "Dentist", start: { dateTime: "2030-07-01T09:30:00+01:00" }, end: { dateTime: "2030-07-01T10:30:00+01:00" } }] });
      const b = await req.json<{ start: unknown }>(); posts.push(b); return Response.json({ id: "e1", ...b });
    };
    const event = { title: "Gym", start: "2030-07-01T10:00", end: "2030-07-01T11:00" };
    const requests = script([[call("create_event", event)], [say("Booked, though it clashes.")]], google);
    await c.say("Gym at ten");
    expect(posts[0]!.start).toEqual({ dateTime: "2030-07-01T10:00:00", timeZone: "Europe/London" });
    expect(JSON.stringify(requests[1]!.messages.at(-1)!.content).replaceAll("\\", "")).toContain('"conflictsWith":["Dentist"]');

    script([[call("create_event", { ...event, attendees: ["rhodey@stark.com"] })], [say("Awaiting approval.")]], google);
    await c.say("Invite Rhodey");
    expect(posts).toHaveLength(1);
    expect((await c.api("/approvals"))[0].title).toBe("Create event and invite people?");
  });

  it("finds overlaps but not back-to-back events", () => {
    const e = (id: string, start: string, end: string) => ({ id, title: id, start, end, allDay: false, location: "", attendees: [], link: "", conflictsWith: [] });
    const out = markConflicts([e("a", "2030-01-01T09:00Z", "2030-01-01T10:00Z"), e("b", "2030-01-01T09:30Z", "2030-01-01T10:30Z"), e("c", "2030-01-01T10:30Z", "2030-01-01T11:00Z")]);
    expect(out.map((x) => x.conflictsWith)).toEqual([["b"], ["a"], []]);
  });
});

describe("helpers", () => {
  it("converts local time across daylight saving", () => {
    expect(new Date(localToUtc("2027-01-15T09:00", "Asia/Nicosia")).toISOString()).toBe("2027-01-15T07:00:00.000Z");
    expect(new Date(localToUtc("2027-07-15T09:00", "Asia/Nicosia")).toISOString()).toBe("2027-07-15T06:00:00.000Z");
    expect(new Date(localToUtc("2027-03-28T04:30", "Asia/Nicosia")).toISOString()).toBe("2027-03-28T01:30:00.000Z");
    expect(utcToLocal(Date.UTC(2027, 6, 15, 6), "Asia/Nicosia")).toBe("2027-07-15T09:00");
    expect(() => localToUtc("2027-02-30T09:00", "UTC")).toThrow("No such date");
  });
  it("spots secrets without flagging ordinary facts", () => {
    for (const s of ["my password is swordfish", "api key: abc123", "sk-proj-abcdefghijklmnop1234", "4242-4242-4242-4242"]) expect(looksLikeSecret(s), s).toBe(true);
    for (const s of ["Prefers short emails", "Mum's number is +357 99 123456", "Project deadline is 2027-03-01"]) expect(looksLikeSecret(s), s).toBe(false);
  });
});
