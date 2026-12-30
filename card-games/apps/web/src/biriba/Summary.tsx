import { type View, teamOf } from "@cards/biriba";
import { SmallCard } from "../Card.tsx";
import { Celebration } from "../Celebration.tsx";
import { Counted, signed } from "../Counted.tsx";
import type { Strings } from "../strings.ts";
import { sortHand } from "./sort.ts";
import type { Words } from "./words.ts";

interface Props {
  view: View;
  names: string[];
  busy: boolean;
  problem: boolean;
  /** Set when the others are already playing on. */
  movedOn: string | null;
  t: Strings;
  b: Words;
  onNext: () => void;
  onLeave: () => void;
  children?: preact.ComponentChildren;
}

/** The score sheet after a hand, and the end of the game. */
export function Summary({ view, names, busy, problem, movedOn, t, b, onNext, onLeave, children }: Props) {
  const { closer, sheet, left } = view.result!;
  const us = teamOf(view.seat);
  const them = us === 0 ? 1 : 0;
  const over = view.winner !== null;
  const good = over ? view.winner === us : sheet[us].total > sheet[them].total;
  const rows = [
    [b.rowBiribas, "biribas"],
    [b.rowTable, "table"],
    [b.rowHand, "hand"],
    [b.rowClosing, "closing"],
    [b.rowBiribaki, "biribaki"],
  ] as const;
  const number = (n: number) => (n === 0 ? "–" : signed(n));

  return (
    <div class="veil">
      {good && <Celebration big={over} />}
      <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="summary-title">
        <h2 id="summary-title">{over ? (view.winner === us ? t.won : t.lostGame) : closer === null ? b.ranOut : b.closedBy(teamOf(closer) === us)}</h2>
        {closer !== null && <p>{b.closer(names[closer]!)}</p>}
        <table>
          <thead>
            <tr><td /><th scope="col">{t.we}</th><th scope="col">{t.they}</th></tr>
          </thead>
          <tbody>
            {rows.filter(([, key]) => sheet[0][key] !== 0 || sheet[1][key] !== 0).map(([name, key]) => (
              <tr key={key}><th scope="row">{name}</th><td>{number(sheet[us][key])}</td><td>{number(sheet[them][key])}</td></tr>
            ))}
            <tr class="sum"><th scope="row">{t.rowHand}</th><td>{number(sheet[us].total)}</td><td>{number(sheet[them].total)}</td></tr>
          </tbody>
          <tfoot>
            <tr><th scope="row">{t.rowTotal}</th><td><Counted from={view.scores[us] - sheet[us].total} to={view.scores[us]} /></td><td><Counted from={view.scores[them] - sheet[them].total} to={view.scores[them]} /></td></tr>
          </tfoot>
        </table>
        <details class="left-over">
          <summary>{b.leftInHands}</summary>
          <dl>
            {left.map((hand, seat) => (
              <div key={seat}>
                <dt>{names[seat]}</dt>
                <dd>{hand.length === 0 ? b.empty : sortHand(hand, "suit").map(({ card, key }) => <SmallCard key={key} card={card} t={t} />)}</dd>
              </div>
            ))}
          </dl>
        </details>
        {children}
        {(movedOn || problem) && <p class="moved-on" role="status">{problem ? t.moveFailed : movedOn}</p>}
        <div class="buttons">
          {over && <button type="button" class="plain" onClick={onLeave}>{t.leave}</button>}
          <button type="button" class="main" autofocus disabled={busy} onClick={onNext}>{over ? t.again : t.nextHand}</button>
        </div>
      </section>
    </div>
  );
}
