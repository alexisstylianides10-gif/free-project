import type { Reaction } from "@cards/core";
import { type Action, type Card, type Hint, SUITS, type Suit, TARGET, type View, isSpecial, rankOf } from "@cards/agonia";
import { useEffect, useState } from "preact/hooks";
import { CardFace, SuitMark, cardName } from "../Card.tsx";
import { ClockBar, useClock } from "../Clock.tsx";
import { Company } from "../Company.tsx";
import type { Mood } from "../Face.tsx";
import { FACES, ReactionRow, type Said } from "../Reactions.tsx";
import { REGULARS } from "../regulars.ts";
import { Rich } from "../Rich.tsx";
import { play } from "../sound.ts";
import type { Language, Strings } from "../strings.ts";
import type { Screen, Seat as TableSeat } from "../table.ts";
import { company, useDealing, useFinishedHand, useNext, useNotice, useRowLength, useSending } from "../table-hooks.ts";
import { Seat, sideOf, useFlight } from "../tricks.tsx";
import { moveText, whyNot, whyText } from "./advice.ts";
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

/** How long the last card of a round stays before the score. */
const REST = 1300;
/** Time to see the 7 before its cards arrive by themselves. */
const HIT = 1500;

export function Game(props: Props) {
  const { screen, seat, t, language, said, onLeave } = props;
  const x = words[language];
  const names = screen.players.map((p, i) => (i === screen.seat ? t.you : (p.kind === "person" && p.name) || REGULARS[i]!.name[language]));
  const { hand, movedOn, close } = useFinishedHand(screen, REST);
  const { next, busy, problem } = useNext(seat, hand, movedOn, close);
  useEffect(() => {
    if (!hand) return;
    play(wentWell(hand.view) ? (hand.view.winner !== null ? "gameWon" : "handWon") : "handLost");
  }, [hand?.key]);
  return (
    <>
      <Table key={screen.round} {...props} names={names} x={x} />
      {hand && (
        <Summary key={hand.key} view={hand.view} names={names} busy={busy} problem={problem} movedOn={movedOn ? (hand.round === screen.round ? t.movedOn : t.gameMovedOn) : null} t={t} x={x} onNext={next} onLeave={onLeave}>
          <Company screen={screen} names={names} said={said} onReact={seat.react} t={t} />
        </Summary>
      )}
    </>
  );
}

function useTableSounds({ deal, moves, last, seat, legal }: View) {
  useEffect(() => {
    if (!last || last.type === "pass") return;
    play("card");
    const sound = last.type === "draw" ? (last.forced && last.seat === seat ? "theirTrick" : null) : isSpecial(last.card) ? "call" : null;
    if (!sound) return;
    const timer = setTimeout(() => play(sound), 220);
    return () => clearTimeout(timer);
  }, [deal, moves]);
  const myTurn = legal !== null;
  useEffect(() => {
    if (!myTurn) return;
    const timer = setTimeout(() => play("turn"), 350);
    return () => clearTimeout(timer);
  }, [myTurn]);
}

/** What just happened, in a few words. */
function newsOf({ last, due }: View, names: string[], x: Words): string | null {
  if (!last) return null;
  const name = names[last.seat]!;
  if (last.type === "draw") return last.shuffled ? x.shuffled : x.drew(name, last.count);
  if (last.type === "pass") return x.passed(name);
  const rank = rankOf(last.card);
  if (due > 0) return `+${due}`;
  if (rank === "8") return x.again(name);
  return rank === "9" ? x.skipped(names[(last.seat + 1) % names.length]!) : null;
}

/** The card everyone has to follow, a glimpse of the one below, and the suit an ace asked for. */
function Pile({ view, news, target, t, x }: { view: View; news: string | null; target: preact.Ref<HTMLSpanElement>; t: Strings; x: Words }) {
  const { top, below, last, suit, due } = view;
  const by = last?.type === "play" ? last.seat : null;
  const asked = rankOf(top) === "A";
  return (
    <div class="heap">
      <div key={`${view.deal}.${top}`}>
        {below && <span class="card below" aria-hidden="true"><CardFace card={below} /></span>}
        <span ref={by === view.seat ? target : null} role="img" aria-label={x.pileLabel(cardName(top, t))} class={`card played ${by === null ? "" : sideOf(by, view.seat, view.handSizes.length)}`}>
          <CardFace card={top} />
        </span>
        {asked && <span class="asked" role="img" aria-label={x.suitLabel(t.suits[suit])}><SuitMark suit={suit} /></span>}
      </div>
      {news && <b class={`many ${due > 0 ? "due" : ""}`} key={view.moves} role="status">{news}</b>}
    </div>
  );
}

function Table({ screen, seat: { send, hint: askHint, react }, t, x, names, said }: Props & { names: string[]; x: Words }) {
  const { view, players, friends } = screen;
  const { last, legal, due } = view;
  const seats = names.length;
  const countdown = useClock(screen);
  const alone = !company(screen);
  const dealing = useDealing(view.deal);
  useTableSounds(view);
  const [notice, setNotice] = useNotice();
  const [reacting, setReacting] = useState(false);
  const [lifted, setLifted] = useState<Card | null>(null);
  const [busy, setBusy] = useSending(view.version);
  const [hint, setHint] = useState<{ version: number; hint: Hint } | null>(null);
  const [asking, setAsking] = useState(false);
  const { box, length } = useRowLength(view.deal);

  const advice = hint?.version === view.version ? hint.hint : null;
  const advised = advice?.action.type === "play" ? advice.action : null;
  const help = async () => {
    setAsking(true);
    try {
      const found = await askHint(view.version);
      if (found) setHint({ version: view.version, hint: found });
      if (found?.action.type === "play" && found.action.suit) setLifted(found.action.card);
    } catch {
      setNotice(t.noHint);
    }
    setAsking(false);
  };
  const perform = async (action: Action) => {
    if (busy) return;
    setBusy(true);
    const error = await send(view.version, action);
    setBusy(false);
    setLifted(null);
    if (error && error !== "outOfDate") setNotice(t.moveFailed);
  };

  // There is nothing to decide here, so the cards come by themselves.
  const hit = legal !== null && due > 0 && legal.cards.length === 0;
  useEffect(() => {
    if (!hit) return;
    const timer = setTimeout(() => void perform({ type: "draw" }), HIT);
    return () => clearTimeout(timer);
  }, [hit, view.version]);

  const { from, target } = useFlight(last?.type === "play" && last.seat === view.seat ? last.card : undefined);
  const raised = lifted && legal?.cards.includes(lifted) ? lifted : null;
  const choosing = raised !== null && rankOf(raised) === "A";
  const playCard = (card: Card, element: Element | null, suit?: Suit) => {
    if (element) from.current = { card, box: element.getBoundingClientRect() };
    void perform(suit ? { type: "play", card, suit } : { type: "play", card });
  };
  const tap = (card: Card, element: HTMLElement) => {
    if (!legal || busy) return;
    if (!legal.cards.includes(card)) {
      setLifted(null);
      setNotice(whyNot(card, view, x));
    } else if (raised !== card) setLifted(card);
    else if (rankOf(card) === "A") setLifted(null);
    else playCard(card, element);
  };

  const finished = view.result !== null;
  // Whoever played the 7 enjoys it. Among friends the bots keep quiet.
  const hurt = last?.type === "draw" && last.forced ? last.seat : null;
  const chatter: [number, Reaction] | null = !alone || hurt === null ? null : hurt === view.seat ? [(hurt + seats - 1) % seats, "haha"] : [hurt, "ouch"];
  const moodOf = (seat: number): Mood => {
    if (finished) return view.result!.out === seat ? "happy" : "sad";
    if (hurt === seat) return "sad";
    if (view.handSizes[seat] === 1) return "happy";
    return view.turn === seat ? "thinking" : "calm";
  };
  const bubble = (seat: number) => {
    const reaction = said[seat] ?? (chatter?.[0] === seat ? chatter[1] : undefined);
    if (reaction) return <span key={reaction} class="bubble reaction"><i aria-hidden="true">{FACES[reaction]}</i> {t.reactions[reaction]}</span>;
    return seat !== view.seat && !finished && view.handSizes[seat] === 1 && <span key="one" class="bubble one">{x.oneCard}</span>;
  };
  // A hand can grow large, so only some of the cards are drawn. The number stands at the top.
  const small = { ...view, handSizes: view.handSizes.map((n) => Math.min(n, 7)) };
  const place = (seat: number) => (
    <Seat key={seat} look={REGULARS[seat]!.look} mood={moodOf(seat)} view={small} seat={seat} name={names[seat]!} player={players[seat]!} friends={friends} partners={false} countdown={countdown} t={t}>{bubble(seat)}</Seat>
  );
  const round = names.map((_, i) => (view.seat + i) % seats);
  const mover = players[view.turn]!;
  const status = (): string => {
    if (finished) return "";
    if (!legal) return mover.kind === "person" && !mover.here ? t.awayTurn(names[view.turn]!) : t.theirTurn(names[view.turn]!);
    if (choosing) return x.chooseSuit;
    if (raised) return t.yourPlayAgain;
    if (due > 0) return hit ? x.mustTake(legal.draw!) : x.answerOrDraw(legal.draw!);
    if (legal.cards.length === 0) return legal.pass ? x.stillNothing : x.nothingFits;
    return legal.pass ? x.playOrPass : t.yourPlay;
  };

  const hand = sortHand(view.hand);
  const rowCount = Math.max(1, Math.ceil(hand.length / length));
  const perRow = Math.ceil(hand.length / rowCount);
  const rows = Array.from({ length: rowCount }, (_, i) => hand.slice(i * perRow, (i + 1) * perRow));
  const packDoes = legal?.pass ? "pass" : legal?.draw != null ? "draw" : null;
  const packText = packDoes === "pass" ? x.pass : packDoes === "draw" ? x.draw(legal!.draw!) : x.cards(view.deckLeft);

  return (
    <main class="game agonia">
      <header class="agonia-top">
        <span class="chips" style={{ "--seats": seats }}>
          {round.map((s) => (
            <span key={s} class={`${view.turn === s && !finished ? "turn" : ""} ${view.handSizes[s] === 1 && !finished ? "one" : ""}`}>
              <small class="who">{names[s]}</small>
              <b>{view.scores[s]}</b>
              <small class="held">{x.cards(view.handSizes[s]!)}</small>
            </span>
          ))}
        </span>
        <small class="goal">{x.goal(TARGET)}</small>
      </header>

      <div class="felt">
        {round.slice(1).reverse().map(place)}
        <button
          type="button"
          class={`pack ${legal && legal.cards.length === 0 && !hit ? "only" : ""} ${advice && !advised ? "advised" : ""}`}
          aria-label={packDoes ? packText : x.packLabel(view.deckLeft)}
          disabled={!packDoes || busy}
          onClick={() => packDoes && perform({ type: packDoes })}
        >
          <span class="card back" aria-hidden="true">{view.deckLeft}</span>
          <span class="label">{packText}</span>
        </button>
        <Pile view={view} news={newsOf(view, names, x)} target={target} t={t} x={x} />
        {place(view.seat)}
      </div>

      <div class="status-row">
        {!alone && (
          <span class="react">
            <button type="button" class="react-button" aria-label={t.react} aria-expanded={reacting} onClick={() => setReacting(!reacting)}>😀</button>
            {reacting && <ReactionRow t={t} onReact={(r) => { react(r); setReacting(false); }} />}
          </span>
        )}
        <p class={`status ${legal ? "mine" : ""}`} role="status">{notice ?? status()}</p>
        {legal && <ClockBar countdown={countdown} />}
        {alone && legal && !hit && !advice && <button type="button" class="hint-button" disabled={asking} onClick={help}>{t.hint}</button>}
      </div>
      {advice && (
        <div class="hint" role="status">
          <p>
            <strong>{t.suggest} <Rich text={moveText(advice.action, x)} t={t} /></strong>
            <Rich text={whyText(advice.why, x)} t={t} />
          </p>
        </div>
      )}
      {choosing && (
        <div class="panel suit-panel">
          <div class="suits" role="group" aria-label={x.chooseSuit}>
            {SUITS.map((s) => (
              <button key={s} type="button" class={advised?.suit === s ? "advised" : ""} aria-label={t.suits[s]} disabled={busy} onClick={() => playCard(raised, document.querySelector(".fan .lifted"), s)}><SuitMark suit={s} /></button>
            ))}
          </div>
        </div>
      )}

      <div class={`fan ${dealing ? "dealing" : ""}`} ref={box} role="group" aria-label={t.hand} key={view.deal}>
        {rows.map((row, r) => (
          <div key={r} class="fan-row" style={{ "--n": Math.max(perRow, 6), "--c": row.length }}>
            {row.map((card, i) => (
              <button
                key={card}
                type="button"
                style={{ "--i": i }}
                class={`card ${legal && !legal.cards.includes(card) ? "barred" : ""} ${view.drawn.includes(card) ? "new" : ""} ${raised === card ? "lifted" : ""} ${advised?.card === card ? "advised" : ""}`}
                aria-label={cardName(card, t)}
                aria-pressed={raised === card}
                aria-disabled={!legal?.cards.includes(card)}
                onClick={(e) => tap(card, e.currentTarget)}
              >
                <CardFace card={card} />
              </button>
            ))}
          </div>
        ))}
      </div>
    </main>
  );
}
