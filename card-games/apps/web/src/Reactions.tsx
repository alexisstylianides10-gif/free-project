import { REACTIONS, type Reaction } from "@cards/core";
import { useEffect, useRef, useState } from "preact/hooks";
import { play } from "./sound.ts";
import type { Strings } from "./strings.ts";

export const FACES: Record<Reaction, string> = { bravo: "👏", hurry: "⏳", ouch: "😱", lucky: "🍀", haha: "😂", goodGame: "🤝" };

/** What each seat is saying right now. */
export type Said = Record<number, Reaction>;

/** Keeps each reaction for a few seconds. */
export function useReactions() {
  const [said, setSaid] = useState<Said>({});
  const timers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  useEffect(() => () => Object.values(timers.current).forEach(clearTimeout), []);
  const hear = (seat: number, reaction: Reaction) => {
    play("reaction");
    setSaid((now) => ({ ...now, [seat]: reaction }));
    clearTimeout(timers.current[seat]);
    timers.current[seat] = setTimeout(() => setSaid(({ [seat]: _, ...rest }) => rest), 3500);
  };
  return [said, hear] as const;
}

export function ReactionRow({ t, onReact }: { t: Strings; onReact: (reaction: Reaction) => void }) {
  return (
    <div class="reactions" role="group" aria-label={t.react}>
      {REACTIONS.map((r) => (
        <button key={r} type="button" aria-label={t.reactions[r]} title={t.reactions[r]} onClick={() => onReact(r)}>{FACES[r]}</button>
      ))}
    </div>
  );
}
