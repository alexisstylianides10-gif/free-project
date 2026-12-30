import type { View } from "@cards/agonia";
import { Celebration } from "../Celebration.tsx";
import { SmallCard } from "../Card.tsx";
import { Counted } from "../Counted.tsx";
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
  x: Words;
  onNext: () => void;
  onLeave: () => void;
  children?: preact.ComponentChildren;
}

/** Whether a finished round, or the game, went well for the player who looks at it. */
export const wentWell = ({ winner, result, seat }: View): boolean => (winner !== null ? winner === seat : result!.out === seat);

/** What everyone was left with, and the end of the game. The best score comes first. */
export function Summary({ view, names, busy, problem, movedOn, t, x, onNext, onLeave, children }: Props) {
  const { winner, seat, scores } = view;
  const { hands, points, out } = view.result!;
  const over = winner !== null;
  const order = names.map((_, s) => s).sort((a, b) => scores[a]! - scores[b]!);
  return (
    <div class="veil">
      {wentWell(view) && <Celebration big={over} />}
      <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="summary-title">
        <h2 id="summary-title">{!over ? x.roundDone(view.deal) : winner === seat ? x.won : x.lost(names[winner]!)}</h2>
        <table class="agonia-sheet">
          <thead><tr><th scope="col">{x.left}</th><th scope="col">{x.round}</th><th scope="col">{x.total}</th></tr></thead>
          <tbody>
            {order.map((s) => (
              <tr key={s} class={s === seat ? "mine" : ""}>
                <th scope="row">
                  <b>{names[s]}</b>
                  <span class="rest">{hands[s]!.length === 0 ? <small>{x.noCards}</small> : sortHand(hands[s]!).map((c) => <SmallCard key={c} card={c} t={t} />)}</span>
                </th>
                <td>{points[s] === 0 ? "–" : `+${points[s]}`}</td>
                <td class="total"><Counted from={scores[s]! - points[s]!} to={scores[s]!} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {out === null && <p class="next-up">{x.blocked}</p>}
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
