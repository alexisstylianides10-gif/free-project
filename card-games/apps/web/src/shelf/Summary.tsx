import { Celebration } from "../Celebration.tsx";
import { Counted } from "../Counted.tsx";
import { Rich } from "../Rich.tsx";
import { SmallCard } from "../Card.tsx";
import type { Language, Strings } from "../strings.ts";
import { type Spec, type View, byNumber, fill, say, sideOfSeat } from "./spec.ts";
import type { Words } from "./words.ts";

interface Props {
  spec: Spec;
  view: View;
  sides: string[];
  busy: boolean;
  problem: boolean;
  movedOn: string | null;
  t: Strings;
  x: Words;
  language: Language;
  onNext: () => void;
  onLeave: () => void;
  children?: preact.ComponentChildren;
}

/** Whether a finished hand, or the game, went well for the player who looks at it. */
export function wentWell(spec: Pick<Spec, "pairs" | "lowWins">, { winner, result, seat, seats }: View): boolean {
  const mine = sideOfSeat(spec, seat, seats);
  if (winner) return winner[mine] === 1;
  const { gains } = result!;
  const best = spec.lowWins ? Math.min(...gains) : Math.max(...gains);
  return gains[mine] === best && gains.some((g) => g !== best);
}

const number = (n: number) => (n === 0 ? "–" : n < 0 ? `−${-n}` : `${n}`);

/** The score sheet after a hand, and the end of the game. */
export function Summary({ spec, view, sides, busy, problem, movedOn, t, x, language, onNext, onLeave, children }: Props) {
  const { rows, gains, note } = view.result!;
  const mine = sideOfSeat(spec, view.seat, view.seats);
  const over = view.winner !== null;
  const winners = sides.filter((_, i) => view.winner?.[i] === 1);
  const paired = spec.pairs && view.seats === 4;
  const title = !over ? x.handDone(view.deal)
    : winners.length > 1 ? x.tied(winners.join(", "))
    : view.winner![mine] === 1 ? (paired ? x.weWon : x.won) : paired ? x.theyWon : x.lost(winners[0]!);
  const two = sides.length === 2;
  const order = two ? [mine, 1 - mine] : sides.map((_, i) => i).sort((a, b) => (view.scores[a]! - view.scores[b]!) * (spec.lowWins ? 1 : -1));
  const total = (side: number) => <Counted from={view.scores[side]! - gains[side]!} to={view.scores[side]!} />;
  const rest = (seat: number) => spec.rummy?.rest(view, seat) ?? null;
  const text = note && (spec.noteText?.(note, view) ?? spec.notes[note.key]);
  // With one line that says the same as the sum, the line is enough.
  const shown = rows.filter((r) => !r.values.every((v, i) => v === gains[i]) || rows.length > 1);
  return (
    <div class="veil">
      {wentWell(spec, view) && <Celebration big={over} />}
      <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="summary-title">
        <h2 id="summary-title">{title}</h2>
        {two && !spec.rummy ? (
          <table class="xeri-sheet">
            <thead><tr><td />{order.map((s) => <th key={s} scope="col">{sides[s]}</th>)}</tr></thead>
            <tbody>
              {shown.map(({ key, values }) => (
                <tr key={key}><th scope="row">{say(spec.rows[key]!, language)}</th>{order.map((s) => <td key={s}>{number(values[s]!)}</td>)}</tr>
              ))}
              <tr class="sum"><th scope="row">{x.thisHand}</th>{order.map((s) => <td key={s}>{number(gains[s]!)}</td>)}</tr>
            </tbody>
            <tfoot><tr><th scope="row">{t.rowTotal}</th>{order.map((s) => <td key={s}>{total(s)}</td>)}</tr></tfoot>
          </table>
        ) : (
          <table class="agonia-sheet">
            <thead><tr><th />{shown.map(({ key }) => <th key={key} scope="col">{say(spec.rows[key]!, language)}</th>)}<th scope="col">{x.thisHand}</th><th scope="col">{x.total}</th></tr></thead>
            <tbody>
              {order.map((s) => (
                <tr key={s} class={s === mine ? "mine" : ""}>
                  <th scope="row">
                    <b>{sides[s]}</b>
                    {rest(s) && <span class="rest">{byNumber(rest(s)!).map((c, i) => <SmallCard key={i} card={c} t={t} />)}</span>}
                  </th>
                  {shown.map(({ key, values }) => <td key={key}>{number(values[s]!)}</td>)}
                  <td>{gains[s]! > 0 ? `+${gains[s]}` : number(gains[s]!)}</td>
                  <td class="total">{total(s)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {text && <p class="next-up"><Rich text={fill(say(text, language), { ...(note!.n === undefined ? {} : { n: note!.n }), who: note!.side === undefined ? "" : sides[note!.side]! }, language)} t={t} /></p>}
        {children}
        {(movedOn || problem) && <p class="moved-on" role="status">{problem ? t.moveFailed : movedOn}</p>}
        <div class="buttons">
          {over && <button type="button" class="plain" onClick={onLeave}>{t.leave}</button>}
          <button type="button" class="main" autofocus disabled={busy} onClick={onNext}>{over ? t.again : x.nextHand}</button>
        </div>
      </section>
    </div>
  );
}
