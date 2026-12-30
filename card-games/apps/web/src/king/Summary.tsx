import { HANDS, type View } from "@cards/king";
import { Celebration } from "../Celebration.tsx";
import { signed } from "../Counted.tsx";
import type { Strings } from "../strings.ts";
import { Sheet } from "./Sheet.tsx";
import type { Words } from "./words.ts";

interface Props {
  view: View;
  names: string[];
  busy: boolean;
  problem: boolean;
  /** Set when the others are already playing on. */
  movedOn: string | null;
  t: Strings;
  k: Words;
  onNext: () => void;
  onLeave: () => void;
  children?: preact.ComponentChildren;
}

/** Whether a finished hand, or the game, went well for the player who looks at it. */
export function wentWell({ winner, result, seat }: View): boolean {
  if (winner) return winner[seat] === 1;
  return result!.points[seat] === Math.max(...result!.points);
}

/** The score sheet after a hand, and the end of the game. */
export function Summary({ view, names, busy, problem, movedOn, t, k, onNext, onLeave, children }: Props) {
  const { winner, seat } = view;
  const points = view.result!.points[seat]!;
  const place = winner?.[seat];
  const next = HANDS[view.deal];
  return (
    <div class="veil">
      {wentWell(view) && (winner || points > 0) && <Celebration big={winner !== null} />}
      <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="summary-title">
        <h2 id="summary-title">
          {winner === null ? k.handDone(view.deal) : place === 1 ? (winner.filter((p) => p === 1).length > 1 ? k.wonShared : k.won) : k.place(place!)}
        </h2>
        {winner === null && <p class="hand-points">{k.kinds[view.kind]}: <b>{t.you} {points > 0 ? "+" : ""}{signed(points)}</b></p>}
        <Sheet view={view} names={names} latest t={t} k={k} />
        {next && winner === null && <p class="next-up">{k.nextUp} <b>{k.kinds[next]}</b> · {k.rules[next]}</p>}
        {children}
        {(movedOn || problem) && <p class="moved-on" role="status">{problem ? t.moveFailed : movedOn}</p>}
        <div class="buttons">
          {winner && <button type="button" class="plain" onClick={onLeave}>{t.leave}</button>}
          <button type="button" class="main" autofocus disabled={busy} onClick={onNext}>{winner ? t.again : t.nextHand}</button>
        </div>
      </section>
    </div>
  );
}
