export interface Look {
  skin?: string;
  hair: string;
  style: "short" | "bald" | "curly" | "long" | "bun" | "scarf" | "cap";
  /** Clothes, and the scarf or cap. */
  colour: string;
  moustache?: boolean;
  beard?: boolean;
  glasses?: "clear" | "dark";
}
export type Mood = "calm" | "thinking" | "happy" | "sad";

const MOUTHS: Record<Mood, string> = { calm: "M25 42q5 2.5 10 0", thinking: "M27 42.5h7", happy: "M23 40q7 9 14 0z", sad: "M25 44.5q5-5 10 0" };
const BROWS: Record<Mood, string> = { calm: "M20 25.5h6M34 25.5h6", thinking: "M20 23l6 1M34 25.5h6", happy: "M20 24q3-3 6 0M34 24q3-3 6 0", sad: "M20 26l6-3M40 26l-6-3" };

/** A player drawn from simple shapes, in the same style as the picture cards. */
export function Face({ look, mood = "calm" }: { look: Look; mood?: Mood }) {
  const { skin = "#f0c39c", hair, style, colour, glasses } = look;
  const up = mood === "thinking" ? -1.5 : 0;
  return (
    <svg class={`person ${mood}`} viewBox="0 0 60 60" aria-hidden="true">
      <circle cx="30" cy="30" r="30" fill="#cfe4f3" />
      <g class="head">
        {style === "long" && <path fill={hair} d="M13 30c0-15 7-20 17-20s17 5 17 20c0 9 1 15 3 20H10c2-5 3-11 3-20z" />}
        {style === "curly" && [[16, 22], [22, 14], [31, 11], [40, 15], [45, 23], [14, 32], [46, 33]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="7.5" fill={hair} />)}
        {style === "bun" && <circle cx="30" cy="9" r="7" fill={hair} />}
        {style === "scarf" && <path fill={colour} d="M30 8c-14 0-18 11-18 22 0 9-2 14-5 18h46c-3-4-5-9-5-18C48 19 44 8 30 8z" />}
        <path fill={colour} d="M6 60c1-9 9-13 24-13s23 4 24 13z" />
        <circle cx="30" cy="32" r="14" fill={skin} />
        {style === "short" && <path fill={hair} d="M15 31c-1-13 5-19 15-19s16 6 15 19c-3-3-4-6-5-9-7 1-14 1-20 0-1 3-2 6-5 9z" />}
        {style === "bald" && <path fill={hair} d="M15 34c-2-6 0-10 2-12 0 5-.5 8-2 12zM45 34c2-6 0-10-2-12 0 5 .5 8 2 12z" />}
        {(style === "long" || style === "bun" || style === "curly" || style === "scarf") && <path fill={hair} d="M16 29c1-9 6-12 14-12s13 3 14 12c-5-3-9-6-13-9-5 3-10 6-15 9z" />}
        {style === "cap" && <path fill={colour} d="M15 25c0-10 6-15 15-15s15 5 15 15c6 0 8 2 8 3H15z" />}
        {look.beard && <path fill={hair} d="M16 34c1 11 6 16 14 16s13-5 14-16c-3 3-6 3-8 3H24c-2 0-5 0-8-3z" />}
        <path class="brow" d={BROWS[mood]} />
        <path class="eyes" d={mood === "happy" ? "M21 31q2.5-3 5 0M34 31q2.5-3 5 0" : `M23.5 ${30.5 + up}h.1M36.5 ${30.5 + up}h.1`} />
        <path class="mouth" d={MOUTHS[mood]} fill={mood === "happy" ? "#fff" : "none"} />
        {look.moustache && <path fill={hair} d="M20 39c3-3.5 7-3.5 10-1 3-2.5 7-2.5 10 1-4 1.5-7 1.5-10 .2-3 1.3-6 1.3-10-.2z" />}
        {glasses && <path class={`glasses ${glasses}`} d="M18.5 27.5h9.5v5q-1 3-4.7 3t-4.8-3zM32 27.5h9.5v5q-1 3-4.7 3T32 32.5zM28 29h4" />}
      </g>
    </svg>
  );
}
