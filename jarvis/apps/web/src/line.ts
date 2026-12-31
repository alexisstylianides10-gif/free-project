import type { LiveEvent } from "@shared";
import { Downsampler } from "./speech";

/** The open line to JARVIS during a live conversation: the microphone goes out as it is heard, his voice comes back the same way. */
export class Line {
  private ws: WebSocket;
  private waiting: ArrayBuffer[] = []; // heard before the line was up
  private down: Downsampler;
  ready = false;
  constructor(conversation: string, rate: number, on: { event(e: LiveEvent): void; sound(pcm: ArrayBuffer): void; closed(code: number, wasReady: boolean): void }) {
    this.down = new Downsampler(rate);
    this.ws = new WebSocket(`${location.origin.replace("http", "ws")}/api/voice/live?conversation=${conversation}`);
    this.ws.binaryType = "arraybuffer";
    this.ws.onmessage = ({ data }) => {
      if (typeof data !== "string") { on.sound(data as ArrayBuffer); return; }
      const e = JSON.parse(data) as LiveEvent;
      if (e.type === "ready") { this.ready = true; for (const w of this.waiting) this.ws.send(w); this.waiting = []; }
      on.event(e);
    };
    this.ws.onclose = ({ code }) => on.closed(code, this.ready);
  }
  hear(samples: Float32Array) {
    const pcm = this.down.push(samples).buffer;
    if (!this.ready) this.waiting.push(pcm);
    else if (this.ws.readyState === WebSocket.OPEN) this.ws.send(pcm);
  }
  tell(message: { type: "hush" } | { type: "conversation"; id: string }) { if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message)); }
  close() { this.ws.onclose = this.ws.onmessage = null; this.ws.close(); }
}
