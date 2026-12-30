import { type Team, type View, teamOf } from "@cards/xeri";
import { Celebration } from "../Celebration.tsx";
import { Counted } from "../Counted.tsx";
import type { Strings } from "../strings.ts";
import type { Words } from "./words.ts";

interface Props {
  view: View;
  /** What each side is called, by team. */
  sides: [string, string];
  busy: boolean;
  problem: boolean;
  /** Set when the others are already playing on. */
  movedOn: string | null;
  t: Strings;
  x: Words;
  onNext: () => void;
  onLeave: () => void;
  children?: preact.ComponentChildren;
}

/** Whether a finished round, or the game, went well for the player who looks at it. */
export function wentWell({ winner, result, seat }: View): boolean {
  const us = teamOf(seat);
  if (winner !== null) return winner === us;
  return result!.sheet[us].total > result!.sheet[us === 0 ? 1 : 0].total;
}

/** The score sheet after a round, and the end of the game. */
export function Summary({ view, sides, busy, problem, movedOn, t, x, onNext, onLeave, children }: Props) {
  const { sheet, left } = view.result!;
  const us = teamOf(view.seat);
  const them: Team = us === 0 ? 1 : 0;
  const over = view.winner !== null;
  const rows = [
    [x.rowXeris, "xeris"],
    [x.honours, "honours"],
    [x.goodTen, "goodTen"],
    [x.goodTwo, "goodTwo"],
    [x.most(sheet[us].cards, sheet[them].cards), "most"],
  ] as const;
  const number = (n: number) => (n === 0 ? "–" : n);
  return (
    <div class="veil">
      {wentWell(view) && <Celebration big={over} />}
      <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="summary-title">
        <h2 id="summary-title">{!over ? x.roundDone(view.deal) : view.winner === us ? x.won : x.lost(sides[them])}</h2>
        <table class="xeri-sheet">
          <thead><tr><td /><th scope="col">{sides[us]}</th><th scope="col">{sides[them]}</th></tr></thead>
          <tbody>
            {rows.map(([name, key]) => (
              <tr key={key}><th scope="row">{name}</th><td>{number(sheet[us][key])}</td><td>{number(sheet[them][key])}</td></tr>
            ))}
            <tr class="sum"><th scope="row">{x.thisRound}</th><td>{sheet[us].total}</td><td>{sheet[them].total}</td></tr>
          </tbody>
          <tfoot>
            <tr><th scope="row">{t.rowTotal}</th>{[us, them].map((team) => <td key={team}><Counted from={view.scores[team] - sheet[team].total} to={view.scores[team]} /></td>)}</tr>
          </tfoot>
        </table>
        {left && <p class="next-up">{x.leftOver(left.count, sides[left.team])}</p>}
        {children}
        {(movedOn || problem) && <p class="moved-on" role="status">{problem ? t.moveFailed : movedOn}</p>}
        <div class="buttons">
          {over && <button type="button" class="plain" onClick={onLeave}>{t.leave}</button>}
          <button type="button" class="main" autofocus disabled={busy} onClick={onNext}>{over ? t.again : x.nextRound}</button>
        </div>
      </section>
    </div>
  );
}
