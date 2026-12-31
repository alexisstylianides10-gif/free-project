import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { asDevice, body, requireUser, type App } from "./session";
import { allow } from "./lib/db";
import { VOICES, type Voice } from "./shared";

const MAX_AUDIO = 15 * 1024 * 1024;
const HOUR = 3600_000;

/** Speaks `text` with Deepgram's Aura on Workers AI, streamed as raw PCM16 mono 24 kHz. Speed is applied by the player. */
async function speech(env: Env, speaker: Voice, text: string): Promise<ReadableStream> {
  const res = await env.AI.run(env.SPEECH_MODEL, { text, speaker, encoding: "linear16", container: "none", sample_rate: 24_000 }, { returnRawResponse: true });
  if (!res.ok || !res.body) throw new Error(`Speech failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  return res.body;
}

function failed(error: unknown): never {
  console.error(JSON.stringify({ event: "voice.failed", error: String(error) }));
  throw new HTTPException(502, { message: "Cloudflare's voice service did not respond. Check that Workers AI is available on your account." });
}

export const voiceRoutes = new Hono<App>()
  .use("/*", requireUser)
  /** A live conversation: microphone sound in, JARVIS's voice out, on one connection. */
  .get("/live", async (c) => {
    if (c.req.header("Upgrade") !== "websocket") throw new HTTPException(426, { message: "Expected a WebSocket" });
    const { id } = c.get("user");
    if (!(await allow(c.env, `live:${id}`, 240, HOUR))) throw new HTTPException(429, { message: "Voice limit reached for this hour" });
    // The device names the conversation, so that both sides know it from the first word. It need not exist yet.
    const { data: conversation } = z.uuid().safeParse(c.req.query("conversation"));
    if (!conversation) throw new HTTPException(400, { message: "Which conversation?" });
    return c.env.HUB.getByName(id).fetch(asDevice(c, { "X-Live": conversation }));
  })
  .post("/transcribe", async (c) => {
    if (!(await allow(c.env, `stt:${c.get("user").id}`, 400, HOUR))) throw new HTTPException(429, { message: "Voice limit reached for this hour" });
    if (Number(c.req.header("Content-Length") ?? MAX_AUDIO + 1) > MAX_AUDIO) throw new HTTPException(413, { message: "That recording is too long" });
    const contentType = c.req.header("Content-Type")?.split(";")[0] ?? "";
    if (!["audio/webm", "audio/mp4", "audio/ogg", "audio/wav", "audio/mpeg"].includes(contentType)) throw new HTTPException(415, { message: "Unsupported audio format" });
    const audio = await c.req.arrayBuffer();
    if (!audio.byteLength) throw new HTTPException(400, { message: "That recording is empty" });
    try {
      const out = await c.env.AI.run(c.env.TRANSCRIBE_MODEL, { audio: { body: new Response(audio).body!, contentType }, language: "en", smart_format: true, keyterm: "JARVIS" });
      return c.json({ text: out.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim() ?? "" });
    } catch (error) { failed(error); }
  })
  .post("/speak", async (c) => {
    if (!(await allow(c.env, `tts:${c.get("user").id}`, 1500, HOUR))) throw new HTTPException(429, { message: "Voice limit reached for this hour" });
    const { text, voice } = await body(c, z.object({ text: z.string().trim().min(1).max(2000), voice: z.enum(VOICES).optional() })); // `voice`: to hear one before choosing it
    try {
      return new Response(await speech(c.env, voice ?? c.get("user").settings.voice, text), { headers: { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" } });
    } catch (error) { failed(error); }
  });
