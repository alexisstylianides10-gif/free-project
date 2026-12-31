import { useEffect, useRef } from "react";
import type { OrbState } from "@shared";
import { jarvis } from "./store";

const COILS = 12, TAU = Math.PI * 2, TOP = -Math.PI / 2;
const points = Array.from({ length: 380 }, (_, i, all = 380) => {
  const y = 1 - (i / (all - 1)) * 2, r = Math.sqrt(1 - y * y), a = i * Math.PI * (3 - Math.sqrt(5));
  return [Math.cos(a) * r, y, Math.sin(a) * r, (i * 7919) % 97 / 97] as const;
});
type Rgb = [number, number, number];
/** spin: how fast the machinery turns, energy: movement of the inner sphere, glow: brightness of the core */
const LOOK: Record<OrbState, { rgb: Rgb; spin: number; energy: number; glow: number }> = {
  idle: { rgb: [70, 190, 255], spin: 0.14, energy: 0.03, glow: 0.7 },
  listening: { rgb: [110, 225, 255], spin: 0.25, energy: 0.05, glow: 0.85 },
  thinking: { rgb: [90, 170, 255], spin: 1.7, energy: 0.11, glow: 0.75 },
  speaking: { rgb: [140, 225, 255], spin: 0.4, energy: 0.06, glow: 1 },
  executing: { rgb: [255, 196, 107], spin: 0.8, energy: 0.05, glow: 0.8 },
  error: { rgb: [255, 132, 84], spin: 0.05, energy: 0.02, glow: 0.6 },
};
const GOLD = "255,196,107";

/** When something happens today, as a fraction of the day. */
export interface Mark { at: number; soon?: boolean }

/**
 * JARVIS's presence: a reactor whose every part reports something.
 * Outer ticks count the seconds, the thin ring is today with its appointments, the twelve coils show
 * sound, thought or progress, and the sphere inside moves with whoever is talking.
 */
export function Orb({ state, progress = 0, marks = [], today }: { state: OrbState; progress?: number; marks?: Mark[]; today?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ state, progress, marks, today });
  live.current = { state, progress, marks, today };

  useEffect(() => {
    const el = canvas.current!, g = el.getContext("2d")!;
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    const wave = new Uint8Array(new ArrayBuffer(256)), coils = new Array<number>(COILS).fill(0);
    let frame = 0, last = performance.now(), angle = 0, clock = 0, level = 0, bar = 0, size = 0, power = still.matches ? 1 : 0;
    let look = { ...LOOK.idle, rgb: [...LOOK.idle.rgb] as Rgb };
    const fit = new ResizeObserver(() => {
      const d = Math.min(devicePixelRatio, 2);
      size = el.clientWidth;
      el.width = el.height = Math.round(size * d);
      g.setTransform(d, 0, 0, d, 0, 0);
    });
    fit.observe(el);

    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (document.hidden || !size) return;
      const passed = Math.min(0.5, (now - last) / 1000), dt = Math.min(0.05, passed), calm = still.matches ? 0.15 : 1;
      last = now; clock += dt * calm;
      const { state, progress, marks, today } = live.current, to = LOOK[state], k = 1 - Math.exp(-dt * 5);
      look = { rgb: look.rgb.map((c, i) => c + (to.rgb[i]! - c) * k) as Rgb, spin: look.spin + (to.spin - look.spin) * k, energy: look.energy + (to.energy - look.energy) * k, glow: look.glow + (to.glow - look.glow) * k };
      angle += look.spin * dt * calm;
      level += (jarvis.loudness(wave) - level) * 0.35;
      bar += (progress - bar) * k;
      power = Math.min(1, power + passed / 1.5);
      // Each part starts up in turn, from the core outwards.
      const up = (from: number) => { const t = Math.max(0, Math.min(1, (power - from) / 0.4)); return 1 - (1 - t) ** 3; };

      const c = size / 2, tone = look.rgb.map(Math.round).join(","), rgba = (a: number) => `rgba(${tone},${a})`;
      const arc = (r: number, width: number, style: string, from = 0, sweep = TAU) => { if (sweep <= 0) return; g.strokeStyle = style; g.lineWidth = width; g.beginPath(); g.arc(c, c, r * size, from, from + sweep); g.stroke(); };
      g.clearRect(0, 0, size, size);
      g.lineCap = "butt";

      const core = up(0), halo = g.createRadialGradient(c, c, 0, c, c, size * 0.5);
      halo.addColorStop(0, rgba((0.36 * look.glow + level * 0.3) * core)); halo.addColorStop(0.4, rgba(0.1 * look.glow * core)); halo.addColorStop(1, rgba(0));
      g.fillStyle = halo; g.fillRect(0, 0, size, size);

      // The sphere
      const R = size * 0.165 * (0.4 + 0.6 * core) * (1 + level * 0.16 + Math.sin(clock * 1.3) * 0.015);
      const tilt = 0.42 + Math.sin(clock * 0.3) * 0.12, [ca, sa, ct, st] = [Math.cos(angle), Math.sin(angle), Math.cos(tilt), Math.sin(tilt)];
      g.fillStyle = rgba(1);
      for (const [x, y, z, seed] of points) {
        const r = R * (1 + Math.sin(clock * 2.4 + y * 5 + seed * 6) * (look.energy + level * 0.25)), px = x * ca - z * sa, pz = x * sa + z * ca, py = y * ct - pz * st, depth = y * st + pz * ct;
        g.globalAlpha = (0.14 + (depth + 1) * 0.42) * core;
        g.beginPath(); g.arc(c + px * r, c + py * r, Math.max(0.4, size * 0.0026 * (1.1 + depth * 0.6 + level)), 0, 7); g.fill();
      }
      g.globalAlpha = 1;
      const heart = g.createRadialGradient(c, c, 0, c, c, R * 0.8);
      heart.addColorStop(0, `rgba(240,251,255,${(0.9 * look.glow + level * 0.4) * core})`); heart.addColorStop(0.3, rgba(0.5 * look.glow * core)); heart.addColorStop(1, rgba(0));
      g.fillStyle = heart; g.beginPath(); g.arc(c, c, R * 0.8, 0, 7); g.fill();

      // Voice ring: his waveform while he speaks, ripples running inwards while he listens
      const inner = up(0.15);
      if (state === "speaking") {
        g.strokeStyle = rgba(0.95); g.lineWidth = Math.max(1.5, size * 0.004); g.beginPath();
        for (let i = 0; i <= 180; i++) {
          // Mirrored so the two ends of the waveform meet.
          const v = (wave[Math.abs(90 - i) % 128]! - 128) / 128, a = i / 180 * TAU + TOP, r = size * (0.238 + v * 0.09);
          g[i ? "lineTo" : "moveTo"](c + Math.cos(a) * r, c + Math.sin(a) * r);
        }
        g.stroke();
      } else if (state === "listening") {
        for (let i = 0; i < 3; i++) { const t = (clock * 0.6 + i / 3) % 1; arc(0.262 - t * 0.075, 1 + level * 3, rgba(Math.sin(t * Math.PI) * (0.35 + level * 0.6))); }
      } else {
        arc(0.238, 1, rgba(0.3 * inner));
        for (let i = 0; i < 3; i++) arc(0.238, size * 0.006, rgba(0.75 * inner), -angle * 0.8 + i * TAU / 3, 0.42 * inner);
      }

      // Coils
      const coil = up(0.3), gap = 0.075, wide = TAU / COILS - gap;
      for (let i = 0; i < COILS; i++) {
        const heard = Math.abs(wave[(i * 11) % 128]! - 128) / 128;
        const want = state === "listening" ? (i / COILS < level * 1.6 ? 1 : 0.16)
          : state === "speaking" ? 0.3 + Math.min(0.7, heard * 3 + level * 0.5)
          : state === "thinking" ? 0.12 + 0.88 * (1 - ((clock * 1.5 - i / COILS) % 1 + 1) % 1) ** 2
          : state === "executing" ? (i < Math.max(1, Math.round(bar * COILS)) ? 0.95 : 0.14 + 0.2 * (1 + Math.sin(clock * 5 - i)) / 2)
          : state === "error" ? 0.35 + 0.3 * Math.sin(clock * 3) : 0.46 + 0.2 * Math.sin(clock * 1.2 - i * TAU / COILS);
        coils[i]! += (want - coils[i]!) * Math.min(1, dt * 14);
        const from = TOP + i * TAU / COILS + gap / 2, on = coils[i]! * Math.max(0, Math.min(1, coil * COILS - i));
        g.beginPath(); g.arc(c, c, size * 0.352, from, from + wide); g.arc(c, c, size * 0.29, from + wide * 0.94, from + wide * 0.06, true); g.closePath();
        g.fillStyle = rgba(on * 0.72); g.shadowColor = rgba(0.9); g.shadowBlur = on > 0.6 ? size * 0.03 : 0; g.fill(); g.shadowBlur = 0;
        g.strokeStyle = rgba(0.22 * coil + on * 0.5); g.lineWidth = 1; g.stroke();
      }
      arc(0.276, 1, rgba(0.35 * coil)); arc(0.366, 1, rgba(0.35 * coil));
      // Counter-turning brackets
      const outer = up(0.45);
      for (let i = 0; i < 2; i++) { arc(0.385, size * 0.007, rgba(0.6 * outer), angle * 0.45 + i * Math.PI, 0.6 * outer); arc(0.4, 1.5, rgba(0.5 * outer), -angle * 0.7 + i * Math.PI + 1, 1.1 * outer); }

      // Today: filled up to now, with a gold mark for everything that has a time
      const day = up(0.55), date = new Date();
      if (today !== undefined) {
        arc(0.432, 2, rgba(0.16 * day)); arc(0.432, 2, rgba(0.75 * day), TOP, today * TAU * day);
        const at = (t: number, r: number) => [c + Math.cos(TOP + t * TAU) * r * size, c + Math.sin(TOP + t * TAU) * r * size] as const;
        for (const m of marks) {
          const [x, y] = at(m.at, 0.432), s = size * (m.soon ? 0.013 + 0.003 * Math.sin(clock * 5) : 0.0095);
          g.fillStyle = `rgba(${GOLD},${(m.at < today && !m.soon ? 0.4 : 1) * day})`;
          g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + s, y); g.lineTo(x, y + s); g.lineTo(x - s, y); g.fill();
        }
        const [x, y] = at(today, 0.432); g.fillStyle = `rgba(235,250,255,${day})`; g.beginPath(); g.arc(x, y, size * 0.008, 0, 7); g.fill();
      } else arc(0.432, 1, rgba(0.3 * day));

      // Seconds
      const s = date.getSeconds() + date.getMilliseconds() / 1000;
      for (let i = 0; i < 60; i++) {
        const behind = (s - i + 60) % 60, a = TOP + i * TAU / 60, long = i % 5 === 0, r1 = 0.462, r2 = r1 + (long ? 0.022 : 0.012);
        if (i / 60 > day) break;
        g.strokeStyle = rgba((long ? 0.45 : 0.24) + Math.max(0, 1 - behind / 14) * 0.55); g.lineWidth = long ? 2 : 1;
        g.beginPath(); g.moveTo(c + Math.cos(a) * r1 * size, c + Math.sin(a) * r1 * size); g.lineTo(c + Math.cos(a) * r2 * size, c + Math.sin(a) * r2 * size); g.stroke();
      }
    };
    frame = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(frame); fit.disconnect(); };
  }, []);
  return <canvas ref={canvas} className="orb" aria-hidden />;
}
