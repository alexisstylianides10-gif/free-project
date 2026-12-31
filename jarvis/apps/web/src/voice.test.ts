import { afterEach, expect, it, vi } from "vitest";
import { Microphone, Speaker } from "./voice";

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

it("opens the microphone on an iPhone, which refuses it while the page is set to only play sound", async () => {
  sounds();
  const audioSession = { type: "auto" }, errors: string[] = [], during: string[] = [];
  const getUserMedia = async () => {
    during.push(audioSession.type);
    if (audioSession.type === "playback") throw new DOMException("no", "InvalidStateError");
    return { getTracks: () => [{ stop() {} }], getAudioTracks: () => [] };
  };
  vi.stubGlobal("navigator", { audioSession, mediaDevices: { getUserMedia }, userAgent: "iPhone" });
  vi.stubGlobal("localStorage", { getItem: () => null });
  vi.stubGlobal("AudioContext", class { state = "running"; sampleRate = 48_000; destination = {}; audioWorklet = { addModule: async () => {} }; resume() {} close() {} createAnalyser() { return { connect() {} }; } createMediaStreamSource() { return { connect() {} }; } });
  vi.stubGlobal("AudioWorkletNode", class { port = {}; });
  const speaker = new Speaker(() => 1, () => {}, () => {});
  const mic = new Microphone({ change() {}, speechStart() {}, text() {}, error: (m) => errors.push(m), jarvisSpeaking: () => false, transcribing() {} });
  for (let i = 0; i < 2; i++) {
    speaker.unlock(); // what a tap on the core does first
    const opening = mic.start("handsfree");
    speaker.unlock();
    await opening;
    expect(errors).toEqual([]);
    expect([mic.mode, audioSession.type]).toEqual(["handsfree", "play-and-record"]);
    mic.close();
    expect(audioSession.type).toBe("playback");
  }
  expect(during).toEqual(["play-and-record", "play-and-record"]);
});
