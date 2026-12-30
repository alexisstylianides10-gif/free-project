import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { play } from "./sound.ts";
import type { AnySeat, Screen } from "./table.ts";

/** Shows a short message and then takes it away. */
export function useNotice() {
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 2600);
    return () => clearTimeout(timer);
  }, [notice]);
  return [notice, setNotice] as const;
}

/** There is someone else to talk to. */
export const company = ({ players }: Screen<unknown>) => players.filter((p) => p.kind === "person").length > 1;

/** Everyone reads the score at their own speed, so a finished hand stays until this player closes it. */
export function useFinishedHand<V extends { sheet: unknown[]; result: unknown }>({ view, round }: Screen<V> & { view: V }, rest: number) {
  const [kept, setKept] = useState<{ key: string; view: V; round: number } | null>(null);
  const [closed, setClosed] = useState("");
  const [rested, setRested] = useState("");
  const key = `${round}.${view.sheet.length}`;
  const done = view.result !== null;
  useEffect(() => {
    if (!done) return;
    setKept({ key, view, round });
    const timer = setTimeout(() => setRested(key), rest);
    return () => clearTimeout(timer);
  }, [key, done]);
  const hand = kept && kept.key !== closed && (rested === kept.key || kept.key !== key || !done) ? kept : null;
  return { hand, movedOn: hand !== null && (hand.key !== key || !done), close: () => setClosed(kept?.key ?? "") };
}

/**
 * True while a move is on its way. A newer view shows that it got through, so
 * nobody has to wait for the reply as well.
 */
export function useSending(version: number): [busy: boolean, setBusy: (on: boolean) => void] {
  const [sent, setSent] = useState<number | null>(null);
  return [sent === version, (on) => setSent(on ? version : null)];
}

interface Finished {
  view: { version: number; winner: unknown };
}
/** Goes from the score sheet to the next hand, or to a new game after the last one. */
export function useNext(seat: Pick<AnySeat, "send" | "start">, hand: Finished | null, movedOn: boolean, close: () => void) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);
  const next = async () => {
    if (!hand || busy) return;
    if (!movedOn) {
      setBusy(true);
      const error = await (hand.view.winner === null ? seat.send(hand.view.version, { type: "nextHand" }) : seat.start());
      setBusy(false);
      // Someone else may have been quicker, which is just as good.
      const failed = error !== null && error !== "outOfDate" && error !== "alreadyStarted";
      setProblem(failed);
      if (failed) return;
    }
    setProblem(false);
    close();
  };
  return { next, busy, problem };
}

/** True for a moment after a new deal, while the cards fly in. */
export function useDealing(deal: number) {
  const [dealt, setDealt] = useState(0);
  useEffect(() => {
    play("deal");
    const timer = setTimeout(() => setDealt(deal), 900);
    return () => clearTimeout(timer);
  }, [deal]);
  return dealt !== deal;
}

/** The least that must show of a card in the hand, so that a finger can hit it. */
const TOUCH = 27;

/** How many cards go in one row of the hand. Every deal puts a new hand on the page. */
export function useRowLength(deal: number) {
  const box = useRef<HTMLDivElement>(null);
  const [length, setLength] = useState(11);
  useLayoutEffect(() => {
    const element = box.current!;
    const measure = () => {
      if (element.clientWidth === 0) return;
      const card = parseFloat(getComputedStyle(element.querySelector(".card") ?? element).width);
      setLength(Math.max(6, Math.floor((element.clientWidth - card) / TOUCH) + 1));
    };
    const watcher = new ResizeObserver(measure);
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [deal]);
  return { box, length };
}
