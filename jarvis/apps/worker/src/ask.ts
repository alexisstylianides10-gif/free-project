import { Hono } from "hono";
import { z } from "zod";
import { randomToken, sha256 } from "./lib/crypto";
import { allow, audit } from "./lib/db";
import { MINUTE, requireUser, type App } from "./session";

const FOLLOW_UP_MS = 30 * MINUTE;
/** Apple's request action gives up after about a minute. */
const WAIT_MS = 45_000;

/** Markdown is for reading; this is read out. */
export const speakable = (text: string) => text
  .replace(/```[\s\S]*?```/g, " ").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/^\s*(#+|>|[-*+]|\d+\.)\s+/gm, "").replace(/[*_`|]+/g, "").replace(/\n{2,}/g, "\n").trim();

/** Voice from an Apple Shortcut. Everything answers in plain words, errors too, because the phone reads out whatever comes back. */
export const askRoutes = new Hono<App>()
  .post("/", async (c) => {
    const token = c.req.header("Authorization")?.match(/^Bearer (.+)$/)?.[1];
    const key = token && await c.env.DB.prepare("SELECT user_id, conversation_id, last_used_at FROM ask_keys WHERE token_hash = ?").bind(await sha256(token.trim())).first<{ user_id: string; conversation_id: string | null; last_used_at: number | null }>();
    if (!key) return c.text("This shortcut's key no longer works. Make a new one in JARVIS, under Devices.", 401);
    const input = z.object({ text: z.string().trim().min(1).max(4000) }).safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.text("I didn't hear anything.", 400);
    const { user_id: userId } = key, now = Date.now();
    if (!(await allow(c.env, `chat:${userId}`, 200, 60 * MINUTE))) return c.text("You have reached the message limit for this hour.", 429);

    const recent = key.conversation_id && now - (key.last_used_at ?? 0) < FOLLOW_UP_MS
      && await c.env.DB.prepare("SELECT 1 FROM conversations WHERE id = ? AND user_id = ?").bind(key.conversation_id, userId).first();
    const conversationId = recent ? key.conversation_id! : crypto.randomUUID();
    if (!recent) await c.env.DB.prepare("INSERT INTO conversations (id, user_id, title, created_at, updated_at) VALUES (?,?,?,?,?)").bind(conversationId, userId, input.data.text.replace(/\s+/g, " ").slice(0, 70), now, now).run();
    await c.env.DB.prepare("UPDATE ask_keys SET conversation_id = ?, last_used_at = ? WHERE user_id = ?").bind(conversationId, now, userId).run();
    const opens = c.req.query("open") !== undefined; // this kind of shortcut also opens what JARVIS sets up
    try {
      const { say, open } = await c.env.HUB.getByName(userId).ask(userId, conversationId, input.data.text, WAIT_MS, opens);
      const words = speakable(say) || "Done.";
      return opens ? c.json({ say: words, open }) : c.text(words);
    } catch (error) {
      console.error(JSON.stringify({ event: "ask.failed", error: String(error) }));
      return c.text("Something went wrong on the server.", 500);
    }
  })
  .use("/*", requireUser)
  .get("/key", async (c) => c.json(await c.env.DB.prepare("SELECT created_at AS createdAt, last_used_at AS lastUsedAt FROM ask_keys WHERE user_id = ?").bind(c.get("user").id).first()))
  .post("/key", async (c) => {
    const token = randomToken(), { id } = c.get("user");
    await c.env.DB.prepare("INSERT OR REPLACE INTO ask_keys (user_id, token_hash, created_at) VALUES (?,?,?)").bind(id, await sha256(token), Date.now()).run();
    await audit(c.env, id, "shortcut_key.created", "ok");
    return c.json({ key: token }, 201);
  })
  .delete("/key", async (c) => {
    await c.env.DB.prepare("DELETE FROM ask_keys WHERE user_id = ?").bind(c.get("user").id).run();
    return c.json({ ok: true });
  });
