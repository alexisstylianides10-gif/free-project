import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { decrypt, encrypt, hashPassword, verifyPassword } from "../src/lib/crypto";
import { Client, ORIGIN, signUp } from "./helpers";

const web = (path: string, json: unknown, headers: Record<string, string> = {}) =>
  exports.default.fetch(new Request(`${ORIGIN}/api${path}`, { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN, ...headers }, body: JSON.stringify(json) }));

describe("accounts and sessions", () => {
  it("requires the setup code to register", async () => {
    const res = await new Client("", "").raw("/auth/register", "POST", { setupCode: "nope", email: "a@b.com", password: "correct horse battery", name: "X" });
    expect(res.status).toBe(403);
  });

  it("gives browsers an HttpOnly cookie and never the raw token", async () => {
    const c = await signUp();
    const res = await web("/auth/login", { email: c.email, password: "correct horse battery" });
    expect(await res.json()).toEqual({});
    expect(res.headers.get("Set-Cookie")).toMatch(/^__Host-jarvis=.*HttpOnly; Secure; SameSite=Lax/);
  });

  it("refuses cross-site requests that carry the cookie", async () => {
    const c = await signUp();
    const cookie = `__Host-jarvis=${c.token}`;
    expect((await web("/tasks", { title: "x" }, { Cookie: cookie, Origin: "https://evil.example" })).status).toBe(403);
    expect((await web("/tasks", { title: "x" }, { Cookie: cookie })).status).toBe(201);
    const noOrigin = await new Client("", "").raw("/tasks", "POST", { title: "x" }, { Cookie: cookie });
    expect(noOrigin.status).toBe(403);
    const ws = await exports.default.fetch(new Request(`${ORIGIN}/api/ws`, { headers: { Upgrade: "websocket", Cookie: cookie, Origin: "https://evil.example" } }));
    expect(ws.status).toBe(403);
  });

  it("rejects a wrong password, then locks the account out after repeated attempts", async () => {
    const c = await signUp();
    const statuses = [];
    for (let i = 0; i < 11; i++) statuses.push((await new Client("", "").raw("/auth/login", "POST", { email: c.email, password: "wrong" }, { "CF-Connecting-IP": `ip-${i}` })).status);
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it("stores only hashes of passwords and session tokens", async () => {
    const c = await signUp();
    const row = await env.DB.prepare("SELECT u.password_hash, s.token_hash FROM users u JOIN sessions s ON s.user_id = u.id WHERE u.email = ?").bind(c.email).first();
    expect(JSON.stringify(row)).not.toContain(c.token);
    expect(row!.password_hash).toMatch(/^pbkdf2\$/);
  });

  it("changing the password signs out other devices", async () => {
    const c = await signUp();
    const other = new Client((await c.api("/auth/login", "POST", { email: c.email, password: "correct horse battery" })).token, c.email);
    expect(await c.api("/auth/sessions")).toHaveLength(2);
    await c.api("/auth/password", "POST", { current: "correct horse battery", next: "a different passphrase" });
    expect((await other.raw("/auth/me")).status).toBe(401);
    expect((await c.raw("/auth/me")).status).toBe(200);
  });

  it("deleting the account removes every row belonging to it", async () => {
    const c = await signUp();
    const { id } = await c.api("/auth/me");
    await c.api("/tasks", "POST", { title: "x" });
    await c.api("/memories", "POST", { category: "preference", content: "likes tea" });
    await expect(c.api("/auth/delete-account", "POST", { password: "wrong" })).rejects.toThrow("403");
    await c.api("/auth/delete-account", "POST", { password: "correct horse battery" });
    for (const t of ["sessions", "tasks", "memories", "memories_fts", "audit_log"]) {
      expect(await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE user_id = ?`).bind(id).first("n"), t).toBe(0);
    }
  });

  it("keeps users' data apart", async () => {
    const [a, b] = [await signUp(), await signUp()];
    const task = await a.api("/tasks", "POST", { title: "private" });
    const memory = await a.api("/memories", "POST", { category: "preference", content: "secret plan about pepper" });
    expect(await b.api("/tasks")).toEqual([]);
    expect(await b.api("/memories")).toEqual([]);
    expect((await b.raw(`/tasks/${task.id}/history`)).status).toBe(400);
    expect((await b.raw(`/tasks/${task.id}`, "PATCH", { title: "hacked" })).status).toBe(400);
    expect((await b.raw(`/memories/${memory.id}`, "DELETE")).status).toBe(400);
    const project = await a.api("/projects", "POST", { name: "Mk II" });
    expect((await b.raw("/tasks", "POST", { title: "x", projectId: project.id })).status).toBe(400);
  });
});

describe("crypto", () => {
  it("round-trips, and binds ciphertext to its owner", async () => {
    const box = await encrypt("token", env.CREDENTIALS_KEY, "google:a");
    expect(await decrypt(box, env.CREDENTIALS_KEY, "google:a")).toBe("token");
    await expect(decrypt(box, env.CREDENTIALS_KEY, "google:b")).rejects.toThrow();
  });
  it("verifies passwords", async () => {
    const h = await hashPassword("abc");
    expect([await verifyPassword("abc", h), await verifyPassword("abd", h)]).toEqual([true, false]);
  });
});
