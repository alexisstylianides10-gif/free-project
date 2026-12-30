import type { Reaction } from "@cards/core";
import { type Action, type Card, HANDS, type Hint, type Play, SUITS, type Suit, type View, isCostly, trickPoints, winnerOf } from "@cards/king";
import { useEffect, useRef, useState } from "preact/hooks";
import { CardFace, SmallCard, SuitMark, cardName } from "../Card.tsx";
import { ClockBar, useClock } from "../Clock.tsx";
import { Company } from "../Company.tsx";
import { signed } from "../Counted.tsx";
import type { Mood } from "../Face.tsx";
import { FACES, ReactionRow, type Said } from "../Reactions.tsx";
import { REGULARS } from "../regulars.ts";
import { Rich } from "../Rich.tsx";
import { play } from "../sound.ts";
import type { Language, Strings } from "../strings.ts";
import type { Screen, Seat as TableSeat } from "../table.ts";
import { company, useDealing, useFinishedHand, useNext, useNotice, useRowLength, useSending } from "../table-hooks.ts";
import { REST, Seat, useFlight, useRestingTrick } from "../tricks.tsx";
import { moveText, whyText } from "./advice.ts";
import { Sheet, seatsFrom } from "./Sheet.tsx";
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

const SIDES = ["me", "right", "top", "left"] as const;
const doneIn = (view: View) => view.tricksWon.reduce((a, b) => a + b, 0);
const plus = (points: number) => `${points > 0 ? "+" : ""}${signed(points)}`;

export function Game(props: Props) {
  const { screen, seat, t, language, said, onLeave } = props;
  const k = words[language];
  const names = screen.players.map((p, i) => (i === screen.seat ? t.you : (p.kind === "person" && p.name) || REGULARS[i]!.name[language]));
  const { hand, movedOn, close } = useFinishedHand(screen, REST);
  const { next, busy, problem } = useNext(seat, hand, movedOn, close);
  useEffect(() => {
    if (!hand) return;
    const well = wentWell(hand.view);
    play(well ? (hand.view.winner ? "gameWon" : "handWon") : "handLost");
  }, [hand?.key]);
  return (
    <>
      <Table key={screen.round} {...props} names={names} k={k} />
      {hand && (
        <Summary key={hand.key} view={hand.view} names={names} busy={busy} problem={problem} movedOn={movedOn ? (hand.round === screen.round ? t.movedOn : t.gameMovedOn) : null} t={t} k={k} onNext={next} onLeave={onLeave}>
          <Company screen={screen} names={names} said={said} onReact={seat.react} t={t} />
        </Summary>
      )}
    </>
  );
}

/** Sounds for whatever changed since the last view. */
function useTableSounds(view: View, resting: Play[] | null) {
  const cards = 4 * doneIn(view) + view.trick.length;
  const before = useRef({ deal: view.deal, cards, trump: view.trump });
  useEffect(() => {
    const last = before.current;
    before.current = { deal: view.deal, cards, trump: view.trump };
    if (last.deal !== view.deal) return;
    if (cards > last.cards) play("card");
    else if (view.trump !== last.trump) play("call");
  }, [view.version]);
  useEffect(() => {
    const points = resting && trickPoints(resting, view.kind, doneIn(view));
    if (!points) return;
    const mine = winnerOf(resting, view.trump).seat === view.seat;
    const timer = setTimeout(() => play(mine === points > 0 ? "ourTrick" : "theirTrick"), 450);
    return () => clearTimeout(timer);
  }, [resting === null]);
  const myTurn = view.legal !== null && !resting;
  useEffect(() => {
    if (!myTurn) return;
    const timer = setTimeout(() => play("turn"), 250);
    return () => clearTimeout(timer);
  }, [myTurn]);
}

/** What this hand is about, shown large for a moment when it begins, and the trumps once they are chosen. */
function HandSplash({ view, name, t, k }: { view: View; name: string; t: Strings; k: Words }) {
  if (doneIn(view) + view.trick.length > 0) return null;
  return (
    <div class="splash" key={view.trump ?? "hand"} aria-hidden="true">
      <strong>{view.trump ? <SuitMark suit={view.trump} label={t.suits[view.trump]} /> : k.kinds[view.kind]}</strong>
      <span>{view.trump ? name : k.rules[view.kind]}</span>
    </div>
  );
}

/** What a bot says about a trick that hurts. */
function chatter(trick: Play[], points: number, winner: number, me: number): [seat: number, reaction: Reaction] | null {
  if (points > -50) return null;
  if (winner !== me) return [winner, "ouch"];
  return [trick.findLast((p) => p.seat !== me)!.seat, "haha"];
}

function Table({ screen, seat: { send, hint: askHint, react }, t, k, names, said }: Props & { names: string[]; k: Words }) {
  const { view, players, friends } = screen;
  const { kind, trump, legal } = view;
  const countdown = useClock(screen);
  const alone = !company(screen);
  const resting = useRestingTrick(view);
  const dealing = useDealing(view.deal);
  useTableSounds(view, resting);
  const [notice, setNotice] = useNotice();
  const [reacting, setReacting] = useState(false);
  const [looking, setLooking] = useState(false);
  const [lifted, setLifted] = useState<Card | null>(null);
  const [suit, setSuit] = useState<{ deal: number; suit: Suit } | null>(null);
  const [busy, setBusy] = useSending(view.version);
  const [hint, setHint] = useState<{ version: number; hint: Hint } | null>(null);
  const [asking, setAsking] = useState(false);
  const { box, length } = useRowLength(view.deal);

  const advice = hint?.version === view.version ? hint.hint : null;
  const help = async () => {
    setAsking(true);
    try {
      const found = await askHint(view.version);
      if (found) setHint({ version: view.version, hint: found });
      if (found?.action.type === "trumps") setSuit({ deal: view.deal, suit: found.action.suit });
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

  const plays = resting ?? view.trick;
  const { from, target } = useFlight(plays.find((p) => p.seat === view.seat)?.card);
  const sideOf = (seat: number) => SIDES[(seat - view.seat + 4) % 4]!;
  const winner = resting && winnerOf(resting, trump).seat;
  const gained = resting ? trickPoints(resting, kind, doneIn(view)) : 0;
  const finished = view.result !== null;

  const choosing = legal?.phase === "trumps";
  const mayPlay = legal?.phase === "playing" ? legal.cards : null;
  const advised = advice?.action.type === "play" ? advice.action.card : null;
  const picked = suit?.deal === view.deal ? suit.suit : null;
  const hand = sortHand(view.hand, trump);
  const tap = (card: Card, element: HTMLElement) => {
    if (legal?.phase !== "playing" || busy) return;
    if (!legal.cards.includes(card)) {
      setLifted(null);
      setNotice(legal.limit ? k.limits[legal.limit] : t.notAllowed);
    } else if (lifted === card) {
      from.current = { card, box: element.getBoundingClientRect() };
      void perform({ type: "play", card });
    } else setLifted(card);
  };
  const rowCount = Math.max(1, Math.ceil(hand.length / length));
  const perRow = Math.ceil(hand.length / rowCount);
  const rows = Array.from({ length: rowCount }, (_, i) => hand.slice(i * perRow, (i + 1) * perRow));

  // Among friends the bots keep quiet.
  const quip = alone && resting && winner !== null ? chatter(resting, gained, winner, view.seat) : null;
  const moodOf = (seat: number): Mood => {
    if (winner !== null) return gained === 0 ? "calm" : (winner === seat) === gained > 0 ? "happy" : gained < 0 ? "sad" : "calm";
    return view.turn === seat && !finished ? "thinking" : "calm";
  };
  const bubble = (seat: number) => {
    const reaction = said[seat] ?? (quip?.[0] === seat ? quip[1] : undefined);
    return reaction && <span key={reaction} class="bubble reaction"><i aria-hidden="true">{FACES[reaction]}</i> {t.reactions[reaction]}</span>;
  };
  const place = (seat: number) => (
    <Seat look={REGULARS[seat]!.look} mood={moodOf(seat)} view={view} seat={seat} name={names[seat]!} player={players[seat]!} friends={friends} partners={false} countdown={countdown} t={t}>{bubble(seat)}</Seat>
  );
  const mover = players[view.turn]!;
  const status = finished || choosing
    ? ""
    : mayPlay
      ? lifted ? t.yourPlayAgain : t.yourPlay
      : mover.kind === "person" && !mover.here ? t.awayTurn(names[view.turn]!)
        : view.phase === "trumps" ? k.choosing(names[view.turn]!) : t.theirTurn(names[view.turn]!);
  const seats = seatsFrom(view.seat);

  return (
    <main class="game king">
      <button type="button" class="king-top" aria-label={k.details} aria-haspopup="dialog" onClick={() => setLooking(true)}>
        <span class="about">
          <small>{k.handOf(view.deal, HANDS.length)}</small>
          <strong>{k.kinds[kind]}{trump && <> <SuitMark suit={trump} label={t.suits[trump]} /></>}</strong>
          <small>{k.rules[kind]}</small>
        </span>
        <span class="four">
          {seats.map((s) => (
            <span key={s} class={view.turn === s && !finished ? "turn" : ""}>
              <small class="who">{names[s]}</small>
              <b>{signed(view.scores[s]!)}</b>
              <small class={`now ${view.points[s]! < 0 ? "bad" : ""}`}>{finished || view.points[s] === 0 ? "" : plus(view.points[s]!)}</small>
            </span>
          ))}
        </span>
      </button>

      <div class="felt">
        {place(seats[2]!)}
        {place(seats[3]!)}
        {place(seats[1]!)}
        <HandSplash key={view.deal} view={view} name={names[view.turn]!} t={t} k={k} />
        <div class={`trick ${winner === null ? "" : `to-${sideOf(winner)}`}`} key={resting ? "rest" : "live"}>
          {plays.map((p) => (
            <span
              key={p.card}
              ref={p.seat === view.seat ? target : null}
              role="img"
              aria-label={`${names[p.seat]}: ${cardName(p.card, t)}`}
              class={`card played ${sideOf(p.seat)} ${resting ? "still" : ""} ${p === resting?.at(-1) ? "last" : ""} ${winner === p.seat ? "winner" : ""} ${isCostly(p.card, kind) ? "costly" : ""}`}
            >
              <CardFace card={p.card} />
            </span>
          ))}
          {gained !== 0 && <b class={`gain ${gained < 0 ? "loss" : winner === view.seat ? "ours" : ""}`} aria-hidden="true">{plus(gained)}</b>}
        </div>
        {place(view.seat)}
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
            <strong>{t.suggest} <Rich text={moveText(advice.action, k)} t={t} /></strong>
            <Rich text={whyText(advice.why, k)} t={t} />
          </p>
        </div>
      )}
      {choosing && (
        <div class="panel">
          <p id="choose-trumps">{k.chooseTrumps}</p>
          <div class="bid-row">
            <div class="suits" role="radiogroup" aria-labelledby="choose-trumps">
              {SUITS.map((s) => (
                <button key={s} type="button" role="radio" aria-checked={picked === s} aria-label={t.suits[s]} onClick={() => setSuit({ deal: view.deal, suit: s })}><SuitMark suit={s} /></button>
              ))}
            </div>
            <button type="button" class="main" disabled={busy || !picked} onClick={() => perform({ type: "trumps", suit: picked! })}>{k.choose}</button>
          </div>
        </div>
      )}

      <div class={`fan ${dealing ? "dealing" : ""}`} ref={box} role="group" aria-label={t.hand} key={view.deal}>
        {rows.map((row, r) => (
          <div key={r} class="fan-row" style={{ "--n": perRow, "--c": row.length }}>
            {row.map((card, i) => (
              <button
                key={card}
                type="button"
                style={{ "--i": i }}
                class={`card ${mayPlay && !mayPlay.includes(card) ? "barred" : ""} ${lifted === card ? "lifted" : ""} ${advised === card ? "advised" : ""}`}
                aria-label={cardName(card, t)}
                aria-pressed={lifted === card}
                aria-disabled={!mayPlay?.includes(card)}
                onClick={(e) => tap(card, e.currentTarget)}
              >
                <CardFace card={card} />
              </button>
            ))}
          </div>
        ))}
      </div>

      {looking && <Details view={view} names={names} t={t} k={k} onClose={() => setLooking(false)} />}
    </main>
  );
}

/** What anyone at the table may look up: the scores, who took which costly cards, and the last trick. */
function Details({ view, names, t, k, onClose }: { view: View; names: string[]; t: Strings; k: Words; onClose: () => void }) {
  const small = (card: Card) => <SmallCard key={card} card={card} t={t} />;
  return (
    <div class="veil" onClick={onClose}>
      <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="details-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="details-title">{k.sheet}</h2>
        <Sheet view={view} names={names} latest={false} t={t} k={k} />
        {view.taken.some((c) => c.length > 0) && (
          <div class="left-over">
            <h3>{k.takenNow}</h3>
            <dl>
              {seatsFrom(view.seat).map((s) => (
                <div key={s}><dt>{names[s]}</dt><dd>{view.taken[s]!.length === 0 ? k.noneYet : sortHand(view.taken[s]!, null).map(small)}</dd></div>
              ))}
            </dl>
          </div>
        )}
        {view.lastTrick && (
          <div class="left-over">
            <h3>{k.lastTrick}</h3>
            <p class="last-trick">{view.lastTrick.map((p) => <span key={p.card}><small>{names[p.seat]}</small>{small(p.card)}</span>)}</p>
          </div>
        )}
        <button type="button" class="main" autofocus onClick={onClose}>{t.close}</button>
      </section>
    </div>
  );
}
