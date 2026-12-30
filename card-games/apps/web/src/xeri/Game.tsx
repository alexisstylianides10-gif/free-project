import type { Reaction } from "@cards/core";
import { type Action, type Card, type Hint, TARGET, type Team, type View, teamOf } from "@cards/xeri";
import { useEffect, useState } from "preact/hooks";
import { CardFace, cardName } from "../Card.tsx";
import { ClockBar, useClock } from "../Clock.tsx";
import { Company } from "../Company.tsx";
import type { Mood } from "../Face.tsx";
import { FACES, ReactionRow, type Said } from "../Reactions.tsx";
import { REGULARS } from "../regulars.ts";
import { Rich } from "../Rich.tsx";
import { Score } from "../Score.tsx";
import { play } from "../sound.ts";
import type { Language, Strings } from "../strings.ts";
import type { Screen, Seat as TableSeat } from "../table.ts";
import { company, useDealing, useFinishedHand, useNext, useNotice, useSending } from "../table-hooks.ts";
import { REST, Seat, sideOf, useFlight } from "../tricks.tsx";
import { moveText, whyText } from "./advice.ts";
import { sortHand } from "./sort.ts";
import { Summary, wentWell } from "./Summary.tsx";
import { type Words, words } from "./words.ts";

interface Props {
  screen: Screen<View> & { view: View };
  seat: TableSeat<View, Action, Hint>;
  t: Strings;
  language: Language;
  said: Said;
  onLeave: () => void;
}

export function Game(props: Props) {
  const { screen, seat, t, language, said, onLeave } = props;
  const x = words[language];
  const names = screen.players.map((p, i) => (i === screen.seat ? t.you : (p.kind === "person" && p.name) || REGULARS[i]!.name[language]));
  // Two players have names, two pairs are us and them.
  const sides = (names.length === 2 ? names : teamOf(screen.seat) === 0 ? [t.we, t.they] : [t.they, t.we]) as [string, string];
  const { hand, movedOn, close } = useFinishedHand(screen, REST);
  const { next, busy, problem } = useNext(seat, hand, movedOn, close);
  useEffect(() => {
    if (!hand) return;
    play(wentWell(hand.view) ? (hand.view.winner !== null ? "gameWon" : "handWon") : "handLost");
  }, [hand?.key]);
  return (
    <>
      <Table key={screen.round} {...props} names={names} sides={sides} x={x} />
      {hand && (
        <Summary key={hand.key} view={hand.view} sides={sides} busy={busy} problem={problem} movedOn={movedOn ? (hand.round === screen.round ? t.movedOn : t.gameMovedOn) : null} t={t} x={x} onNext={next} onLeave={onLeave}>
          <Company screen={screen} names={names} said={said} onReact={seat.react} t={t} />
        </Summary>
      )}
    </>
  );
}

/** Keeps a pile that has just been taken on the table for a moment. True until then. */
function useResting(view: View): boolean {
  const key = `${view.deal}.${view.played}`;
  const [cleared, setCleared] = useState("");
  const swept = view.last !== null && view.pileSize === 0;
  const resting = swept && cleared !== key;
  useEffect(() => {
    if (!swept) return;
    const timer = setTimeout(() => setCleared(key), REST);
    return () => clearTimeout(timer);
  }, [key, swept]);
  return resting;
}

function useTableSounds({ deal, played, last, seat, legal }: View, resting: boolean) {
  useEffect(() => {
    if (!last) return;
    play("card");
    if (last.took === 0) return;
    const timer = setTimeout(() => play(teamOf(last.seat) === teamOf(seat) ? "ourTrick" : "theirTrick"), 450);
    return () => clearTimeout(timer);
  }, [deal, played]);
  const myTurn = legal !== null && !resting;
  useEffect(() => {
    if (!myTurn) return;
    const timer = setTimeout(() => play("turn"), 250);
    return () => clearTimeout(timer);
  }, [myTurn]);
}

const UNDER = [[-7, 6, -9], [8, 3, 7], [-3, -5, 14]] as const;

/** What lies on the table: the top card, a glimpse of the one below, and how many there are. */
function Pile({ view, resting, names, target, t, x }: { view: View; resting: boolean; names: string[]; target: preact.Ref<HTMLSpanElement>; t: Strings; x: Words }) {
  const { last, opening, top } = view;
  const seats = names.length;
  if (opening) {
    return (
      <div class="heap">
        {opening.map((card, i) => (
          <span key={card} class="card first" role="img" aria-label={cardName(card, t)} style={{ "--i": i }}><CardFace card={card} /></span>
        ))}
        <b class="many">{x.opening}</b>
      </div>
    );
  }
  const card = resting ? last!.card : top;
  if (!card || !last) return <div class="heap"><span class="nothing">{x.empty}</span></div>;
  // Cards left at the end of the round go to the side that took last.
  const { left } = view.result ?? { left: null };
  const taker = last.took > 0 ? last.seat : left ? (left.team === teamOf(view.seat) ? view.seat : (view.seat + 1) % seats) : null;
  const size = resting ? last.took || (left?.count ?? 1) : view.pileSize;
  const still = resting && taker !== null ? "still" : "";
  return (
    <div class={`heap ${still && `to-${sideOf(taker!, view.seat, seats)}`}`} key={view.played}>
      {UNDER.slice(0, Math.max(0, size - 2)).map(([a, b, turn]) => (
        <span key={turn} class={`card under ${still}`} style={{ "--a": `${a}px`, "--b": `${b}px`, "--turn": `${turn}deg` }} aria-hidden="true" />
      ))}
      {last.on && size > 1 && <span class={`card below ${still}`} aria-hidden="true"><CardFace card={last.on} /></span>}
      <span
        ref={last.seat === view.seat ? target : null}
        role="img"
        aria-label={resting ? `${names[last.seat]}: ${cardName(card, t)}` : x.pileLabel(size, cardName(card, t))}
        class={`card played ${sideOf(last.seat, view.seat, seats)} ${still && "still last"} ${last.took > 0 ? "winner" : ""}`}
      >
        <CardFace card={card} />
      </span>
      {last.took > 0 && last.xeri === 0 && <b class={`gain ${teamOf(last.seat) === teamOf(view.seat) ? "ours" : ""}`} aria-hidden="true">{x.taken(last.took)}</b>}
      {!resting && <b class={`many ${size === 1 ? "lone" : ""}`} aria-hidden="true">{size === 1 ? x.lone : x.cards(size)}</b>}
    </div>
  );
}

function Table({ screen, seat: { send, hint: askHint, react }, t, x, names, sides, said }: Props & { names: string[]; sides: [string, string]; x: Words }) {
  const { view, players, friends } = screen;
  const { last, legal } = view;
  const us = teamOf(view.seat);
  const them: Team = us === 0 ? 1 : 0;
  const countdown = useClock(screen);
  const alone = !company(screen);
  const resting = useResting(view);
  const dealt = view.deal * 10 + view.batch;
  const dealing = useDealing(dealt);
  useTableSounds(view, resting);
  const [notice, setNotice] = useNotice();
  const [reacting, setReacting] = useState(false);
  const [lifted, setLifted] = useState<Card | null>(null);
  const [busy, setBusy] = useSending(view.version);
  const [hint, setHint] = useState<{ version: number; hint: Hint } | null>(null);
  const [asking, setAsking] = useState(false);

  const advice = hint?.version === view.version ? hint.hint : null;
  const advised = advice?.action.type === "play" ? advice.action.card : null;
  const help = async () => {
    setAsking(true);
    try {
      const found = await askHint(view.version);
      if (found) setHint({ version: view.version, hint: found });
    } catch {
      setNotice(t.noHint);
    }
    setAsking(false);
  };
  const { from, target } = useFlight(last?.seat === view.seat ? last.card : undefined);
  const tap = async (card: Card, element: HTMLElement) => {
    if (!legal || busy) return;
    if (lifted !== card) return setLifted(card);
    from.current = { card, box: element.getBoundingClientRect() };
    setBusy(true);
    const error = await send(view.version, { type: "play", card });
    setBusy(false);
    setLifted(null);
    if (error && error !== "outOfDate") setNotice(t.moveFailed);
  };

  const finished = view.result !== null;
  const taking = resting && last!.took > 0 ? last! : null;
  // Among friends the bots keep quiet.
  const quip: [number, Reaction] | null = alone && taking && taking.xeri > 0 && taking.seat !== view.seat ? [taking.seat, "haha"] : null;
  const rival = taking && taking.xeri > 0 && taking.seat === view.seat ? (view.seat + 1) % names.length : null;
  const moodOf = (seat: number): Mood => {
    if (taking) return teamOf(taking.seat) === teamOf(seat) ? "happy" : taking.xeri > 0 ? "sad" : "calm";
    return view.turn === seat && !finished ? "thinking" : "calm";
  };
  const bubble = (seat: number) => {
    const reaction = said[seat] ?? (quip?.[0] === seat ? quip[1] : alone && rival === seat ? "ouch" : undefined);
    return reaction && <span key={reaction} class="bubble reaction"><i aria-hidden="true">{FACES[reaction]}</i> {t.reactions[reaction]}</span>;
  };
  const place = (seat: number) => (
    <Seat key={seat} look={REGULARS[seat]!.look} mood={moodOf(seat)} view={view} seat={seat} name={names[seat]!} player={players[seat]!} friends={friends} partners={names.length === 4} countdown={countdown} t={t}>{bubble(seat)}</Seat>
  );
  const mover = players[view.turn]!;
  const status = finished ? "" : legal ? (lifted ? t.yourPlayAgain : t.yourPlay) : mover.kind === "person" && !mover.here ? t.awayTurn(names[view.turn]!) : t.theirTurn(names[view.turn]!);
  const noteOf = (team: Team) => [x.cards(view.taken[team]), ...(view.xeris[team].length > 0 ? [x.xeris(view.xeris[team].length)] : [])].join(" · ");
  const hand = sortHand(view.hand);

  return (
    <main class="game xeri">
      <header class="scores">
        <Score name={sides[us]} score={view.scores[us]} target={TARGET} note={noteOf(us)} />
        <div class="contract"><span>{x.deck}</span><strong>{view.deckLeft}</strong></div>
        <Score name={sides[them]} score={view.scores[them]} target={TARGET} note={noteOf(them)} />
      </header>

      <div class="felt">
        {names.map((_, i) => (view.seat + i) % names.length).reverse().map(place)}
        <Pile view={view} resting={resting} names={names} target={target} t={t} x={x} />
        {taking && taking.xeri > 0 && (
          <div class={`splash ${teamOf(taking.seat) === us ? "ours" : ""}`} key={view.played} role="status">
            <strong>{x.xeri}</strong>
            <span>{names[taking.seat]} +{taking.xeri}</span>
          </div>
        )}
      </div>

      <div class="status-row">
        {!alone && (
          <span class="react">
            <button type="button" class="react-button" aria-label={t.react} aria-expanded={reacting} onClick={() => setReacting(!reacting)}>😀</button>
            {reacting && <ReactionRow t={t} onReact={(r) => { react(r); setReacting(false); }} />}
          </span>
        )}
        <p class={`status ${legal ? "mine" : ""}`} role="status">{notice ?? status}</p>
        {legal && !resting && <ClockBar countdown={countdown} />}
        {alone && legal && !advice && <button type="button" class="hint-button" disabled={asking} onClick={help}>{t.hint}</button>}
      </div>
      {advice && (
        <div class="hint" role="status">
          <p>
            <strong>{t.suggest} <Rich text={moveText(advice.action, x)} t={t} /></strong>
            <Rich text={whyText(advice.why, x)} t={t} />
          </p>
        </div>
      )}

      <div class={`fan ${dealing ? "dealing" : ""}`} role="group" aria-label={t.hand} key={dealt}>
        <div class="fan-row" style={{ "--n": 6, "--c": hand.length }}>
          {hand.map((card, i) => (
            <button
              key={card}
              type="button"
              style={{ "--i": i }}
              class={`card ${lifted === card ? "lifted" : ""} ${advised === card ? "advised" : ""}`}
              aria-label={cardName(card, t)}
              aria-pressed={lifted === card}
              aria-disabled={!legal}
              onClick={(e) => void tap(card, e.currentTarget)}
            >
              <CardFace card={card} />
            </button>
          ))}
        </div>
      </div>
    </main>
  );
}
