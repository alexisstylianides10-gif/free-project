/** Pure helpers for voice: no browser APIs, so they are unit tested. */

/** Markdown → what should be said aloud. */
export function speakable(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/^\s*\|?[\s:|-]+\|?\s*$/gm, "")
    .replace(/^\s*(#{1,6}|[-*+]|>)\s+/gm, "")
    .replace(/[*_`~|]/g, "")
    .replace(/\s+/g, " ").trim();
}

/** Cuts finished sentences off the front of streaming text so speech can begin before the reply ends. */
export function takeSentences(buffer: string, final: boolean): { ready: string[]; rest: string } {
  if ((buffer.match(/```/g)?.length ?? 0) % 2 && !final) return { ready: [], rest: buffer };
  const ready: string[] = [];
  let start = 0;
  for (const m of buffer.matchAll(/[.!?…]["')\]*_]*(?=\s)|\n/g)) {
    const end = m.index + m[0].length;
    const piece = buffer.slice(start, end);
    if (m[0] === "." && /\b(Mr|Mrs|Ms|Dr|St|vs|e\.g|i\.e|\d)\.$/.test(piece)) continue;
    // Join very short sentences to the next one: each request to the speech service adds a small pause.
    if (speakable(piece).length < 24 && m[0] !== "\n") continue;
    ready.push(piece);
    start = end;
  }
  let rest = buffer.slice(start);
  if (final) { ready.push(rest); rest = ""; }
  return { ready: ready.map(speakable).filter((s) => /[\p{L}\p{N}]/u.test(s)), rest };
}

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

/** Speeds speech up or slows it down without changing its pitch, by overlapping frames where the waveform lines up (WSOLA). */
export function stretch(pcm: Int16Array, speed: number, half = 480, search = 240): Int16Array {
  if (speed === 1 || pcm.length < half * 4) return pcm;
  const out = new Float32Array(Math.ceil(pcm.length / speed) + half * 2);
  let previous = 0, written = 0;
  for (let k = 0; ; k++) {
    let start = Math.round(k * half * speed);
    if (k) {
      const natural = previous + half; // where the last frame would have carried on
      let best = -Infinity, at = start;
      for (let s = Math.max(0, start - search); s <= start + search && s + half * 2 <= pcm.length; s += 4) {
        let score = 0;
        for (let i = 0; i < half; i += 4) score += pcm[s + i]! * pcm[natural + i]!;
        if (score > best) { best = score; at = s; }
      }
      start = at;
    }
    if (start + half * 2 > pcm.length) break;
    for (let i = 0; i < half * 2; i++) {
      const weight = k === 0 && i < half ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * i / half);
      out[k * half + i]! += pcm[start + i]! * weight;
    }
    previous = start;
    written = (k + 2) * half;
  }
  return Int16Array.from(out.subarray(0, written), (v) => Math.max(-0x8000, Math.min(0x7fff, Math.round(v))));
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
