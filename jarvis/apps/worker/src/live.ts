import { z } from "zod";
import { isEcho, isGoodbye, isHush, speakable, takeSentences } from "./spoken";
import type { LiveEvent, User } from "./shared";

/** What the user's hub does for a live conversation. Everything slow happens in `prepare`, while the user is still talking. */
export interface LiveHost<Prepared> {
  prepare(conversationId: string): Promise<Prepared>;
  /** Starts on an answer to what the user has probably finished saying. Nothing it does can be noticed until `converse` takes it over. */
  anticipate(text: string, ready: Prepared): Prepared;
  /** The user went on talking, so that answer is not wanted. */
  drop(ready: Prepared): void;
  /** Answers one spoken turn. `say` receives the reply as it is written. */
  converse(conversationId: string, text: string, ready: Prepared | null, say: (delta: string, final: boolean) => void): Promise<void>;
  /** Whether a reply is still being written in this conversation. */
  busy(conversationId: string): boolean;
  stop(conversationId: string): Promise<void>;
}

/** The same words, however they were punctuated. */
const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const BYTES_PER_SECOND = 48_000; // 24 kHz, 16 bit, mono
const IDLE_MS = 5 * 60_000;
/** The speech service accepts 20 flushes a minute, so after the opening sentence they are rationed by size. */
const FLUSHES_PER_MINUTE = 17;

/**
 * One spoken conversation with one device: sound comes in, sound goes out, and either side can interrupt.
 * Deepgram Flux hears where a turn ends, Claude answers, and Aura speaks each sentence as soon as it is written.
 */
export class LiveSession<Prepared> {
  private ears?: WebSocket;
  private voice?: Promise<WebSocket>;
  private prepared: Promise<Prepared | null> | null = null;
  private guess: { text: string; ready: Promise<Prepared | null> } | null = null;
  private turn = 0; // raised whenever JARVIS must fall silent, so that late words of an old reply are dropped
  private buffer = "";
  private opened = false; // whether this reply has begun to be spoken
  private flushes: number[] = [];
  private queue: Promise<void> = Promise.resolve();
  private clearing = 0;
  private audibleUntil = 0;
  private recent = ""; // what JARVIS said lately, to recognise its own echo
  private taking = false; // the user has the floor
  private idle?: ReturnType<typeof setTimeout>;
  private closed = false;
  private pace = { from: 0, words: 0, sound: 0 }; // how quickly the present answer began

  constructor(private ws: WebSocket, private env: Env, public user: User, private conversationId: string, private host: LiveHost<Prepared>, private onClose: () => void) {}

  async open() {
    this.ws.addEventListener("message", ({ data }) => { if (typeof data === "string") this.control(data); else this.hear(data as ArrayBuffer | Blob); });
    this.ws.addEventListener("close", () => this.close());
    this.ws.addEventListener("error", () => this.close());
    this.rest();
    void this.mouth().catch(() => {}); // ready before it is needed
    try {
      const res = await this.env.AI.run(this.env.LISTEN_MODEL, { encoding: "linear16", sample_rate: "16000", eager_eot_threshold: "0.4", eot_threshold: "0.6", eot_timeout_ms: "1800", keyterm: "JARVIS" }, { websocket: true });
      const ears = res.webSocket;
      if (!ears) throw new Error(`Listening failed (${res.status})`);
      if (this.closed) { ears.accept(); ears.close(); return; }
      ears.accept();
      ears.addEventListener("message", ({ data }) => { if (typeof data === "string") this.heard(data); });
      ears.addEventListener("close", ({ code, reason }) => { if (!this.closed) this.fail(`listening closed: ${code} ${reason}`); });
      this.ears = ears;
      this.send({ type: "ready" });
    } catch (error) { this.fail(String(error)); }
  }

  /** The settings changed during the conversation. A new voice takes over with the next words; those already on their way are let out. */
  use(user: User) {
    const before = this.voice, changed = user.settings.voice !== this.user.settings.voice;
    this.user = user;
    if (!changed) return;
    this.voice = undefined;
    void before?.then((v) => setTimeout(() => v.close(), 5000), () => {});
    void this.mouth().catch(() => {});
  }

  close(code = 1000, reason = "") {
    if (this.closed) return;
    this.closed = true;
    this.reconsider();
    clearTimeout(this.idle);
    try { this.ears?.close(); } catch { /* already closed */ }
    void this.voice?.then((v) => v.close(), () => {});
    try { this.ws.close(code, reason); } catch { /* already closed */ }
    this.onClose();
  }

  private send(event: LiveEvent) { try { this.ws.send(JSON.stringify(event)); } catch { this.close(); } }
  private fail(detail: string) {
    console.error(JSON.stringify({ event: "live.failed", detail }));
    this.close(4002, "Voice service unavailable");
  }
  /** An open line costs money by the minute, so a silent one is hung up. */
  private rest() { clearTimeout(this.idle); this.idle = setTimeout(() => this.close(4003, "Idle"), IDLE_MS); }

  private control(data: string) {
    let message: { type?: string; id?: unknown };
    try { message = JSON.parse(data) as typeof message; } catch { return; }
    if (message.type === "conversation") if (z.uuid().safeParse(message.id).success) { this.hush(); this.conversationId = message.id as string; this.prepared = null; }
    if (message.type === "hush") this.hush();
  }
  private hear(data: ArrayBuffer | Blob) {
    if (data instanceof Blob) void data.arrayBuffer().then((d) => this.ears?.send(d));
    else this.ears?.send(data);
  }

  // ── The user ────────────────────────────────────────────
  private heard(data: string) {
    let e: { event?: string; transcript?: string };
    try { e = JSON.parse(data) as typeof e; } catch { return; }
    const text = e.transcript?.trim() ?? "";
    switch (e.event) {
      case "StartOfTurn": case "Update": case "TurnResumed":
        if (!text) return;
        if (!this.taking) {
          if (this.speaking && isEcho(text, this.recent)) return;
          this.taking = true;
          this.hush();
          this.send({ type: "hearing" });
          if (!this.host.busy(this.conversationId)) this.prepared = this.host.prepare(this.conversationId).catch(() => null);
        }
        if (this.guess && plain(text) !== this.guess.text) this.reconsider();
        this.send({ type: "heard", text });
        break;
      case "EagerEndOfTurn": {
        const { prepared } = this;
        if (!text || !this.taking || !prepared || isGoodbye(text) || isHush(text)) return;
        this.reconsider();
        const guess: NonNullable<typeof this.guess> = this.guess = { text: plain(text), ready: prepared.then((p) => p && this.guess === guess ? this.host.anticipate(text, p) : p) };
        guess.ready.catch(() => {});
        break;
      }
      case "EndOfTurn": {
        const mine = this.taking;
        this.taking = false;
        if (!text || (!mine && this.speaking && isEcho(text, this.recent))) { if (mine) this.send({ type: "quiet" }); return; }
        this.rest();
        void this.answer(text);
      }
    }
  }

  /** Drops an answer begun too soon. */
  private reconsider() {
    const { guess } = this;
    this.guess = null;
    void guess?.ready.then((p) => p && this.host.drop(p), () => {});
  }

  private async answer(text: string) {
    this.hush();
    const { guess } = this, ahead = guess?.text === plain(text);
    if (ahead) this.guess = null; else this.reconsider();
    const turn = this.turn, ready = ahead ? guess!.ready.catch(() => null) : this.prepared;
    this.prepared = null;
    if (isGoodbye(text)) return this.close(4000, "Goodbye");
    if (isHush(text)) {
      this.send({ type: "quiet" });
      await this.host.stop(this.conversationId);
      return;
    }
    this.send({ type: "said", text });
    this.pace = { from: Date.now(), words: 0, sound: 0 };
    this.buffer = ""; this.opened = false;
    try {
      await this.host.converse(this.conversationId, text, await ready, (delta, final) => { if (turn === this.turn) this.speak(delta, final); });
    } catch (error) {
      console.error(JSON.stringify({ event: "live.turn_failed", error: error instanceof Error ? error.stack : String(error) }));
      this.send({ type: "error", message: "Something went wrong while I was answering. Please say that again." });
    }
  }

  // ── JARVIS ──────────────────────────────────────────────
  private get speaking() { return Date.now() < this.audibleUntil + 400; }

  /** Falls silent at once, here and on the device. */
  private hush() {
    this.turn++;
    this.buffer = "";
    if (!this.speaking && !this.opened) return;
    this.opened = false;
    this.audibleUntil = 0;
    this.send({ type: "hush" });
    if (this.voice) { this.clearing++; void this.voice.then((v) => v.send(JSON.stringify({ type: "Clear" })), () => {}); }
  }

  private speak(delta: string, final: boolean) {
    if (!this.user.settings.speakReplies) return;
    this.buffer += delta;
    // The opening goes out at the first pause, however short it is: that is what makes the answer feel immediate.
    const now = Date.now();
    this.flushes = this.flushes.filter((t) => now - t < 60_000);
    const least = !this.opened ? 2 : this.flushes.length < 6 ? 60 : this.flushes.length < FLUSHES_PER_MINUTE ? 180 : Infinity;
    let { ready, rest } = takeSentences(this.buffer, final, least);
    const pause = !this.opened && !ready.length && /^[\s\S]{10,}?[a-z][,:;](?=\s)/i.exec(this.buffer);
    if (pause) { ready = [pause[0]]; rest = this.buffer.slice(pause[0].length); }
    this.buffer = rest;
    if (!ready.length) return;
    if (!this.opened) this.pace.words = now - this.pace.from;
    this.opened = true;
    this.flushes.push(now);
    const text = ready.map(speakable).join(" ");
    this.recent = `${this.recent} ${text}`.slice(-1500);
    const turn = this.turn;
    void this.mouth().then((v) => {
      if (turn !== this.turn) return;
      for (let i = 0; i < text.length; i += 1500) v.send(JSON.stringify({ type: "Speak", text: text.slice(i, i + 1500) }));
      v.send(JSON.stringify({ type: "Flush" }));
    }).catch(() => this.recite(text, turn));
  }

  /** The plainer way to speak: one request a sentence, fetched ahead and played in order. */
  private recite(text: string, turn: number) {
    const sound = this.env.AI.run(this.env.SPEECH_MODEL, { text, speaker: this.user.settings.voice, encoding: "linear16", container: "none", sample_rate: 24_000 }, { returnRawResponse: true });
    sound.catch(() => {});
    this.queue = this.queue.then(async () => {
      if (turn !== this.turn) return;
      const res = await sound;
      if (!res.ok || !res.body) throw new Error(`Speech failed (${res.status})`);
      let odd = new Uint8Array(0);
      for await (const chunk of res.body as ReadableStream<Uint8Array>) {
        if (turn !== this.turn) return;
        const bytes = new Uint8Array(odd.length + chunk.length), even = bytes.length & ~1;
        bytes.set(odd); bytes.set(chunk, odd.length);
        odd = bytes.slice(even);
        this.play(bytes.slice(0, even).buffer);
      }
    }).catch((error: unknown) => {
      console.error(JSON.stringify({ event: "live.speech_failed", error: String(error) }));
      if (turn === this.turn) this.send({ type: "speak", text }); // the device reads it out itself
    });
  }
  private play(sound: ArrayBuffer) {
    if (!this.pace.sound) { this.pace.sound = Date.now() - this.pace.from; console.log(JSON.stringify({ event: "live.pace", words: this.pace.words, sound: this.pace.sound })); }
    this.audibleUntil = Math.max(Date.now(), this.audibleUntil) + sound.byteLength / BYTES_PER_SECOND * 1000 / this.user.settings.speed;
    try { this.ws.send(sound); } catch { this.close(); }
  }

  /** The line to the speech service, opened again if it has dropped. */
  private mouth(): Promise<WebSocket> {
    if (this.voice) return this.voice;
    const line: Promise<WebSocket> = (async () => {
      const res = await this.env.AI.run(this.env.SPEECH_MODEL, { speaker: this.user.settings.voice, encoding: "linear16", sample_rate: "24000" } as never, { websocket: true });
      const v = res.webSocket;
      if (!v) { console.warn(JSON.stringify({ event: "live.speech_line", status: res.status, detail: (await res.text()).slice(0, 500) })); throw new Error("no line"); }
      v.binaryType = "arraybuffer";
      v.accept();
      this.clearing = 0;
      const gone = () => { if (this.voice === line) this.voice = undefined; };
      v.addEventListener("close", gone);
      v.addEventListener("error", gone);
      v.addEventListener("message", ({ data }) => {
        if (typeof data === "string") {
          const { type } = JSON.parse(data) as { type?: string };
          if (type === "Cleared") this.clearing = Math.max(0, this.clearing - 1);
          if (type === "Warning" || type === "Error") console.warn(JSON.stringify({ event: "live.speech", detail: data.slice(0, 300) }));
          return;
        }
        if (this.clearing) return; // the end of something that was interrupted
        this.play(data as ArrayBuffer);
      });
      return v;
    })().catch((error: unknown) => { if (this.voice === line) this.voice = undefined; throw error; });
    return this.voice = line;
  }
}
