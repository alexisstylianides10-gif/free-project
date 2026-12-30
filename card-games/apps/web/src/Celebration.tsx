import { useState } from "preact/hooks";

const SHAPES = [
  // a lemon, a leaf, and a stitch of Lefkara lace
  <path class="lemon-piece" d="M2 12c0-1.6 1-2.6 2.3-3C5.8 5.4 9 4 12 4s6.2 1.4 7.7 5c1.3.4 2.3 1.4 2.3 3s-1 2.6-2.3 3c-1.500 3.6-4.7 5-7.7 5s-6.2-1.4-7.7-5C3 14.6 2 13.6 2 12z" />,
  <path class="leaf-piece" d="M3 21C3 10 10 3 21 3c0 11-7 18-18 18z" />,
  <path class="lace-piece" d="M12 2l10 10-10 10L2 12zm0 6l-4 4 4 4 4-4z" fill-rule="evenodd" />,
];

/** Lemons, leaves and lace, thrown up once. */
export function Celebration({ big }: { big: boolean }) {
  const [pieces] = useState(() =>
    Array.from({ length: big ? 44 : 18 }, (_, i) => ({
      shape: SHAPES[i % SHAPES.length],
      style: {
        "--x": `${(Math.random() - 0.5) * (big ? 110 : 80)}vw`,
        "--up": `${-(25 + Math.random() * (big ? 55 : 30))}vh`,
        "--turn": `${(Math.random() - 0.5) * 900}deg`,
        "--size": `${18 + Math.random() * 20}px`,
        "--wait": `${Math.random() * (big ? 0.7 : 0.15)}s`,
      },
    })),
  );
  return (
    <div class="celebration" aria-hidden="true">
      {pieces.map(({ shape, style }, i) => <i key={i} style={style}><svg viewBox="0 0 24 24">{shape}</svg></i>)}
    </div>
  );
}
