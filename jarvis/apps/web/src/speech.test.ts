import { describe, expect, it } from "vitest";
import { isEcho, isGoodbye, isHush, speakable, takeSentences } from "@spoken";
import { Downsampler, encodeWav, Stretcher, Vad } from "./speech";

describe("speakable", () => {
  it("drops markup, links and code", () => {
    expect(speakable("## Plan\n- **Ski** at [Bansko](https://x.y/z)\n```js\nx()\n```\nSee https://a.b")).toBe("Plan Ski at Bansko See");
  });
});
describe("takeSentences", () => {
  it("releases only finished sentences while streaming, and the rest at the end", () => {
    const a = takeSentences("Good evening, sir. You have three meetings tomor", false);
    expect(a).toEqual({ ready: [], rest: "Good evening, sir. You have three meetings tomor" });
    const b = takeSentences(a.rest + "row. The first is", false);
    expect(b).toEqual({ ready: ["Good evening, sir. You have three meetings tomorrow."], rest: " The first is" });
    expect(takeSentences(b.rest + " at 3.30", true).ready).toEqual(["The first is at 3.30"]);
  });
  it("does not break after titles or inside code", () => {
    expect(takeSentences("Your appointment is with Dr. Banner at noon today. Next", false).ready).toEqual(["Your appointment is with Dr. Banner at noon today."]);
    expect(takeSentences("Here it is.\n```\na. b. c. ", false).ready).toEqual([]);
  });
});
describe("Vad", () => {
  const feed = (v: Vad, level: number, n: number) => Array.from({ length: n }, () => v.push(level, 43)).filter(Boolean);
  it("finds one utterance and ignores a click", () => {
    const v = new Vad();
    expect(feed(v, 0.003, 20)).toEqual([]);
    expect(feed(v, 0.2, 1)).toEqual([]);
    expect(feed(v, 0.003, 5)).toEqual([]);
    expect(feed(v, 0.1, 10)).toEqual(["start"]);
    expect(feed(v, 0.003, 10)).toEqual([]);
    expect(feed(v, 0.1, 10)).toEqual([]);
    expect(feed(v, 0.003, 30)).toEqual(["end"]);
  });
  it("adapts to a noisy room", () => {
    const v = new Vad();
    for (let i = 0; i < 6; i++) feed(v, 0.009, 20);
    expect(feed(v, 0.02, 10)).toEqual([]);
    expect(feed(v, 0.09, 10)).toEqual(["start"]);
  });
  it("hears a quiet microphone, and a voice that starts at once", () => {
    const quiet = new Vad();
    expect(feed(quiet, 0.0004, 20)).toEqual([]);
    expect(feed(quiet, 0.005, 10)).toEqual(["start"]);
    expect(feed(quiet, 0.0004, 30)).toEqual(["end"]);
    const eager = new Vad();
    expect([0.03, 0.05, 0.002, 0.04, 0.05, 0.04, 0.05].flatMap((level) => feed(eager, level, 1))).toEqual(["start"]);
  });
  it("lets go of a fan that starts while it is listening", () => {
    const v = new Vad();
    feed(v, 0.001, 20);
    expect(feed(v, 0.02, 200)).toEqual(["start", "end"]);
  });
});
describe("encodeWav", () => {
  it("writes a valid 16 kHz header and downsamples", async () => {
    const view = new DataView(await encodeWav([new Float32Array(48_000).fill(0.5)], 48_000).arrayBuffer());
    expect([view.getUint32(24, true), view.getUint32(40, true), view.byteLength]).toEqual([16_000, 32_000, 32_044]);
    expect(view.getInt16(44, true)).toBeCloseTo(0.5 * 0x7fff, -1);
  });
});
const tone = (hz: number, rate: number, n: number) => Array.from({ length: n }, (_, i) => Math.sin(i * 2 * Math.PI * hz / rate));
const pitch = (pcm: Int16Array, rate: number) => { let up = 0; for (let i = 1; i < pcm.length; i++) if (pcm[i - 1]! < 0 && pcm[i]! >= 0) up++; return up / (pcm.length / rate); };
describe("Stretcher", () => {
  const sound = Int16Array.from(tone(200, 24_000, 48_000), (v) => v * 10_000);
  it.each([0.8, 1.15, 1.5])("at %f× changes the length of streamed sound but not its pitch or loudness", (speed) => {
    const s = new Stretcher(speed), out: number[] = [];
    let first = 0;
    for (let at = 0; at < sound.length;) { const n = 700 + (at * 7) % 1900; out.push(...s.push(sound.subarray(at, at + n))); at += n; if (!first && out.length) first = at; }
    out.push(...s.flush());
    const pcm = Int16Array.from(out);
    expect(first).toBeLessThan(4000); // it must not hold back the start
    expect(Math.abs(pcm.length / (sound.length / speed) - 1)).toBeLessThan(0.05);
    expect(Math.abs(pitch(pcm, 24_000) - 200)).toBeLessThan(4);
    const middle = pcm.slice(2000, -2000);
    expect(Math.sqrt(middle.reduce((t, v) => t + v * v, 0) / middle.length) / (10_000 / Math.SQRT2)).toBeGreaterThan(0.95);
  });
});
describe("Downsampler", () => {
  it.each([48_000, 44_100, 24_000])("turns %i Hz into 16 kHz without gaps between blocks", (rate) => {
    const d = new Downsampler(rate), all = Float32Array.from(tone(300, rate, rate)), out: number[] = [];
    for (let at = 0; at < all.length; at += 2048) out.push(...d.push(all.subarray(at, at + 2048)));
    expect(Math.abs(out.length - 16_000)).toBeLessThan(3);
    expect(Math.abs(pitch(Int16Array.from(out), 16_000) - 300)).toBeLessThan(3);
    expect(Math.max(...out.slice(1).map((v, i) => Math.abs(v - out[i]!)))).toBeLessThan(6000);
  });
});
describe("live conversation", () => {
  const said = "You have three meetings tomorrow. The first is with Pepper at nine.";
  it("recognises its own voice coming back, but never ignores an interruption", () => {
    expect(isEcho("three meetings tomorrow", said)).toBe(true);
    expect(isEcho("the first is with paper at nine", said)).toBe(true);
    expect(isEcho("actually move the first one", said)).toBe(false);
    expect(isEcho("stop", "I will stop now")).toBe(false);
  });
  it("knows when nothing needs answering", () => {
    expect(["Stop.", "okay jarvis stop", "That's enough, thanks."].every(isHush)).toBe(true);
    expect(["Stop the timer at nine", "Is that enough?"].some(isHush)).toBe(false);
    expect(["Goodbye Jarvis.", "Thank you, that's all.", "That'll be all, Jarvis"].every(isGoodbye)).toBe(true);
    expect(["Say goodbye to Pepper for me", "Is that all?"].some(isGoodbye)).toBe(false);
  });
});
