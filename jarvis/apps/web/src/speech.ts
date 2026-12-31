/** Pure helpers for sound: no browser APIs, so they are unit tested. */

const FLOOR_MS = 4000;

/**
 * Detects the start and end of speech from loudness relative to the room. Microphones differ by a factor of twenty or more, so
 * the background level is the quietest moment of the last few seconds: even while somebody talks there are gaps between words.
 */
export class Vad {
  private recent: { rms: number; ms: number }[] = [];
  private span = 0;
  private loud = 0;
  private quiet = 0;
  speaking = false;
  constructor(private silenceMs = 1100, private onsetMs = 120) {}

  push(rms: number, ms: number, boost = 1): "start" | "end" | null {
    this.recent.push({ rms, ms });
    this.span += ms;
    while (this.span - this.recent[0]!.ms > FLOOR_MS) this.span -= this.recent.shift()!.ms;
    const floor = this.recent.reduce((least, r) => Math.min(least, r.rms), Infinity);
    const threshold = Math.max(0.0025, floor * 3) * boost;
    const isLoud = rms > (this.speaking ? threshold * 0.6 : threshold);
    if (isLoud) { this.loud += ms; this.quiet = 0; } else { this.quiet += ms; if (!this.speaking) this.loud = 0; }
    if (!this.speaking && this.loud >= this.onsetMs) { this.speaking = true; return "start"; }
    if (this.speaking && this.quiet >= this.silenceMs) { this.speaking = false; this.loud = 0; return "end"; }
    return null;
  }
  reset() { this.speaking = false; this.loud = this.quiet = 0; }
}

export const rms = (samples: Float32Array) => Math.sqrt(samples.reduce((s, x) => s + x * x, 0) / (samples.length || 1));

/**
 * Speeds speech up or slows it down without changing its pitch, by overlapping frames where the waveform lines up (WSOLA).
 * Works on speech as it streams in, holding back only the few hundredths of a second it still has to blend.
 */
export class Stretcher {
  private input = new Float32Array(0);
  private tail: Float32Array | null = null;
  private position = 0; // where the next frame would ideally start, within input
  private previous = 0;
  constructor(private speed: number, private half = 480, private search = 240) {}

  push(pcm: Int16Array): Int16Array {
    if (this.speed === 1) return pcm;
    const { half, search } = this;
    const input = new Float32Array(this.input.length + pcm.length);
    input.set(this.input); input.set(pcm, this.input.length);
    const out: Float32Array[] = [];
    while (Math.round(this.position) + search + half * 2 <= input.length) {
      let start = Math.round(this.position);
      if (this.tail) {
        const natural = this.previous + half; // where the last frame would have carried on
        let best = -Infinity, at = start;
        for (let s = Math.max(0, start - search); s <= start + search; s += 4) {
          let score = 0;
          for (let i = 0; i < half; i += 4) score += input[s + i]! * input[natural + i]!;
          if (score > best) { best = score; at = s; }
        }
        start = at;
      }
      const piece = new Float32Array(half), tail = new Float32Array(half);
      for (let i = 0; i < half; i++) {
        const fade = 0.5 - 0.5 * Math.cos(Math.PI * i / half);
        piece[i] = this.tail ? this.tail[i]! + input[start + i]! * fade : input[start + i]!;
        tail[i] = input[start + half + i]! * (1 - fade);
      }
      out.push(piece);
      this.tail = tail; this.previous = start;
      this.position += half * this.speed;
    }
    const drop = Math.max(0, Math.min(this.previous, Math.round(this.position) - search));
    this.input = input.slice(drop);
    this.position -= drop; this.previous -= drop;
    return toPcm(out);
  }
  /** What was held back. Call once at the end. */
  flush(): Int16Array {
    const pcm = this.tail ? toPcm([this.tail]) : new Int16Array(0);
    this.tail = null; this.input = new Float32Array(0); this.position = this.previous = 0;
    return pcm;
  }
}
const toPcm = (parts: Float32Array[]) => {
  const out = new Int16Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) for (const v of p) out[at++] = Math.max(-0x8000, Math.min(0x7fff, Math.round(v)));
  return out;
};

/** Turns the microphone's samples into the 16 kHz PCM the live transcriber wants, piece by piece. */
export class Downsampler {
  private rest = new Float32Array(0);
  private offset = 0;
  constructor(private inputRate: number, private rate = 16_000) {}
  push(samples: Float32Array): Int16Array<ArrayBuffer> {
    const ratio = this.inputRate / this.rate;
    const all = new Float32Array(this.rest.length + samples.length);
    all.set(this.rest); all.set(samples, this.rest.length);
    const count = Math.max(0, Math.floor((all.length - this.offset) / ratio)), out = new Int16Array(count);
    for (let i = 0; i < count; i++) {
      const from = Math.floor(this.offset + i * ratio), to = Math.max(from + 1, Math.floor(this.offset + (i + 1) * ratio));
      let sum = 0;
      for (let j = from; j < to; j++) sum += all[j] ?? 0;
      const v = Math.max(-1, Math.min(1, sum / (to - from)));
      out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
    const used = this.offset + count * ratio, whole = Math.floor(used);
    this.rest = all.slice(whole); this.offset = used - whole;
    return out;
  }
}

/** Mono 16-bit WAV at 16 kHz, averaging samples down from the device's rate. */
export function encodeWav(blocks: Float32Array[], inputRate: number, rate = 16_000): Blob {
  const total = blocks.reduce((n, b) => n + b.length, 0);
  const all = new Float32Array(total);
  let at = 0;
  for (const b of blocks) { all.set(b, at); at += b.length; }
  const ratio = inputRate / rate, length = Math.floor(total / ratio);
  const view = new DataView(new ArrayBuffer(44 + length * 2));
  const text = (offset: number, s: string) => [...s].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  text(0, "RIFF"); view.setUint32(4, 36 + length * 2, true); text(8, "WAVEfmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, "data"); view.setUint32(40, length * 2, true);
  for (let i = 0; i < length; i++) {
    const from = Math.floor(i * ratio), to = Math.max(from + 1, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = from; j < to; j++) sum += all[j] ?? 0;
    const v = Math.max(-1, Math.min(1, sum / (to - from)));
    view.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  return new Blob([view.buffer], { type: "audio/wav" });
}
