import { type View, otherTeam, teamOf } from "@cards/pilotta";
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
}

/** The score sheet after a hand, and the end of the game. */
export function Summary({ view, busy, problem, movedOn, t, onNext, onLeave, onReview }: Props) {
  const { contract, made, reached, capot, sheet } = view.result!;
  const us = teamOf(view.seat);
  const them = otherTeam(us);
  const ours = teamOf(contract.seat) === us;
  const over = view.winner !== null;
  const rows = [
    [t.rowBid, "bid"],
    [t.rowTricks, "tricks"],
    [t.rowDeclarations, "declarations"],
    [t.rowPilotta, "pilotta"],
  ] as const;

  return (
    <div class="veil">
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
            <tr><th scope="row">{t.rowTotal}</th><td>{view.scores[us]}</td><td>{view.scores[them]}</td></tr>
          </tfoot>
        </table>
        <button type="button" class="plain" onClick={onReview}>{over ? t.reviewGame : t.reviewHand}</button>
        {(movedOn || problem) && <p class="moved-on" role="status">{problem ? t.moveFailed : movedOn}</p>}
        <div class="buttons">
          {over && <button type="button" class="plain" onClick={onLeave}>{t.leave}</button>}
          <button type="button" class="main" autofocus disabled={busy} onClick={onNext}>{over ? t.again : t.nextHand}</button>
        </div>
      </section>
    </div>
  );
}
