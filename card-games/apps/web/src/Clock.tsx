import { useEffect, useState } from "preact/hooks";
import type { Screen } from "./table.ts";

/** From this many seconds the time left is shown as a number too. */
const HURRY = 10;

/** Counts down between the messages from the table. Seconds and the share left, or null while no clock runs. */
export function useClock({ clock, revision }: Screen<unknown>) {
  const [now, setNow] = useState(0);
  const [end, setEnd] = useState(0);
  useEffect(() => {
    if (!clock) return;
    const started = performance.now();
    setEnd(started + clock.left);
    setNow(started);
    const timer = setInterval(() => setNow(performance.now()), 250);
    return () => clearInterval(timer);
  }, [revision]);
  if (!clock || !end) return null;
  const left = Math.max(0, end - now);
  return { share: Math.min(1, left / clock.of), seconds: Math.ceil(left / 1000), hurry: left <= HURRY * 1000 };
}
export type Countdown = ReturnType<typeof useClock>;

/** A bar that runs out, on the seat of whoever is to move. */
export function ClockBar({ countdown }: { countdown: Countdown }) {
  if (!countdown) return null;
  return (
    <span class={`clock ${countdown.hurry ? "hurry" : ""}`} aria-hidden="true">
      <i style={{ "--share": countdown.share }} />
      {countdown.hurry && <b>{countdown.seconds}</b>}
    </span>
  );
}
