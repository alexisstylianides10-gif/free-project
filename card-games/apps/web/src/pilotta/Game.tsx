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
  trickWinner,
} from "@cards/pilotta";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Strings } from "../strings.ts";
import type { Player, Screen } from "../table.ts";
import { Bidding } from "./Bidding.tsx";
import { CardFace, SuitMark, cardName } from "./Card.tsx";
import { sortHand } from "./sort.ts";
import { Review } from "./Review.tsx";
import { Rich } from "./Rich.tsx";
import { Summary } from "./Summary.tsx";
import { moveText, whyText } from "./advice.ts";

interface Props {
  screen: Screen<View> & { view: View };
  t: Strings;
  send: (version: number, action: Action) => Promise<string | null>;
  hint: (version: number) => Promise<Hint | null>;
  review: (round: number, hand: number) => Promise<HandReview>;
  /** Starts another game at this table. */
  start: () => Promise<string | null>;
  onLeave: () => void;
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

/** What to call each seat. Your own name is "You". */
const namesAt = (screen: Screen<unknown>, t: Strings) =>
  screen.players.map((p, seat) => (seat === screen.seat ? t.you : (p.kind === "person" && p.name) || t.botNames[seat]!));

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
  const { screen, t, send, start, review } = props;
  const { hand, movedOn, close } = useFinishedHand(screen);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const names = namesAt(screen, t);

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
      {hand && <Summary view={hand.view} busy={busy} problem={problem} movedOn={movedOn ? (hand.round === screen.round ? t.movedOn : t.gameMovedOn) : null} t={t} onNext={next} onLeave={props.onLeave} onReview={() => setReviewing(true)} />}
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

interface SeatProps {
  view: View;
  seat: number;
  name: string;
  player: Player;
  friends: boolean;
  t: Strings;
  children?: preact.ComponentChildren;
}

function Seat({ view, seat, name, player, friends, t, children }: SeatProps) {
  const side = ["me", "right", "top", "left"][(seat - view.seat + 4) % 4]!;
  const playing = view.phase !== "handOver" && view.phase !== "gameOver";
  return (
    <div class={`seat ${side} ${playing && view.turn === seat ? "turn" : ""}`}>
      <span class="name">
        <span class="who">{name}</span>
        {side !== "me" && player.kind === "person" && !player.here && <small class="away">{t.away}</small>}
        {friends && player.kind === "bot" && <small>{t.bot}</small>}
        {side === "top" && <small>{t.partner}</small>}
        {view.dealer === seat && <small>{t.toDeal}</small>}
      </span>
      {side !== "me" && (
        <span class="backs" aria-hidden="true">
          {Array.from({ length: view.handSizes[seat]! }, (_, i) => <i key={i} />)}
        </span>
      )}
      {children}
    </div>
  );
}

function Play({ screen, t, send, hint: askHint, names }: Props & { names: string[] }) {
  const { view, players, friends } = screen;
  const alone = players.filter((p) => p.kind === "person").length === 1;
  const us = teamOf(view.seat);
  const trump = view.contract?.trump;
  const resting = useRestingTrick(view);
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
  const winner = resting && trump ? trickWinner(resting, trump) : null;
  const finished = view.result !== null;
  const legal = view.legal;
  const mayPlay = legal?.phase === "playing" ? legal.cards : null;
  const dealKey = `${view.deal}`;
  const offer = legal?.phase === "playing" && legal.declarations.length > 0 && declined !== dealKey ? legal.declarations : null;

  const advised = advice?.action.type === "play" ? advice.action.card : null;
  const hand = sortHand(view.hand, trump);
  const tap = (card: Card) => {
    if (!mayPlay || offer || busy) return;
    if (!mayPlay.includes(card)) {
      setLifted(null);
      setNotice(t.notAllowed);
    } else if (lifted === card) void perform({ type: "play", card });
    else setLifted(card);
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
    const words = said(seat);
    return words ? <span class="bubble">{words}</span> : null;
  };

  const isAway = (seat: number) => {
    const player = players[seat]!;
    return player.kind === "person" && !player.here;
  };
  const place = (seat: number) => (
    <Seat view={view} seat={seat} name={names[seat]!} player={players[seat]!} friends={friends} t={t}>{bubble(seat)}</Seat>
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
  const [me, right, top, left] = seats as [number, number, number, number];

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
        <div class="trick" key={resting ? "rest" : "live"}>
          {plays.map((p) => (
            <span
              key={p.card}
              role="img"
              aria-label={`${names[p.seat]}: ${cardName(p.card, t)}`}
              class={`card played ${["me", "right", "top", "left"][(p.seat - view.seat + 4) % 4]} ${resting ? "still" : ""} ${winner === p.seat ? "winner" : ""}`}
            >
              <CardFace card={p.card} />
            </span>
          ))}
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
        <p class={`status ${legal ? "mine" : ""}`} role="status">{notice ?? status}</p>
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

      <div class="hand" role="group" aria-label={t.hand} style={{ "--n": hand.length }}>
        {hand.map((card, i) => (
          <button
            key={card}
            type="button"
            style={{ "--i": i }}
            class={`card ${mayPlay && !offer && !mayPlay.includes(card) ? "barred" : ""} ${lifted === card ? "lifted" : ""} ${advised === card ? "advised" : ""}`}
            aria-label={cardName(card, t)}
            aria-pressed={lifted === card}
            aria-disabled={!mayPlay?.includes(card) || offer !== null}
            onClick={() => tap(card)}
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
      <span class="tricks">{show ? t.tricksWon(tricks) : ""}</span>
    </div>
  );
}
