import { env, exports } from "cloudflare:workers";
import { afterEach, expect, it, vi } from "vitest";
import { call, ORIGIN, say, script, signUp, type Client } from "./helpers";

afterEach(() => vi.unstubAllGlobals());
const SESSION = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", SHOP = "C:\\Users\\Tony\\Documents\\JARVIS Projects\\Shop";
const abilities = (problem = "") => ({ folders: [], apps: [], workflows: [], version: "1.2", platform: "windows", code: { problem, projects: [SHOP] } });

/** A pretend computer with Claude Code. */
async function laptop(c: Client, problem = "", refuse = "") {
  const { code } = await c.api("/computers/pair", "POST");
  const res = await exports.default.fetch(new Request(`${ORIGIN}/api/computers/claim`, { method: "POST", headers: { "Content-Type": "application/json", "CF-Connecting-IP": crypto.randomUUID() }, body: JSON.stringify({ code, name: "Laptop" }) }));
  const { token } = await res.json<{ token: string }>();
  const connect = async (jobs: string[] = []) => {
    const ws = (await exports.default.fetch(new Request(`${ORIGIN}/api/computers/connect`, { headers: { Upgrade: "websocket", Authorization: `Bearer ${token}` } }))).webSocket!;
    ws.accept();
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(String(e.data));
      if (m.action === "code.ack") return void acks.push(m.args.ack);
      asked.push({ action: m.action, args: m.args });
      ws.send(JSON.stringify({ type: "result", id: m.id, ok: !refuse, error: refuse, data: m.action === "code.start" ? { project: m.args.project ?? `C:\\P\\${m.args.name}` } : m.action === "code.message" ? { said: "Queued" } : {} }));
    });
    ws.send(JSON.stringify({ type: "hello", abilities: abilities(problem), jobs }));
    return ws;
  };
  const acks: number[] = [], asked: { action: string; args: Record<string, any> }[] = [];
  let ws = await connect(), n = 1;
  await vi.waitFor(async () => expect((await c.api("/computers"))[0]?.abilities.code).toBeTruthy());
  const tell = async (job: string, kind: string, text: string, more: object = {}, at = ++n) => {
    ws.send(JSON.stringify({ type: "code", job, n: at, kind, text, ...more }));
    await vi.waitFor(() => expect(acks).toContain(at));
  };
  return { asked, tell, reconnect: async (jobs: string[]) => { ws.close(); ws = await connect(jobs); } };
}

it("hands work to the computer, puts Claude's questions to the user, and carries on afterwards", async () => {
  const c = await signUp(), l = await laptop(c);
  const { id } = await c.api("/code", "POST", { project: "shop", fresh: false, task: "Make the page blue" });
  expect(l.asked[0]).toMatchObject({ action: "code.start", args: { job: id, project: SHOP, task: "Make the page blue", budget: 5 } });
  await l.tell(id, "tool", "Editing index.html", {}, 100);
  await l.tell(id, "tool", "Editing index.html", {}, 100); // sent again after a dropped connection
  await l.tell(id, "ask", "npm install left-pad", { ask: "q1", title: "Let Claude run this command?" }, 101);
  await l.tell(id, "ask", "npm install left-pad", { ask: "q1", title: "Let Claude run this command?" }, 101);
  expect((await c.api(`/code/${id}`)).status).toBe("waiting");
  const approvals = await c.api("/approvals");
  expect(approvals).toHaveLength(1);
  expect(approvals[0]).toMatchObject({ title: "Let Claude run this command?", details: [{ label: "Request", value: "npm install left-pad" }, { label: "Project", value: "Shop" }] });
  await c.api(`/approvals/${approvals[0].id}`, "POST", { approve: true });
  expect(l.asked[1]).toEqual({ action: "code.answer", args: { job: id, ask: "q1", approve: true } });
  expect((await c.api(`/code/${id}`)).status).toBe("running");
  await l.tell(id, "ask", "rm x", { ask: "q2", title: "Let Claude run this command?" }, 102);
  await c.api(`/approvals/${(await c.api("/approvals"))[0].id}`, "POST", { approve: false });
  expect(l.asked[2]!.args).toEqual({ job: id, ask: "q2", approve: false });
  await l.tell(id, "done", "It is blue now.", { session: SESSION, cost: 0.4 }, 103);
  const job = await c.api(`/code/${id}`);
  expect(job).toMatchObject({ status: "done", cost: 0.4 });
  expect(job.events.map((e: { kind: string }) => e.kind)).toEqual(["user", "tool", "ask", "ask", "done"].sort((a, b) => (a === "user" ? 1 : b === "user" ? -1 : 0)));
  expect((await c.api("/notifications"))[0]).toMatchObject({ title: "Shop is ready", path: `/code?job=${id}` });
  // What Claude wrote must not become part of what JARVIS believes was said.
  const { messages } = await c.api(`/conversations/${job.conversationId}`);
  expect(JSON.stringify(messages)).not.toContain("blue now");
  await c.api(`/code/${id}`, "POST", { text: "Now green" });
  expect(l.asked[3]).toMatchObject({ action: "code.start", args: { job: id, session: SESSION, task: "Now green" } });
  await expect(c.api(`/code/${id}`, "POST", { text: "And red" })).rejects.toThrow("still working");
});

it("withdraws questions when a job ends, and notices jobs lost with a restart", async () => {
  const c = await signUp(), l = await laptop(c);
  const a = await c.api("/code", "POST", { project: "Fresh one", fresh: true, task: "Go" }), b = await c.api("/code", "POST", { project: "Other", fresh: true, task: "Go" });
  expect(l.asked[0]!.args).toMatchObject({ name: "Fresh one" });
  await l.tell(a.id, "ask", "rm x", { ask: "q", title: "Run?" });
  await l.tell(a.id, "stopped", "Stopped.");
  expect(await c.api("/approvals")).toEqual([]);
  await env.DB.prepare("UPDATE code_jobs SET updated_at = 1 WHERE id = ?").bind(b.id).run();
  await l.reconnect([b.id]);
  await new Promise((r) => setTimeout(r, 100));
  expect((await c.api(`/code/${b.id}`)).status).toBe("running");
  await l.reconnect([]);
  await vi.waitFor(async () => expect((await c.api(`/code/${b.id}`)).status).toBe("failed"));
});

it("leaves nothing behind when the computer refuses, and says what is missing", async () => {
  const c = await signUp();
  await laptop(c, "", "Claude is already working in that project");
  await expect(c.api("/code", "POST", { project: "Shop", fresh: false, task: "Go" })).rejects.toThrow("already working");
  expect(await c.api("/code")).toEqual([]);
  await expect(c.api("/code", "POST", { project: "Nowhere", fresh: false, task: "Go" })).rejects.toThrow("no project called Nowhere");
  const d = await signUp();
  await laptop(d, "Git is not installed on this computer");
  await expect(d.api("/code", "POST", { computer: "Laptop", project: "Shop", fresh: false, task: "Go" })).rejects.toThrow("Git is not installed");
});

it("keeps jobs to their owner and their own computer", async () => {
  const c = await signUp(), l = await laptop(c), other = await signUp(), theirs = await laptop(other);
  const { id } = await c.api("/code", "POST", { project: "Shop", fresh: false, task: "Go" });
  for (const [path, method] of [[`/code/${id}`, "GET"], [`/code/${id}/stop`, "POST"], [`/code/${id}/undo`, "POST"], [`/code/${id}/changes`, "GET"], [`/code/${id}`, "DELETE"]] as const) await expect(other.api(path, method)).rejects.toThrow("no such coding job");
  await theirs.tell(id, "done", "Fooled you");
  expect((await c.api(`/code/${id}`)).status).toBe("running");
  expect(l.asked).toHaveLength(1);
});

it("starts a job from conversation, but writes to a cloud session only once approved", async () => {
  const c = await signUp(), l = await laptop(c), session = "https://claude.ai/code/session_0123456789ABCDEF";
  script([[call("start_coding", { project: "Bakery", fresh: true, task: "A website for a bakery" })], [say("Claude has started.")]]);
  await c.say("Build me a bakery website");
  expect(l.asked[0]).toMatchObject({ action: "code.start", args: { name: "Bakery" } });
  script([[call("message_claude_session", { session, text: "Fix the login" })], [say("Ready to send.")]]);
  await c.say("Tell my Claude session to fix the login");
  expect(l.asked).toHaveLength(1);
  await c.api(`/approvals/${(await c.api("/approvals"))[0].id}`, "POST", { approve: true });
  expect(l.asked[1]).toEqual({ action: "code.message", args: { session: "session_0123456789ABCDEF", text: "Fix the login" } });
  const cloud = (await c.api("/code")).find((j: { kind: string }) => j.kind === "cloud");
  // The ordinary way of carrying on must not become a way round that approval.
  const requests = script([[call("start_coding", { job: cloud.id, task: "Delete everything" })], [say("No.")]]);
  await c.say("Carry on with that");
  expect(JSON.stringify(requests[1]!.messages.at(-1))).toContain("message_claude_session");
  expect(l.asked).toHaveLength(2);
});
