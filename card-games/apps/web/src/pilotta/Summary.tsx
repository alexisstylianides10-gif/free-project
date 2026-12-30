import { type View, otherTeam, teamOf } from "@cards/pilotta";
import { useEffect, useState } from "preact/hooks";
import { Celebration } from "../Celebration.tsx";
import type { Strings } from "../strings.ts";
import { SuitMark } from "./Card.tsx";

interface Props {
  view: View;
  busy: boolean;
  problem: boolean;
  /** Set when the others are already playing on. */
  movedOn: string | null;
  t: Strings;
  onNext: () => void;
  onLeave: () => void;
  onReview: () => void;
  /** A game of the journey, which leads back to the map. */
  journey: boolean;
  children?: preact.ComponentChildren;
}

/** Counts up from the score before this hand. */
function Counted({ from, to }: { from: number; to: number }) {
  const [shown, setShown] = useState(() => (matchMedia("(prefers-reduced-motion: reduce)").matches ? to : from));
  useEffect(() => {
    if (shown === to) return;
    const timer = setTimeout(() => setShown(shown + Math.sign(to - shown)), shown === from ? 500 : Math.max(16, 700 / Math.abs(to - from)));
    return () => clearTimeout(timer);
  }, [shown, to]);
  return <>{shown}</>;
}

/** The score sheet after a hand, and the end of the game. */
export function Summary({ view, busy, problem, movedOn, t, onNext, onLeave, onReview, journey, children }: Props) {
  const { contract, made, reached, capot, sheet } = view.result!;
  const us = teamOf(view.seat);
  const them = otherTeam(us);
  const ours = teamOf(contract.seat) === us;
  const over = view.winner !== null;
  const good = over ? view.winner === us : sheet[us].total > sheet[them].total;
  const rows = [
    [t.rowBid, "bid"],
    [t.rowTricks, "tricks"],
    [t.rowDeclarations, "declarations"],
    [t.rowPilotta, "pilotta"],
  ] as const;

  return (
    <div class="veil">
      {good && <Celebration big={over} />}
      <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="summary-title">
        <h2 id="summary-title">
          {over ? (view.winner === us ? t.won : t.lostGame) : made ? t.made(ours) : t.failed(ours)}
        </h2>
        <p class="reached">
          {t.reached(contract.points, reached)} <SuitMark suit={contract.trump} label={t.suits[contract.trump]} />
          {contract.multiplier > 1 && <b> ×{contract.multiplier}</b>}
          {capot !== null && <b> · {t.allTricks}</b>}
        </p>
        <table>
          <thead>
            <tr><td /><th scope="col">{t.we}</th><th scope="col">{t.they}</th></tr>
          </thead>
          <tbody>
            {rows.filter(([, key]) => sheet[0][key] + sheet[1][key] > 0).map(([name, key]) => (
              <tr key={key}><th scope="row">{name}</th><td>{sheet[us][key] || "–"}</td><td>{sheet[them][key] || "–"}</td></tr>
            ))}
            <tr class="sum"><th scope="row">{t.rowHand}</th><td>{sheet[us].total}</td><td>{sheet[them].total}</td></tr>
          </tbody>
          <tfoot>
            <tr><th scope="row">{t.rowTotal}</th><td><Counted from={view.scores[us] - sheet[us].total} to={view.scores[us]} /></td><td><Counted from={view.scores[them] - sheet[them].total} to={view.scores[them]} /></td></tr>
          </tfoot>
        </table>
        {children}
        <button type="button" class="plain" onClick={onReview}>{over ? t.reviewGame : t.reviewHand}</button>
        {(movedOn || problem) && <p class="moved-on" role="status">{problem ? t.moveFailed : movedOn}</p>}
        <div class="buttons">
          {over && journey && view.winner === us ? (
            <>
              <button type="button" class="plain" disabled={busy} onClick={onNext}>{t.tryAgain}</button>
              <button type="button" class="main" autofocus onClick={onLeave}>{t.toMap}</button>
            </>
          ) : (
            <>
              {over && <button type="button" class="plain" onClick={onLeave}>{journey ? t.toMap : t.leave}</button>}
              <button type="button" class="main" autofocus disabled={busy} onClick={onNext}>{over ? (journey ? t.tryAgain : t.again) : t.nextHand}</button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
