import { afterEach, expect, it, vi } from "vitest";
import { env } from "cloudflare:workers";
import { speakable } from "../src/ask";
import { call, say, script, signUp } from "./helpers";

afterEach(() => vi.unstubAllGlobals());
const REAL = `sk-ant-api03-${"x".repeat(40)}`;

it("answers a phone shortcut in plain words and keeps the thread", async () => {
  const c = await signUp();
  const { key } = await c.api("/ask/key", "POST");
  const requests = script([[say("**Two** things:\n\n- [Lunch](https://x.test) at 1\n- Servos")], [say("At one.")]]);
  const ask = (text: string, k = key) => c.raw("/ask", "POST", { text }, { Authorization: `Bearer ${k}` });
  expect(await (await ask("What's on today?")).text()).toBe("Two things:\nLunch at 1\nServos");
  expect(await (await ask("When is lunch?")).text()).toBe("At one.");
  expect(JSON.stringify(requests[1]!.messages)).toContain("What's on today?");
  expect((await ask("hello", "wrong")).status).toBe(401);
  // The key opens nothing else, and a new one replaces it.
  for (const path of ["/tasks", "/ask/key", "/auth/me", "/export"]) expect((await c.raw(path, "GET", undefined, { Authorization: `Bearer ${key}` })).status).toBe(401);
  await c.api("/ask/key", "POST");
  expect((await ask("hello")).status).toBe(401);
});

it("does not let a voice near the phone approve anything", async () => {
  const c = await signUp(), task = await c.api("/tasks", "POST", { title: "Keep me" });
  const { key } = await c.api("/ask/key", "POST");
  script([[call("delete_task", { id: task.id })], [say("Say confirm.")]]);
  const ask = async (text: string) => (await c.raw("/ask", "POST", { text }, { Authorization: `Bearer ${key}` })).text();
  await ask("Delete my task");
  expect(await ask("Confirm")).toContain("open JARVIS");
  expect(await c.api("/tasks")).toHaveLength(1);
  expect(await c.api("/approvals")).toHaveLength(1);
});

it("checks a Claude key, stores it encrypted, prefers it and never returns it", async () => {
  const c = await signUp();
  const used: (string | null)[] = [];
  script([], (_url, r) => { const sent = r.headers.get("Authorization"); used.push(sent); return sent === `Bearer ${REAL}` ? Response.json({ data: [], has_more: false }) : Response.json({ type: "error", error: { type: "authentication_error", message: "no" } }, { status: 401 }); });
  await expect(c.api("/claude-key", "PUT", { key: "hello" })).rejects.toThrow("starts with sk-ant-");
  await expect(c.api("/claude-key", "PUT", { key: `${REAL}bad` })).rejects.toThrow("doesn't accept");
  await c.api("/claude-key", "PUT", { key: REAL });
  await c.api("/models");
  expect(used.at(-1)).toBe(`Bearer ${REAL}`);
  const row = await env.DB.prepare("SELECT value FROM server_keys WHERE name = 'claude'").first<string>("value");
  expect(row).not.toContain("sk-ant");
  for (const path of ["/status", "/export", "/activity", "/auth/me"]) expect(await (await c.raw(path)).text()).not.toContain("sk-ant");
  await c.api("/claude-key", "DELETE");
});

it("turns markdown into words", () => expect(speakable("# Hi\n1. `one`\n> two")).toBe("Hi\none\ntwo"));
