import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { ClockBar, type Countdown } from "./Clock.tsx";
import { Face, type Look, type Mood } from "./Face.tsx";
import type { Strings } from "./strings.ts";
import type { Player } from "./table.ts";

// What every game with tricks shows in the same way.

/** How long a finished trick stays on the table. Shorter than the pause before a bot leads in any game. */
export const REST = 1500;

/** Keeps a finished trick on screen for a moment, however fast the next view comes. */
export function useRestingTrick<P>(view: { deal: number; trick: P[]; lastTrick: P[] | null; tricksWon: readonly number[] }): P[] | null {
  const done = view.tricksWon.reduce((a, b) => a + b, 0);
  const key = `${view.deal}.${done}`;
  const [cleared, setCleared] = useState("");
  const resting = view.trick.length === 0 && view.lastTrick !== null && cleared !== key;
  useEffect(() => {
    if (!resting) return;
    const timer = setTimeout(() => setCleared(key), REST);
    return () => clearTimeout(timer);
  }, [key, resting]);
  return resting ? view.lastTrick : null;
}

/** Moves your card to the table from where it lay in your hand. */
export function useFlight(card: string | undefined) {
  const from = useRef<{ card: string; box: DOMRect } | null>(null);
  const target = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const start = from.current;
    const element = target.current;
    if (!element || !start || start.card !== card || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    from.current = null;
    element.style.animationName = element.classList.contains("still") ? "none, gather" : "none";
    const end = element.getBoundingClientRect();
    const x = start.box.x + start.box.width / 2 - end.x - end.width / 2;
    const y = start.box.y + start.box.height / 2 - end.y - end.height / 2;
    element.animate({ translate: [`${x}px ${y}px`, "0 0"], scale: [String(start.box.width / end.width), "1"], rotate: ["0deg", "-5deg", "0deg"] }, { duration: 260, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)" });
  }, [card]);
  return { from, target };
}

/** Where a player sits, seen from `me`. With two players the other one sits opposite. */
export const sideOf = (seat: number, me: number, seats: number) =>
  seats === 2 ? (seat === me ? "me" : "top") : (["me", "right", "top", "left"] as const)[(seat - me + 4) % 4]!;

interface SeatProps {
  look: Look;
  mood: Mood;
  view: { seat: number; turn: number; dealer: number; phase: string; handSizes: number[] };
  seat: number;
  name: string;
  player: Player;
  friends: boolean;
  /** Whoever sits opposite plays with me. */
  partners: boolean;
  countdown: Countdown;
  t: Strings;
  children?: preact.ComponentChildren;
}

/** Someone at the table, with their cards face down. */
export function Seat({ look, mood, view, seat, name, player, friends, partners, countdown, t, children }: SeatProps) {
  const side = sideOf(seat, view.seat, view.handSizes.length);
  const playing = view.phase !== "handOver" && view.phase !== "gameOver";
  return (
    <div class={`seat ${side} ${playing && view.turn === seat ? "turn" : ""}`}>
      {side !== "me" && (player.kind === "person" ? <span class="initial" aria-hidden="true">{[...name][0]}</span> : <Face look={look} mood={mood} />)}
      {side !== "me" && (
        <span class="backs" aria-hidden="true">
          {Array.from({ length: view.handSizes[seat]! }, (_, i) => <i key={i} />)}
        </span>
      )}
      <span class="name">
        <span class="who">{name}</span>
        {side !== "me" && player.kind === "person" && !player.here && <small class="away">{t.away}</small>}
        {side !== "me" && player.kind === "person" && player.here && player.asleep && <small class="away">{t.asleep}</small>}
        {friends && player.kind === "bot" && <small>{t.bot}</small>}
        {partners && side === "top" && <small>{t.partner}</small>}
        {view.dealer === seat && <small>{t.toDeal}</small>}
        {side !== "me" && playing && view.turn === seat && <ClockBar countdown={countdown} />}
      </span>
      {children}
    </div>
  );
}
