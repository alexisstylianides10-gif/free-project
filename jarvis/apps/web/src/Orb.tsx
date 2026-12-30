import { useEffect, useRef } from "react";
import type { OrbState } from "@shared";
import { jarvis } from "./store";

const COUNT = 520;
const points = Array.from({ length: COUNT }, (_, i) => {
  const y = 1 - (i / (COUNT - 1)) * 2, r = Math.sqrt(1 - y * y), a = i * Math.PI * (3 - Math.sqrt(5));
  return [Math.cos(a) * r, y, Math.sin(a) * r, (i * 7919) % 97 / 97] as const;
});
/** spin: rotation speed, energy: surface movement, tilt: axis wobble */
const LOOK: Record<OrbState, { rgb: [number, number, number]; spin: number; energy: number; glow: number }> = {
  idle: { rgb: [64, 156, 255], spin: 0.12, energy: 0.03, glow: 0.75 },
  listening: { rgb: [96, 205, 255], spin: 0.2, energy: 0.05, glow: 0.8 },
  thinking: { rgb: [88, 140, 255], spin: 1.5, energy: 0.1, glow: 0.7 },
  speaking: { rgb: [120, 200, 255], spin: 0.3, energy: 0.06, glow: 1 },
  executing: { rgb: [70, 190, 255], spin: 0.7, energy: 0.05, glow: 0.8 },
  error: { rgb: [255, 138, 76], spin: 0.05, energy: 0.02, glow: 0.6 },
};

/** JARVIS's presence. Each state reads differently in shape and motion, not only in colour. */
export function Orb({ state, progress }: { state: OrbState; progress: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ state, progress });
  live.current = { state, progress };

  useEffect(() => {
    const el = canvas.current!, g = el.getContext("2d")!;
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    const wave = new Uint8Array(new ArrayBuffer(256));
    let frame = 0, last = performance.now(), angle = 0, clock = 0, level = 0, bar = 0, size = 0;
    let look = { ...LOOK.idle, rgb: [...LOOK.idle.rgb] as [number, number, number] };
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
      const dt = Math.min(0.05, (now - last) / 1000), calm = still.matches ? 0.12 : 1;
      last = now; clock += dt * calm;
      const { state, progress } = live.current, to = LOOK[state], k = 1 - Math.exp(-dt * 5);
      look = { rgb: look.rgb.map((c, i) => c + (to.rgb[i]! - c) * k) as [number, number, number], spin: look.spin + (to.spin - look.spin) * k, energy: look.energy + (to.energy - look.energy) * k, glow: look.glow + (to.glow - look.glow) * k };
      angle += look.spin * dt * calm;
      level += (jarvis.loudness(wave) - level) * 0.35;
      bar += (progress - bar) * k;

      const c = size / 2, R = size * 0.27 * (1 + level * 0.1 + Math.sin(clock * 1.3) * 0.012);
      const rgba = (a: number) => `rgba(${look.rgb.map(Math.round).join(",")},${a})`;
      g.clearRect(0, 0, size, size);

      const halo = g.createRadialGradient(c, c, 0, c, c, size * 0.5);
      halo.addColorStop(0, rgba(0.34 * look.glow + level * 0.3)); halo.addColorStop(0.35, rgba(0.13 * look.glow)); halo.addColorStop(1, rgba(0));
      g.fillStyle = halo; g.fillRect(0, 0, size, size);

      const tilt = 0.42 + Math.sin(clock * 0.3) * 0.12, [ca, sa, ct, st] = [Math.cos(angle), Math.sin(angle), Math.cos(tilt), Math.sin(tilt)];
      g.fillStyle = rgba(1);
      for (const [x, y, z, seed] of points) {
        const ripple = Math.sin(clock * 2.4 + y * 5 + seed * 6) * (look.energy + level * 0.22);
        const r = R * (1 + ripple), px = x * ca - z * sa, pz = x * sa + z * ca, py = y * ct - pz * st, depth = y * st + pz * ct;
        g.globalAlpha = 0.12 + (depth + 1) * 0.42;
        const s = size * 0.0029 * (1.1 + depth * 0.6 + level);
        g.beginPath(); g.arc(c + px * r, c + py * r, Math.max(0.4, s), 0, 7); g.fill();
      }
      g.globalAlpha = 1;
      const core = g.createRadialGradient(c, c, 0, c, c, R * 0.7);
      core.addColorStop(0, `rgba(235,248,255,${0.5 * look.glow + level * 0.4})`); core.addColorStop(0.3, rgba(0.3 * look.glow)); core.addColorStop(1, rgba(0));
      g.fillStyle = core; g.beginPath(); g.arc(c, c, R * 0.7, 0, 7); g.fill();

      const ring = (r: number, width: number, alpha: number, from = 0, sweep = Math.PI * 2) => { g.strokeStyle = rgba(alpha); g.lineWidth = width; g.beginPath(); g.arc(c, c, r, from, from + sweep); g.stroke(); };
      g.lineCap = "round";
      const outer = size * 0.4;
      if (state === "listening") {
        for (let i = 0; i < 3; i++) { const t = (clock * 0.55 + i / 3) % 1; ring(R * 1.08 + (size * 0.47 - R * 1.08) * t, 1.5 + level * 3, (1 - t) * (0.35 + level * 0.6)); }
      } else if (state === "thinking") {
        for (let i = 0; i < 3; i++) ring(outer - i * size * 0.022, 2, 0.75 - i * 0.2, clock * (1.9 - i * 1.3) * (i % 2 ? -1 : 1), 1.5 - i * 0.3);
      } else if (state === "speaking") {
        g.strokeStyle = rgba(0.95); g.lineWidth = 2; g.beginPath();
        for (let i = 0; i <= 180; i++) {
          // Mirrored so the two ends of the waveform meet.
          const v = (wave[Math.abs(90 - i) % 128]! - 128) / 128, a = (i / 180) * Math.PI * 2 - Math.PI / 2, r = outer + v * size * 0.13;
          g[i ? "lineTo" : "moveTo"](c + Math.cos(a) * r, c + Math.sin(a) * r);
        }
        g.stroke();
      } else if (state === "executing") {
        ring(outer, 3, 0.16);
        ring(outer, 3, 0.95, -Math.PI / 2, Math.max(0.12, bar * Math.PI * 2));
        ring(outer - size * 0.022, 1.5, 0.5, clock * 2.2, 0.5);
      } else if (state === "error") {
        for (let i = 0; i < 4; i++) ring(outer, 3, 0.55 + Math.sin(clock * 3) * 0.3, i * Math.PI / 2 + 0.25, Math.PI / 2 - 0.5);
      } else {
        ring(outer, 1, 0.28 + Math.sin(clock * 1.3) * 0.08);
        ring(outer, 2, 0.6, clock * 0.15, 0.35);
      }
    };
    frame = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(frame); fit.disconnect(); };
  }, []);
  return <canvas ref={canvas} className="orb" aria-hidden />;
}
