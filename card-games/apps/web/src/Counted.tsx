import { useEffect, useState } from "preact/hooks";

/** With a real minus sign. */
export const signed = (n: number) => String(n).replace("-", "−");

/** Counts from the score before this hand, in steps that take less than a second in all. */
export function Counted({ from, to }: { from: number; to: number }) {
  const [shown, setShown] = useState(() => (matchMedia("(prefers-reduced-motion: reduce)").matches ? to : from));
  useEffect(() => {
    if (shown === to) return;
    const all = Math.abs(to - from);
    const step = Math.min(Math.abs(to - shown), Math.ceil(all / 40));
    const timer = setTimeout(() => setShown(shown + Math.sign(to - shown) * step), shown === from ? 500 : Math.max(16, 700 / all));
    return () => clearTimeout(timer);
  }, [shown, to]);
  return <>{signed(shown)}</>;
}
