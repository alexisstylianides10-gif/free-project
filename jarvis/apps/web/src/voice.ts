import { speak, transcribe } from "./api";
import { encodeWav, rms, stretch, takeSentences, Vad } from "./speech";

export type MicMode = "off" | "once" | "hold" | "handsfree";
const OUTPUT_RATE = 24_000;
const PREROLL = 10; // blocks kept from before speech was detected, so first syllables are not lost
const NO_SPEECH_MS = 8000;
const DEAD_MS = 2500;
const MIC = "microphone"; // which one to use is remembered on this device only
export const chosenMic = () => localStorage.getItem(MIC) ?? "";
export const chooseMic = (id: string) => (id ? localStorage.setItem(MIC, id) : localStorage.removeItem(MIC));
const WAKE = "listen-on-open"; // also this device only
export const listensOnOpen = () => localStorage.getItem(WAKE) === "1";
export const setListensOnOpen = (on: boolean) => (on ? localStorage.setItem(WAKE, "1") : localStorage.removeItem(WAKE));
const REASONS: Record<string, string> = {
  NotAllowedError: "The microphone is blocked. Click the icon beside the address bar and allow it. On Windows also check Settings, Privacy & security, Microphone.",
  NotFoundError: "I can't find a microphone. Plug one in, or turn it on in your system settings.",
  NotReadableError: "Another program is using the microphone, or it isn't responding.",
};
const MAX_BLOCKS = 5000; // about 3.5 minutes

/** Plays JARVIS's speech as it streams in, and can be cut off instantly. */
export class Speaker {
  readonly context = new AudioContext();
  readonly analyser = this.context.createAnalyser();
  private queue: Promise<void> = Promise.resolve();
  private abort = new AbortController();
  private playing = new Set<AudioBufferSourceNode>();
  private nextAt = 0;
  private pending = 0;
  speaking = false;

  constructor(private speed: () => number, private onChange: () => void, private onError: (message: string) => void) {
    this.analyser.fftSize = 256;
    this.analyser.connect(this.context.destination);
  }
  /** Browsers only allow sound after a tap or key press, so call this from one. */
  unlock() { if (this.context.state === "suspended") void this.context.resume(); }

  private update() {
    const speaking = this.pending > 0 || this.playing.size > 0;
    if (speaking !== this.speaking) { this.speaking = speaking; this.onChange(); }
  }

  say(text: string) {
    const { signal } = this.abort;
    this.pending++;
    this.update();
    // Fetch immediately but play in order, so the next sentence is ready when this one ends.
    const response = speak(text, signal);
    response.catch(() => {});
    this.queue = this.queue.then(async () => {
      if (signal.aborted) return;
      const speed = this.speed();
      if (speed !== 1) {
        const bytes = await (await response).arrayBuffer();
        if (!signal.aborted) this.play(stretch(new Int16Array(bytes, 0, bytes.byteLength >> 1), speed));
        return;
      }
      const reader = (await response).body!.getReader();
      let carry = new Uint8Array(0);
      for (;;) {
        const { done, value } = await reader.read();
        if (done || signal.aborted) break;
        const bytes = new Uint8Array(carry.length + value.length);
        bytes.set(carry); bytes.set(value, carry.length);
        const even = bytes.length & ~1;
        carry = bytes.slice(even);
        this.play(new Int16Array(bytes.buffer, 0, even / 2));
      }
    }).catch((e: Error) => { if (!signal.aborted) { this.stop(); this.onError(`I couldn't speak that. ${e.message}`); } })
      .finally(() => { if (!signal.aborted) { this.pending--; this.update(); } });
  }

  private play(pcm: Int16Array) {
    if (!pcm.length) return;
    const buffer = this.context.createBuffer(1, pcm.length, OUTPUT_RATE);
    buffer.getChannelData(0).set(Float32Array.from(pcm, (s) => s / 0x8000));
    const node = this.context.createBufferSource();
    node.buffer = buffer;
    node.connect(this.analyser);
    this.nextAt = Math.max(this.nextAt, this.context.currentTime + 0.06);
    node.start(this.nextAt);
    this.nextAt += buffer.duration;
    this.playing.add(node);
    node.onended = () => { this.playing.delete(node); this.update(); };
    this.update();
  }

  stop() {
    this.abort.abort();
    this.abort = new AbortController();
    this.queue = Promise.resolve();
    for (const node of this.playing) { node.onended = null; node.stop(); }
    this.playing.clear();
    this.pending = 0; this.nextAt = 0;
    this.update();
  }
}

/** Feeds a streaming reply to the speaker one sentence at a time. */
export class Narrator {
  private buffer = "";
  private read = 0;
  constructor(private speaker: Speaker) {}
  /** `text` is everything received so far. */
  update(text: string, final: boolean) {
    this.buffer += text.slice(this.read);
    this.read = text.length;
    const { ready, rest } = takeSentences(this.buffer, final);
    this.buffer = rest;
    for (const s of ready) this.speaker.say(s);
  }
}

export class Microphone {
  mode: MicMode = "off";
  level = 0;
  hearing = false;
  private context?: AudioContext;
  private stream?: MediaStream;
  private vad = new Vad();
  private blocks: Float32Array[] = [];
  private waited = 0;
  private total = 0;
  private loudest = 0;

  constructor(private on: { change(): void; speechStart(): void; text(text: string): void; error(message: string): void; jarvisSpeaking(): boolean; transcribing(busy: boolean): void }) {}

  async start(mode: Exclude<MicMode, "off">) {
    if (this.mode !== "off") { this.mode = mode; this.on.change(); return; }
    if (!navigator.mediaDevices?.getUserMedia) { this.on.error("This browser can't use the microphone here. Open JARVIS over HTTPS."); return; }
    this.mode = mode;
    this.on.change();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1, ...(chosenMic() && { deviceId: chosenMic() }) } });
      if ((this.mode as MicMode) === "off") { stream.getTracks().forEach((t) => t.stop()); return; } // released while the permission prompt was open
      this.stream = stream;
      const context = this.context = new AudioContext();
      void context.resume(); // opened by voice there was no tap; browsers may allow it anyway while the microphone is on
      await context.audioWorklet.addModule("/capture-worklet.js");
      const node = new AudioWorkletNode(context, "capture");
      node.port.onmessage = (e: MessageEvent<Float32Array>) => this.block(e.data, context.sampleRate);
      context.createMediaStreamSource(stream).connect(node);
      this.vad = new Vad(); this.blocks = []; this.waited = this.total = this.loudest = 0;
    } catch (e) {
      this.close();
      this.on.error(REASONS[(e as Error).name] ?? "I couldn't open the microphone.");
    }
  }

  get name() { return this.stream?.getAudioTracks()[0]?.label || "the microphone"; }
  /** Whether the browser is holding the sound back until somebody taps. */
  get blocked() { return this.context?.state === "suspended"; }
  unlock() { void this.context?.resume(); }

  private block(samples: Float32Array, rate: number) {
    if (this.mode === "off") return;
    const ms = samples.length / rate * 1000, level = rms(samples);
    this.level = this.level * 0.6 + Math.min(1, level * 8) * 0.4;
    this.blocks.push(samples);
    this.loudest = Math.max(this.loudest, level);
    // A working microphone always hisses a little. Nothing at all means it is muted or the wrong one.
    if (this.total < DEAD_MS && (this.total += ms) >= DEAD_MS && this.loudest < 1e-5) {
      const name = this.name;
      this.close();
      this.on.error(`No sound at all is coming from ${name}. Check that it isn't muted, or choose another microphone in Settings.`);
      return;
    }
    if (this.mode === "hold") { this.hearing = true; if (this.blocks.length > MAX_BLOCKS) this.finish(); return; }
    // Demand a louder voice while JARVIS is talking, so echo does not interrupt it.
    const event = this.vad.push(level, ms, this.on.jarvisSpeaking() ? 2.5 : 1);
    if (event === "start") { this.hearing = true; this.on.speechStart(); this.on.change(); }
    if (event === "end" || this.blocks.length > MAX_BLOCKS) { this.finish(); return; }
    if (!this.vad.speaking) {
      this.blocks = this.blocks.slice(-PREROLL);
      this.waited += ms;
      if (this.mode === "once" && this.waited > NO_SPEECH_MS) { const name = this.name; this.close(); this.on.error(`I didn't hear you through ${name}. If that is the wrong microphone, choose another in Settings.`); }
    }
  }

  /** Ends the current utterance and sends it. Hands-free keeps listening afterwards. */
  finish() {
    const { blocks } = this, rate = this.context?.sampleRate ?? 48_000, heard = this.hearing;
    this.blocks = []; this.hearing = false; this.vad.reset();
    if (this.mode !== "handsfree") this.close(); else this.on.change();
    if (!heard || blocks.length < 6) return;
    this.on.transcribing(true);
    transcribe(encodeWav(blocks, rate)).then(({ text }) => { if (text) this.on.text(text); else this.on.error("I didn't catch that."); }, (e: Error) => this.on.error(e.message))
      .finally(() => this.on.transcribing(false));
  }

  close() {
    this.mode = "off"; this.hearing = false; this.level = 0; this.blocks = [];
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.context?.close();
    this.stream = this.context = undefined;
    this.on.change();
  }
}
