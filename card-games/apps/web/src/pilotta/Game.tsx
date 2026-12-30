import {
  type Action,
  type Card,
  type Declaration,
  type Hint,
  type Play,
  type Review as HandReview,
  type View,
  nextSeat,
  rankOf,
  suitOf,
  teamOf,
  otherTeam,
  cardPoints,
  trickWinner,
} from "@cards/pilotta";
import type { Reaction } from "@cards/core";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { Face, type Look, type Mood } from "../Face.tsx";
import { PARTNER, REGULARS, STOPS, type Stop, earn, starsFor } from "./journey.ts";
import { StarRow } from "./Journey.tsx";
import type { Language } from "../strings.ts";
import { FACES, ReactionRow, type Said } from "../Reactions.tsx";
import { play } from "../sound.ts";
import type { Strings } from "../strings.ts";
import type { Player, Screen, Seat as TableSeat } from "../table.ts";
import { ClockBar, type Countdown, useClock } from "../Clock.tsx";
import { Bidding } from "./Bidding.tsx";
import { CardFace, SuitMark, cardName } from "./Card.tsx";
import { sortHand } from "./sort.ts";
import { Review } from "./Review.tsx";
import { Rich } from "./Rich.tsx";
import { Summary } from "./Summary.tsx";
import { moveText, whyText } from "./advice.ts";

interface Props {
  screen: Screen<View> & { view: View };
  seat: TableSeat<View, Action, Hint, HandReview>;
  t: Strings;
  onLeave: () => void;
  /** Set when this is a game of the journey. */
  stop: Stop | undefined;
  language: Language;
  said: Said;
}

/** How long a finished trick stays on the table. Shorter than the pause before a bot leads. */
const REST = 1500;

const describe = (d: Declaration, t: Strings) =>
  d.kind === "run" ? t.run(d.cards.length) : t.four(t.fours[rankOf(d.cards[0]!)]);

/** Keeps a finished trick on screen for a moment, however fast the next view comes. */
function useRestingTrick(view: View): Play[] | null {
  const done = view.tricksWon[0] + view.tricksWon[1];
  const key = `${view.deal}.${done}`;
  const [cleared, setCleared] = useState("");
  const resting = view.trick.length === 0 && view.lastTrick !== null && cleared !== key;
  useEffect(() => {
    if (!resting) return;
    const timer = setTimeout(() => setCleared(key), REST);
    return () => clearTimeout(timer);
  }, [key, resting]);
  return resting ? view.lastTrick : null;
}

/** True for a moment after a new deal, while the cards fly in. */
function useDealing(deal: number) {
  const [dealt, setDealt] = useState(0);
  useEffect(() => {
    play("deal");
    const timer = setTimeout(() => setDealt(deal), 900);
    return () => clearTimeout(timer);
  }, [deal]);
  return dealt !== deal;
}

/** Sounds for whatever changed since the last view. */
function useTableSounds(view: View, resting: Play[] | null) {
  const cards = 4 * (view.tricksWon[0] + view.tricksWon[1]) + view.trick.length;
  const calls = view.calls.length;
  const before = useRef({ deal: view.deal, cards, calls });
  useEffect(() => {
    const last = before.current;
    before.current = { deal: view.deal, cards, calls };
    if (last.deal !== view.deal) return;
    if (cards > last.cards) play("card");
    else if (calls > last.calls) play("call");
  }, [view.version]);
  useEffect(() => {
    if (!resting || !view.contract) return;
    const ours = teamOf(trickWinner(resting, view.contract.trump)) === teamOf(view.seat);
    const timer = setTimeout(() => play(ours ? "ourTrick" : "theirTrick"), 450);
    return () => clearTimeout(timer);
  }, [resting === null]);
  const myTurn = view.legal !== null && !resting;
  useEffect(() => {
    if (!myTurn) return;
    const timer = setTimeout(() => play("turn"), 250);
    return () => clearTimeout(timer);
  }, [myTurn]);
}

/** Moves your card to the table from where it lay in your hand. */
function useFlight(card: Card | undefined) {
  const from = useRef<{ card: Card; box: DOMRect } | null>(null);
  const target = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const start = from.current;
    const element = target.current;
    if (!element || !start || start.card !== card || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    from.current = null;
    element.style.animationName = element.classList.contains("still") ? "none, gather" : "none";
    const end = element.getBoundingClientRect();
    const x = start.box.x + start.box.width / 2 - end.x - end.width / 2;
    const y = start.box.y + start.box.height / 2 - end.y - end.height / 2;
    element.animate({ translate: [`${x}px ${y}px`, "0 0"], scale: [String(start.box.width / end.width), "1"], rotate: ["0deg", "-5deg", "0deg"] }, { duration: 260, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)" });
  }, [card]);
  return { from, target };
}

/** The winning bid, shown large for a moment when play begins. */
function ContractSplash({ view, name, t }: { view: View; name: string; t: Strings }) {
  const started = view.phase === "playing" && view.tricksWon[0] + view.tricksWon[1] + view.trick.length === 0;
  if (!started || !view.contract) return null;
  const { points, trump, multiplier } = view.contract;
  return (
    <div class="splash" aria-hidden="true">
      <strong>{points} <SuitMark suit={trump} label={t.suits[trump]} />{multiplier > 1 && <em>×{multiplier}</em>}</strong>
      <span>{name}</span>
    </div>
  );
}

/** Shows a short message and then takes it away. */
function useNotice() {
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 2600);
    return () => clearTimeout(timer);
  }, [notice]);
  return [notice, setNotice] as const;
}

/** Which character plays a bot's seat. Among friends it goes by seat, so that everyone calls a bot the same. */
const characterAt = (screen: Screen<unknown>, stop: Stop | undefined, seat: number) =>
  stop ? [PARTNER, stop.rivals[0], PARTNER, stop.rivals[1]][(seat - screen.seat + 4) % 4]! : REGULARS[seat]!;

/** What to call each seat. Your own name is "You". */
const namesAt = (screen: Screen<unknown>, stop: Stop | undefined, language: Language, t: Strings) =>
  screen.players.map((p, seat) => (seat === screen.seat ? t.you : (p.kind === "person" && p.name) || characterAt(screen, stop, seat).name[language]));

/** What a bot says about a trick worth many points. */
function chatter(trick: Play[], worth: number, winner: Play["seat"], me: Play["seat"]): [seat: number, reaction: Reaction] | null {
  if (worth < 25) return null;
  const partner = nextSeat(nextSeat(me));
  if (teamOf(winner) !== teamOf(me)) return [winner, "haha"];
  return winner === me ? [partner, "bravo"] : [trick.findLast((p) => teamOf(p.seat) !== teamOf(me))!.seat, "ouch"];
}

/** There is someone else to talk to. */
const company = ({ players }: Screen<unknown>) => players.filter((p) => p.kind === "person").length > 1;

/** Everyone reads the score at their own speed, so a finished hand stays until this player closes it. */
function useFinishedHand({ view, round }: Screen<View> & { view: View }) {
  const [kept, setKept] = useState<{ key: string; view: View; round: number } | null>(null);
  const [closed, setClosed] = useState("");
  const [rested, setRested] = useState("");
  const key = `${round}.${view.sheet.length}`;
  const done = view.result !== null;
  useEffect(() => {
    if (!done) return;
    setKept({ key, view, round });
    const timer = setTimeout(() => setRested(key), REST);
    return () => clearTimeout(timer);
  }, [key, done]);
  const hand = kept && kept.key !== closed && (rested === kept.key || kept.key !== key || !done) ? kept : null;
  return { hand, movedOn: hand !== null && (hand.key !== key || !done), close: () => setClosed(kept?.key ?? "") };
}

export function Game(props: Props) {
  const { screen, t } = props;
  const { send, start, review, react } = props.seat;
  const { hand, movedOn, close } = useFinishedHand(screen);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const names = namesAt(screen, props.stop, props.language, t);
  useEffect(() => {
    if (!hand) return;
    const us = teamOf(hand.view.seat);
    const { sheet } = hand.view.result!;
    if (stop && hand.view.winner !== null) earn(stop.id, starsFor(hand.view.scores[us], hand.view.scores[otherTeam(us)], hand.view.winner === us));
    if (hand.view.winner !== null) play(hand.view.winner === us ? "gameWon" : "handLost");
    else play(sheet[us].total > sheet[otherTeam(us)].total ? "handWon" : "handLost");
  }, [hand?.key]);

  const { stop, language } = props;
  const next = async () => {
    if (!hand || busy) return;
    if (!movedOn) {
      setBusy(true);
      const error = await (hand.view.winner === null ? send(hand.view.version, { type: "nextHand" }) : start());
      setBusy(false);
      // Someone else may have been quicker, which is just as good.
      const failed = error !== null && error !== "outOfDate" && error !== "alreadyStarted";
      setProblem(failed);
      if (failed) return;
    }
    setProblem(false);
    close();
  };

  return (
    <>
      <Play key={screen.round} {...props} names={names} />
      {hand && (
        <Summary key={hand.key} view={hand.view} busy={busy} problem={problem} movedOn={movedOn ? (hand.round === screen.round ? t.movedOn : t.gameMovedOn) : null} t={t} onNext={next} onLeave={props.onLeave} onReview={() => setReviewing(true)} journey={stop !== undefined}>
          {stop && hand.view.winner === teamOf(hand.view.seat) && <Earned view={hand.view} stop={stop} language={language} t={t} />}
          {company(screen) && (
            <>
              {screen.wins && screen.wins.some((w) => w.wins > 0) && <p class="wins">{t.winsHere} {screen.wins.map((w) => `${w.name} ${w.wins}`).join(" · ")}</p>}
              <ReactionRow t={t} onReact={react} />
              <p class="heard" role="status">{Object.entries(props.said).map(([seat, r]) => `${names[Number(seat)]}: ${FACES[r]} ${t.reactions[r]}`).join("  ")}</p>
            </>
          )}
        </Summary>
      )}
      {hand && reviewing && (
        <Review
          hands={hand.view.winner === null ? [hand.view.sheet.length - 1] : hand.view.sheet.map((_, i) => i)}
          seat={hand.view.seat}
          names={names}
          t={t}
          load={(index) => review(hand.round, index)}
          onClose={() => setReviewing(false)}
        />
      )}
    </>
  );
}

/** Stars for a win on the journey, and what comes next. */
function Earned({ view, stop, language, t }: { view: View; stop: Stop; language: Language; t: Strings }) {
  const us = teamOf(view.seat);
  const stars = starsFor(view.scores[us], view.scores[otherTeam(us)], true);
  const next = STOPS[STOPS.indexOf(stop) + 1];
  return (
    <div class="earned">
      <StarRow count={stars} label={t.starCount(stars)} />
      <p>{t.beaten(stop.place[language])} {next ? t.nextOpen(next.place[language]) : t.islandDone}</p>
    </div>
  );
}

interface SeatProps {
  look: Look;
  mood: Mood;
  view: View;
  seat: number;
  name: string;
  player: Player;
  friends: boolean;
  countdown: Countdown;
  t: Strings;
  children?: preact.ComponentChildren;
}

function Seat({ look, mood, view, seat, name, player, friends, countdown, t, children }: SeatProps) {
  const side = ["me", "right", "top", "left"][(seat - view.seat + 4) % 4]!;
  const playing = view.phase !== "handOver" && view.phase !== "gameOver";
  return (
    <div class={`seat ${side} ${playing && view.turn === seat ? "turn" : ""}`}>
      {side !== "me" && (player.kind === "person" ? <span class="initial" aria-hidden="true">{[...name][0]}</span> : <Face look={look} mood={mood} />)}
      {side !== "me" && (
        <span class="backs" aria-hidden="true">
          {Array.from({ length: view.handSizes[seat]! }, (_, i) => <i key={i} />)}
        </span>
      )}
      <span class="name">
        <span class="who">{name}</span>
        {side !== "me" && player.kind === "person" && !player.here && <small class="away">{t.away}</small>}
        {side !== "me" && player.kind === "person" && player.here && player.asleep && <small class="away">{t.asleep}</small>}
        {friends && player.kind === "bot" && <small>{t.bot}</small>}
        {side === "top" && <small>{t.partner}</small>}
        {view.dealer === seat && <small>{t.toDeal}</small>}
        {side !== "me" && playing && view.turn === seat && <ClockBar countdown={countdown} />}
      </span>
      {children}
    </div>
  );
}

function Play({ screen, stop, t, seat: { send, hint: askHint, react: onReact }, names, said: reactions }: Props & { names: string[] }) {
  const countdown = useClock(screen);
  const { view, players, friends } = screen;
  const alone = !company(screen);
  const [reacting, setReacting] = useState(false);
  const us = teamOf(view.seat);
  const trump = view.contract?.trump;
  const resting = useRestingTrick(view);
  const dealing = useDealing(view.deal);
  useTableSounds(view, resting);
  const [notice, setNotice] = useNotice();
  const [lifted, setLifted] = useState<Card | null>(null);
  const [busy, setBusy] = useState(false);
  const [declined, setDeclined] = useState("");

  const [hint, setHint] = useState<{ version: number; hint: Hint } | null>(null);
  const [asking, setAsking] = useState(false);
  const declinedNow = declined === `${view.deal}`;
  const stale = declinedNow && hint?.hint.action.type === "declare";
  const advice = hint?.version === view.version && !stale ? hint.hint : null;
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

  const perform = async (action: Action) => {
    if (busy) return;
    setBusy(true);
    const error = await send(view.version, action);
    setBusy(false);
    setLifted(null);
    if (error && error !== "outOfDate") setNotice(t.moveFailed);
  };

  // A deal thrown in because everybody passed.
  const before = useRef({ deal: view.deal, hands: view.sheet.length });
  useEffect(() => {
    if (view.deal > before.current.deal && view.sheet.length === before.current.hands && view.calls.length === 0) setNotice(t.allPassed);
    before.current = { deal: view.deal, hands: view.sheet.length };
  }, [view.deal]);

  const plays = resting ?? view.trick;
  const { from, target } = useFlight(plays.find((p) => p.seat === view.seat)?.card);
  const sideOf = (seat: number) => ["me", "right", "top", "left"][(seat - view.seat + 4) % 4]!;
  const winner = resting && trump ? trickWinner(resting, trump) : null;
  const finished = view.result !== null;
  const legal = view.legal;
  const mayPlay = legal?.phase === "playing" ? legal.cards : null;
  const dealKey = `${view.deal}`;
  const offer = legal?.phase === "playing" && legal.declarations.length > 0 && declined !== dealKey ? legal.declarations : null;

  const advised = advice?.action.type === "play" ? advice.action.card : null;
  const hand = sortHand(view.hand, trump);
  const tap = (card: Card, element: HTMLElement) => {
    if (!mayPlay || offer || busy) return;
    if (!mayPlay.includes(card)) {
      setLifted(null);
      setNotice(t.notAllowed);
    } else if (lifted === card) {
      from.current = { card, box: element.getBoundingClientRect() };
      void perform({ type: "play", card });
    }
    else setLifted(card);
  };

  const worth = resting && trump ? resting.reduce((sum, p) => sum + cardPoints(p.card, trump), 0) + (view.tricksWon[0] + view.tricksWon[1] === 8 ? 10 : 0) : 0;
  // Among friends the bots keep quiet.
  const quip = alone && resting && winner !== null ? chatter(resting, worth, winner, view.seat) : null;
  const moodOf = (seat: Play["seat"]): Mood => {
    if (winner !== null) return teamOf(winner) === teamOf(seat) ? "happy" : worth >= 10 ? "sad" : "calm";
    return view.turn === seat && !finished ? "thinking" : "calm";
  };

  /** What this seat said last, as a speech bubble. */
  const said = (seat: number): preact.ComponentChildren => {
    if (view.phase === "bidding" || view.phase === "closed") {
      const call = view.calls.findLast((c) => c.seat === seat)?.action;
      if (!call) return null;
      if (call.type === "bid") return <>{call.points} <SuitMark suit={call.trump} label={t.suits[call.trump]} /></>;
      return call.type === "pass" ? t.pass : call.type === "close" ? t.closedSaid : t.reopenedSaid;
    }
    const royal = plays.find((p) => p.seat === seat && suitOf(p.card) === trump && "KQ".includes(rankOf(p.card)));
    if (royal && view.pilotta?.seat === seat) return view.pilotta.said === "pilotta" ? t.pilotta : t.rePilotta;
    const points = view.announced[seat]!;
    if (points.length > 0 && view.tricksWon[0] + view.tricksWon[1] === 0) return points.join(" + ");
    return null;
  };
  const bubble = (seat: number) => {
    const reaction = reactions[seat] ?? (quip?.[0] === seat ? quip[1] : undefined);
    if (reaction) return <span key={reaction} class="bubble reaction"><i aria-hidden="true">{FACES[reaction]}</i> {t.reactions[reaction]}</span>;
    const words = said(seat);
    return words ? <span class="bubble">{words}</span> : null;
  };

  const isAway = (seat: number) => {
    const player = players[seat]!;
    return player.kind === "person" && !player.here;
  };
  const place = (seat: Play["seat"]) => (
    <Seat look={characterAt(screen, stop, seat).look} mood={moodOf(seat)} view={view} seat={seat} name={names[seat]!} player={players[seat]!} friends={friends} countdown={countdown} t={t}>{bubble(seat)}</Seat>
  );
  const status = finished
    ? ""
    : legal?.phase === "bidding"
      ? t.yourBid
      : mayPlay
        ? lifted ? t.yourPlayAgain : t.yourPlay
        : legal ? "" : isAway(view.turn) ? t.awayTurn(names[view.turn]!) : t.theirTurn(names[view.turn]!);

  // From the second trick on, the declarations that counted are shown.
  const shown = view.tricksWon[0] + view.tricksWon[1] === 1 && !resting ? view.shown : [];
  const seats = [view.seat];
  while (seats.length < 4) seats.push(nextSeat(seats.at(-1)!));
  const [me, right, top, left] = seats as [Play["seat"], Play["seat"], Play["seat"], Play["seat"]];

  return (
    <main class="game">
      <header class="scores">
        <Score name={t.we} score={view.scores[us]} target={view.options.target} tricks={view.tricksWon[us]} t={t} show={view.phase === "playing"} />
        <div class="contract">
          {view.contract && (
            <>
              <strong>
                {view.contract.points} <SuitMark suit={view.contract.trump} label={t.suits[view.contract.trump]} />
                {view.contract.multiplier > 1 && <em>×{view.contract.multiplier}</em>}
              </strong>
              <span>{names[view.contract.seat]}</span>
            </>
          )}
        </div>
        <Score name={t.they} score={view.scores[otherTeam(us)]} target={view.options.target} tricks={view.tricksWon[otherTeam(us)]} t={t} show={view.phase === "playing"} />
      </header>

      <div class="felt">
        {place(top)}
        {place(left)}
        {place(right)}
        <ContractSplash key={`splash${view.deal}`} view={view} name={names[view.contract?.seat ?? 0]!} t={t} />
        <div class={`trick ${winner === null ? "" : `to-${sideOf(winner)}`}`} key={resting ? "rest" : "live"}>
          {plays.map((p) => (
            <span
              key={p.card}
              ref={p.seat === view.seat ? target : null}
              role="img"
              aria-label={`${names[p.seat]}: ${cardName(p.card, t)}`}
              class={`card played ${sideOf(p.seat)} ${resting ? "still" : ""} ${p === resting?.at(-1) ? "last" : ""} ${winner === p.seat ? "winner" : ""}`}
            >
              <CardFace card={p.card} />
            </span>
          ))}
          {resting && trump && <b class={`gain ${teamOf(winner!) === us ? "ours" : ""}`} aria-hidden="true">+{worth}</b>}
        </div>
        {shown.length > 0 && plays.length === 0 && (
          <ul class="shown">
            {shown.map(({ seat, declaration }) => (
              <li key={declaration.cards.join()}>
                <span>{names[seat]} · {declaration.points}</span>
                <span class="small-cards">
                  {declaration.cards.map((c) => (
                    <b key={c} role="img" aria-label={cardName(c, t)}>{rankOf(c) === "T" ? "10" : rankOf(c)}<SuitMark suit={suitOf(c)} /></b>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}
        {place(me)}
      </div>

      <div class="status-row">
        {!alone && (
          <span class="react">
            <button type="button" class="react-button" aria-label={t.react} aria-expanded={reacting} onClick={() => setReacting(!reacting)}>😀</button>
            {reacting && <ReactionRow t={t} onReact={(r) => { onReact(r); setReacting(false); }} />}
          </span>
        )}
        <p class={`status ${legal ? "mine" : ""}`} role="status">{notice ?? status}</p>
        {legal && !resting && <ClockBar countdown={countdown} />}
        {alone && legal && !advice && !(declinedNow && legal.phase === "playing" && legal.declarations.length > 0) && <button type="button" class="hint-button" disabled={asking} onClick={help}>{t.hint}</button>}
      </div>
      {advice && (
        <div class="hint" role="status">
          <p>
            <strong>{t.suggest} <Rich text={moveText(advice.action, t)} suits={t.suits} /></strong>
            <Rich text={whyText(advice.why, t)} suits={t.suits} />
          </p>
        </div>
      )}

      {legal?.phase === "bidding" && <Bidding key={view.version} legal={legal} busy={busy} t={t} send={perform} />}
      {legal?.phase === "closed" && (
        <div class="panel">
          <p>{t.closedQuestion}</p>
          <div class="buttons">
            <button type="button" class="plain" disabled={busy} onClick={() => perform({ type: "pass" })}>{t.keepClosed}</button>
            <button type="button" class="alarm" disabled={busy} onClick={() => perform({ type: "reopen" })}>{t.reopened}</button>
          </div>
        </div>
      )}
      {offer && (
        <div class="panel">
          <p>{t.declareQuestion}</p>
          <ul class="offers">
            {offer.map((d) => (
              <li key={d.cards.join()}>
                {describe(d, t)}{d.kind === "run" && <> <SuitMark suit={suitOf(d.cards[0]!)} label={t.suits[suitOf(d.cards[0]!)]} /></>} <b>{d.points}</b>
              </li>
            ))}
          </ul>
          <div class="buttons">
            <button type="button" class="plain" disabled={busy} onClick={() => setDeclined(dealKey)}>{t.dontDeclare}</button>
            <button type="button" class="main" disabled={busy} onClick={() => perform({ type: "declare", picks: offer.map((_, i) => i) })}>{t.declare}</button>
          </div>
        </div>
      )}

      <div class={`hand ${dealing ? `dealing by-${sideOf(view.dealer)}` : ""}`} role="group" aria-label={t.hand} style={{ "--n": hand.length }}>
        {hand.map((card, i) => (
          <button
            key={card}
            type="button"
            style={{ "--i": i }}
            class={`card ${mayPlay && !offer && !mayPlay.includes(card) ? "barred" : ""} ${lifted === card ? "lifted" : ""} ${advised === card ? "advised" : ""}`}
            aria-label={cardName(card, t)}
            aria-pressed={lifted === card}
            aria-disabled={!mayPlay?.includes(card) || offer !== null}
            onClick={(e) => tap(card, e.currentTarget)}
          >
            <CardFace card={card} />
          </button>
        ))}
      </div>
    </main>
  );
}

function Score({ name, score, target, tricks, t, show }: { name: string; score: number; target: number; tricks: number; t: Strings; show: boolean }) {
  return (
    <div class="score">
      <span>{name}</span>
      <strong>{score}<small>/{target}</small></strong>
      <i class="race" style={{ "--share": Math.min(1, score / target) }} aria-hidden="true" />
      <span class="tricks">{show ? t.tricksWon(tricks) : ""}</span>
    </div>
  );
}
