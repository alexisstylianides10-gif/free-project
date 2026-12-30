import { signed } from "./Counted.tsx";

export function Score({ name, score, target, note }: { name: string; score: number; target: number; note: string }) {
  return (
    <div class="score">
      <span>{name}</span>
      <strong>{signed(score)}<small>/{target}</small></strong>
      <i class="race" style={{ "--share": Math.min(1, Math.max(0, score / target)) }} aria-hidden="true" />
      <span class="tricks">{note}</span>
    </div>
  );
}
