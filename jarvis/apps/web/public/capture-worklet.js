// Forwards microphone samples to the page in ~43 ms blocks.
class Capture extends AudioWorkletProcessor {
  constructor() { super(); this.buffer = new Float32Array(2048); this.n = 0; }
  process([input]) {
    const samples = input[0];
    if (samples) for (const s of samples) {
      this.buffer[this.n++] = s;
      if (this.n === this.buffer.length) { this.port.postMessage(this.buffer.slice()); this.n = 0; }
    }
    return true;
  }
}
registerProcessor("capture", Capture);
