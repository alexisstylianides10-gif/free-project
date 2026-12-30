const MUTED = "cards.muted";

let context: AudioContext | null = null;
let out: GainNode | null = null;
let muted = false;
try {
  muted = localStorage.getItem(MUTED) === "yes";
} catch {}

export const isMuted = () => muted;
export function setMuted(value: boolean) {
  muted = value;
  try {
    localStorage.setItem(MUTED, value ? "yes" : "no");
  } catch {}
}

/** Browsers only allow sound after a touch or a key, and phones stop it again in the background. */
const wake = () => {
  if (muted || !("AudioContext" in globalThis)) return;
  if (!context) {
    context = new AudioContext();
    out = context.createGain();
    out.gain.value = 0.5;
    out.connect(context.destination);
  }
  if (context.state !== "running") void context.resume().catch(() => {});
};
for (const event of ["pointerup", "keydown"]) addEventListener(event, wake, { capture: true, passive: true });

/** A short, soft plucked note. */
function pluck(ctx: AudioContext, at: number, frequency: number, volume: number, length = 0.35) {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(volume, at + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0008, at + length);
  gain.connect(out!);
  for (const [times, share] of [[1, 1], [2, 0.3], [3, 0.1]] as const) {
    const wave = ctx.createOscillator();
    const part = ctx.createGain();
    wave.type = "triangle";
    wave.frequency.value = frequency * times;
    part.gain.value = share;
    wave.connect(part).connect(gain);
    wave.start(at);
    wave.stop(at + length);
  }
}

/** Card on cloth: a puff of filtered noise. */
function flick(ctx: AudioContext, at: number, volume: number, pitch: number) {
  const length = 0.07;
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = (Math.random() * 2 - 1) * (1 - i / samples.length) ** 3;
  const noise = ctx.createBufferSource();
  noise.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = pitch;
  filter.Q.value = 0.8;
  const gain = ctx.createGain();
  gain.gain.value = volume;
  noise.connect(filter).connect(gain).connect(out!);
  noise.start(at);
}

const tune = (notes: number[], gap: number, volume: number) => (ctx: AudioContext, at: number) =>
  notes.forEach((note, i) => pluck(ctx, at + i * gap, note, volume, 0.5));

const SOUNDS = {
  card: (ctx: AudioContext, at: number) => flick(ctx, at, 0.9, 1500),
  deal: (ctx: AudioContext, at: number) => {
    for (let i = 0; i < 8; i++) flick(ctx, at + i * 0.06, 0.5, 1900 + i * 60);
  },
  call: (ctx: AudioContext, at: number) => pluck(ctx, at, 330, 0.12, 0.18),
  turn: tune([587, 784], 0.09, 0.16),
  ourTrick: tune([523, 659, 784], 0.06, 0.14),
  theirTrick: tune([330, 294], 0.09, 0.1),
  handWon: tune([392, 523, 659, 784], 0.1, 0.2),
  handLost: tune([392, 349, 294], 0.15, 0.14),
  gameWon: tune([392, 523, 659, 784, 659, 784, 1047], 0.13, 0.22),
  reaction: tune([880, 1175], 0.05, 0.1),
};
export type Sound = keyof typeof SOUNDS;

/** Silent when muted, before the first touch, and while the page is in the background. */
export function play(name: Sound) {
  if (muted || !context || context.state !== "running" || document.visibilityState !== "visible") return;
  SOUNDS[name](context, context.currentTime + 0.01);
}
