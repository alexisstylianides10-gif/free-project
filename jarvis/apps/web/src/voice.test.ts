import { afterEach, expect, it, vi } from "vitest";
import { Speaker } from "./voice";

/** Just enough of the browser's sound system to count what would be heard. */
function sounds() {
  const heard: number[] = [];
  const node = () => ({ connect() {}, start() {}, stop() {}, onended: null as (() => void) | null, set buffer(b: { length: number }) { heard.push(b.length); } });
  vi.stubGlobal("window", {}); vi.stubGlobal("navigator", {});
  vi.stubGlobal("AudioContext", class { state = "running"; currentTime = 0; destination = {}; createAnalyser() { return { connect() {}, fftSize: 0 }; } createBufferSource() { return node(); } createBuffer(_: number, length: number, rate: number) { return { length, duration: length / rate, getChannelData: () => new Float32Array(length) }; } });
  return heard;
}
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it.each([1, 1.15])("plays all of a live voice that arrives in small pieces, at %f×", (speed) => {
  vi.useFakeTimers();
  const heard = sounds(), changes: boolean[] = [];
  const speaker: Speaker = new Speaker(() => speed, () => changes.push(speaker.speaking), () => {});
  for (let i = 0; i < 100; i++) speaker.sound(new Int16Array(480).fill(1000).buffer); // two seconds in pieces of 20 ms
  expect(changes).toEqual([true]);
  vi.advanceTimersByTime(300);
  expect(Math.abs(heard.reduce((a, b) => a + b, 0) / (48_000 / speed) - 1)).toBeLessThan(0.03);
});
