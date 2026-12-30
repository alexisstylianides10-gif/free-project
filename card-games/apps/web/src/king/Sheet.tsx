import { HANDS, type HandResult, type View } from "@cards/king";
import { SuitMark } from "../Card.tsx";
import { signed } from "../Counted.tsx";
import type { Strings } from "../strings.ts";
import type { Words } from "./words.ts";

/** Your own column comes first, then the others in playing order. */
export const seatsFrom = (seat: number) => [0, 1, 2, 3].map((i) => (seat + i) % 4);

/** The score sheet: a row for each hand and a column for each player. */
export function Sheet({ view, names, latest, t, k }: { view: View; names: string[]; /** Marks the last row. */ latest: boolean; t: Strings; k: Words }) {
  const seats = seatsFrom(view.seat);
  const best = Math.max(...view.scores);
  const row = (kind: HandResult["kind"], i: number) => {
    const result = view.sheet[i];
    return (
      <tr key={i} class={`${latest && i === view.sheet.length - 1 ? "latest" : ""} ${result ? "" : "to-come"}`}>
        <th scope="row">{k.kinds[kind]}{result?.trump && <> <SuitMark suit={result.trump} label={t.suits[result.trump]} /></>}</th>
        {seats.map((s) => <td key={s}>{result ? (result.points[s] === 0 ? "–" : signed(result.points[s]!)) : ""}</td>)}
      </tr>
    );
  };
  return (
    <table class="king-sheet">
      <thead><tr><td />{seats.map((s) => <th key={s} scope="col"><span>{names[s]}</span></th>)}</tr></thead>
      <tbody>{HANDS.map(row)}</tbody>
      <tfoot><tr><th scope="row">{k.total}</th>{seats.map((s) => <td key={s} class={view.scores[s] === best && view.sheet.length > 0 ? "best" : ""}>{signed(view.scores[s]!)}</td>)}</tr></tfoot>
    </table>
  );
}
