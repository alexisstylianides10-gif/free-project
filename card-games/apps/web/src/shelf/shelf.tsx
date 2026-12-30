import { useEffect } from "preact/hooks";
import { Company } from "../Company.tsx";
import type { BoardProps, GameUI, StartProps } from "../games.ts";
import { REGULARS } from "../regulars.ts";
import { play } from "../sound.ts";
import { useFinishedHand, useNext } from "../table-hooks.ts";
import { REST } from "../tricks.tsx";
import type { Props } from "./hooks.ts";
import { RummyTable } from "./Rummy.tsx";
import { type Spec, type View, say } from "./spec.ts";
import { Start } from "./Start.tsx";
import { Summary, wentWell } from "./Summary.tsx";
import { Table } from "./Table.tsx";
import { words } from "./words.ts";

function Board({ spec, t, language, said, onLeave, ...rest }: BoardProps & { spec: Spec }) {
  const { screen, seat } = rest as unknown as Props;
  const x = words[language];
  const names = screen.players.map((p, i) => (i === screen.seat ? t.you : (p.kind === "person" && p.name) || REGULARS[i]!.name[language]));
  const paired = spec.pairs && names.length === 4;
  const sides = !paired ? names : screen.seat % 2 === 0 ? [t.we, t.they] : [t.they, t.we];
  const { hand, movedOn, close } = useFinishedHand<View>(screen, spec.rummy ? 700 : REST);
  const { next, busy, problem } = useNext(seat, hand, movedOn, close);
  useEffect(() => {
    if (hand) play(wentWell(spec, hand.view) ? (hand.view.winner ? "gameWon" : "handWon") : "handLost");
  }, [hand?.key]);
  const Middle = spec.rummy ? RummyTable : Table;
  return (
    <>
      <Middle key={screen.round} spec={spec} screen={screen} seat={seat} names={names} sides={sides} said={said} t={t} x={x} language={language} />
      {hand && (
        <Summary key={hand.key} spec={spec} view={hand.view} sides={sides} busy={busy} problem={problem} movedOn={movedOn ? (hand.round === screen.round ? t.movedOn : t.gameMovedOn) : null} t={t} x={x} language={language} onNext={next} onLeave={onLeave}>
          <Company screen={screen} names={names} said={said} onReact={seat.react} t={t} />
        </Summary>
      )}
    </>
  );
}

/** Makes a game's half of the web app out of its Spec. */
export function shelfUI(spec: Spec): GameUI {
  return {
    id: spec.id,
    words(_, language) {
      const x = words[language];
      const title = say(spec.title, language);
      return { title, share: x.share(title, spec.asked), invitedBy: (names) => x.invitedBy(title, spec.asked, names) };
    },
    Start: (props: StartProps) => <Start spec={spec} {...props} />,
    Board: (props: BoardProps) => <Board spec={spec} {...props} />,
  };
}
