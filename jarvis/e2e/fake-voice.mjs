// Stand-in for the Workers AI binding: a Worker with the same run() method. Used only by e2e/smoke.mjs.
import { WorkerEntrypoint } from "cloudflare:workers";

export default class extends WorkerEntrypoint {
  async run(model, input, options) {
    // An open line cannot cross between Workers, so here the app falls back to its slower way. test/live.test.ts covers the live one.
    if (options?.websocket) return new Response("no live line", { status: 501 });
    if (model.includes("nova")) {
      const bytes = (await new Response(input.audio.body).arrayBuffer()).byteLength;
      return { results: { channels: [{ alternatives: [{ transcript: bytes > 1000 ? "Good evening, JARVIS." : "" }] }] } };
    }
    // A wavering tone, delivered in pieces like the real service.
    let c = 0;
    return new Response(new ReadableStream({
      async pull(s) {
        if (c === 8) return s.close();
        const pcm = new DataView(new ArrayBuffer(9600));
        for (let i = 0; i < 4800; i++) pcm.setInt16(i * 2, Math.round(Math.sin((c * 4800 + i) * 0.045) * 9000 * (0.5 + 0.5 * Math.sin((c * 4800 + i) / 900))), true);
        c++;
        await new Promise((r) => setTimeout(r, 40));
        s.enqueue(new Uint8Array(pcm.buffer));
      },
    }));
  }
}
