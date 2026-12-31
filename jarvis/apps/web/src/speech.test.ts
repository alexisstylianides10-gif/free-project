import { describe, expect, it } from "vitest";
import { encodeWav, speakable, stretch, takeSentences, Vad } from "./speech";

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
describe("stretch", () => {
  const tone = Int16Array.from({ length: 48_000 }, (_, i) => Math.sin(i * 2 * Math.PI * 200 / 24_000) * 10_000);
  it.each([0.8, 1.2, 1.5])("at %f× changes the length but not the pitch or loudness", (speed) => {
    const out = stretch(tone, speed);
    expect(Math.abs(out.length / (tone.length / speed) - 1)).toBeLessThan(0.05);
    let crossings = 0;
    for (let i = 1; i < out.length; i++) if (out[i - 1]! < 0 && out[i]! >= 0) crossings++;
    expect(Math.abs(crossings / (out.length / 24_000) - 200)).toBeLessThan(4);
    const middle = out.slice(2000, -2000);
    expect(Math.sqrt(middle.reduce((s, v) => s + v * v, 0) / middle.length) / (10_000 / Math.SQRT2)).toBeGreaterThan(0.95);
  });
});
