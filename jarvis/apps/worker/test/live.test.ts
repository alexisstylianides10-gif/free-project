import { afterEach, expect, it, vi } from "vitest";
import { LiveSession, type LiveHost } from "../src/live";
import type { LiveEvent, User } from "../src/shared";

const until = async (what: () => unknown) => { for (let i = 0; i < 200; i++) { if (what()) return; await new Promise((r) => setTimeout(r, 10)); } throw new Error("never happened"); };
const pair = () => { const { 0: near, 1: far } = new WebSocketPair(); far.accept(); return { near, far }; };
const settings = { speakReplies: true, voice: "draco", speed: 1 };
let session: LiveSession<string> | undefined;
afterEach(() => { session?.close(); vi.restoreAllMocks(); });

/** A live conversation with stand-ins for Flux, Aura and Claude. */
async function begin({ voice = true, ears = true } = {}) {
  const device = pair(), flux = pair(), aura = pair();
  device.near.accept();
  const events: LiveEvent[] = [], asked: string[] = [], toAura: { type: string; text?: string }[] = [], sound: number[] = [];
  let closed: number | undefined, finish = () => {};
  device.far.addEventListener("message", ({ data }) => { if (typeof data === "string") events.push(JSON.parse(data)); else sound.push((data as ArrayBuffer).byteLength); });
  device.far.addEventListener("close", ({ code }) => { closed = code; });
  aura.far.addEventListener("message", ({ data }) => {
    const m = JSON.parse(data as string); toAura.push(m);
    if (m.type === "Flush") aura.far.send(new ArrayBuffer(48_000)); // one second
    if (m.type === "Clear") aura.far.send(JSON.stringify({ type: "Cleared" }));
  });
  const env = { LISTEN_MODEL: "flux", SPEECH_MODEL: "aura", AI: { run: async (model: string, _: unknown, how: { websocket?: boolean }) => {
    if (model === "flux") return ears ? { webSocket: flux.near } : new Response("no", { status: 400 });
    return how.websocket && voice ? { webSocket: aura.near } : how.websocket ? new Response("no", { status: 400 }) : new Response(new Uint8Array(9600));
  } } } as unknown as Env;
  const stopped: string[] = [], thought: string[] = [], dropped: string[] = [];
  const host: LiveHost<string> = {
    prepare: async () => "ready", anticipate: (text) => { thought.push(text); return "early"; }, drop: (p) => { if (p === "early") dropped.push(p); }, busy: () => false, stop: async (id) => { stopped.push(id); },
    async converse(_, text, ready, say) {
      asked.push(`${ready}:${text}`);
      say("You have three meetings tomorrow. ", false);
      await new Promise<void>((r) => { finish = r; if (!text.includes("long")) r(); });
      say("The first is with Pepper.", true);
    },
  };
  session = new LiveSession(device.near, env, { settings } as User, "c1", host, () => {});
  await session.open();
  const flow = (event: string, transcript = "") => flux.far.send(JSON.stringify({ event, transcript }));
  return { events, asked, toAura, sound, flow, stopped, thought, dropped, closed: () => closed, finish: () => finish(), types: () => events.map((e) => e.type) };
}
const turn = (s: Awaited<ReturnType<typeof begin>>, text: string) => { s.flow("StartOfTurn", text.split(" ")[0]); s.flow("Update", text); s.flow("EndOfTurn", text); };

it("answers a spoken turn and speaks the first sentence before the rest is written", async () => {
  const s = await begin();
  await until(() => s.types().includes("ready"));
  turn(s, "Tell me the long version");
  await until(() => s.sound.length === 1);
  expect(s.asked).toEqual(["ready:Tell me the long version"]);
  expect(s.toAura).toEqual([{ type: "Speak", text: "You have three meetings tomorrow." }, { type: "Flush" }]);
  expect(s.events).toContainEqual({ type: "said", text: "Tell me the long version" });
  s.finish();
  await until(() => s.sound.length === 2);
});

it("falls silent when interrupted and drops the rest of the old reply, but not for its own echo", async () => {
  const s = await begin();
  turn(s, "Tell me the long version");
  await until(() => s.sound.length === 1);
  s.flow("StartOfTurn", "three meetings"); s.flow("EndOfTurn", "three meetings tomorrow");
  await new Promise((r) => setTimeout(r, 30));
  expect(s.types()).not.toContain("hush");
  s.flow("StartOfTurn", "Actually"); s.flow("Update", "Actually just the first");
  await until(() => s.types().includes("hush"));
  s.finish();
  await new Promise((r) => setTimeout(r, 30));
  expect(s.sound).toHaveLength(1);
  expect(s.toAura.at(-1)).toEqual({ type: "Clear" });
  s.flow("EndOfTurn", "Actually just the first");
  await until(() => s.asked.length === 2 && s.sound.length > 1);
});

it("stops when told to and hangs up on goodbye", async () => {
  const s = await begin();
  turn(s, "Stop.");
  await until(() => s.stopped.length);
  turn(s, "Goodbye Jarvis.");
  await until(() => s.closed());
  expect(s.closed()).toBe(4000);
  expect(s.asked).toEqual([]);
});

it("still speaks without the speech line, and says so when it can't listen at all", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {}); vi.spyOn(console, "error").mockImplementation(() => {});
  const s = await begin({ voice: false });
  turn(s, "What's on tomorrow?");
  await until(() => s.sound.length >= 2);
  const deaf = await begin({ ears: false });
  await until(() => deaf.closed());
  expect(deaf.closed()).toBe(4002);
});

it("starts thinking before it is sure the user has finished, and thinks again if they had not", async () => {
  const s = await begin();
  s.flow("StartOfTurn", "Open"); s.flow("EagerEndOfTurn", "Open Spotify");
  await until(() => s.thought.length === 1);
  s.flow("TurnResumed", "Open Spotify and"); s.flow("Update", "Open Spotify and play jazz");
  await until(() => s.dropped.length === 1);
  s.flow("EagerEndOfTurn", "Open Spotify and play jazz"); s.flow("EndOfTurn", "Open Spotify, and play jazz.");
  await until(() => s.asked.length === 1);
  expect(s.asked).toEqual(["early:Open Spotify, and play jazz."]);
  expect([s.thought.length, s.dropped.length]).toEqual([2, 1]);
  // Words that changed at the last moment are answered afresh.
  s.flow("StartOfTurn", "Call"); s.flow("EagerEndOfTurn", "Call Anna"); s.flow("EndOfTurn", "Call Hannah");
  await until(() => s.asked.length === 2);
  expect(s.asked[1]).toBe("ready:Call Hannah");
  expect(s.dropped).toHaveLength(2);
});
