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
import type { Screen } from "../table.ts";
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
  review: (hand: number) => Promise<HandReview>;
  onAgain: () => void;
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

function Seat({ view, seat, t, children }: { view: View; seat: number; t: Strings; children?: preact.ComponentChildren }) {
  const side = ["me", "right", "top", "left"][(seat - view.seat + 4) % 4]!;
  const playing = view.phase !== "handOver" && view.phase !== "gameOver";
  return (
    <div class={`seat ${side} ${playing && view.turn === seat ? "turn" : ""}`}>
      <span class="name">
        {t.names[(seat - view.seat + 4) % 4]}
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

export function Game({ screen, t, send, hint: askHint, review, onAgain }: Props) {
  const { view } = screen;
  const us = teamOf(view.seat);
  const trump = view.contract?.trump;
  const resting = useRestingTrick(view);
  const [notice, setNotice] = useNotice();
  const [lifted, setLifted] = useState<Card | null>(null);
  const [busy, setBusy] = useState(false);
  const [declined, setDeclined] = useState("");

  const [hint, setHint] = useState<{ version: number; hint: Hint } | null>(null);
  const [asking, setAsking] = useState(false);
  const [reviewing, setReviewing] = useState(false);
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

  const status = finished
    ? ""
    : legal?.phase === "bidding"
      ? t.yourBid
      : mayPlay
        ? lifted ? t.yourPlayAgain : t.yourPlay
        : legal ? "" : t.theirTurn(t.names[(view.turn - view.seat + 4) % 4]!);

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
              <span>{t.names[(view.contract.seat - view.seat + 4) % 4]}</span>
            </>
          )}
        </div>
        <Score name={t.they} score={view.scores[otherTeam(us)]} target={view.options.target} tricks={view.tricksWon[otherTeam(us)]} t={t} show={view.phase === "playing"} />
      </header>

      <div class="felt">
        <Seat view={view} seat={top} t={t}>{bubble(top)}</Seat>
        <Seat view={view} seat={left} t={t}>{bubble(left)}</Seat>
        <Seat view={view} seat={right} t={t}>{bubble(right)}</Seat>
        <div class="trick" key={resting ? "rest" : "live"}>
          {plays.map((p) => (
            <span
              key={p.card}
              role="img"
              aria-label={`${t.names[(p.seat - view.seat + 4) % 4]}: ${cardName(p.card, t)}`}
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
                <span>{t.names[(seat - view.seat + 4) % 4]} · {declaration.points}</span>
                <span class="small-cards">
                  {declaration.cards.map((c) => (
                    <b key={c} role="img" aria-label={cardName(c, t)}>{rankOf(c) === "T" ? "10" : rankOf(c)}<SuitMark suit={suitOf(c)} /></b>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}
        <Seat view={view} seat={me} t={t}>{bubble(me)}</Seat>
      </div>

      <div class="status-row">
        <p class={`status ${legal ? "mine" : ""}`} role="status">{notice ?? status}</p>
        {legal && !advice && !(declinedNow && legal.phase === "playing" && legal.declarations.length > 0) && <button type="button" class="hint-button" disabled={asking} onClick={help}>{t.hint}</button>}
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

      {finished && !resting && <Summary view={view} busy={busy} t={t} send={perform} onAgain={onAgain} onReview={() => setReviewing(true)} />}
      {finished && reviewing && (
        <Review
          hands={view.winner === null ? [view.sheet.length - 1] : view.sheet.map((_, i) => i)}
          seat={view.seat}
          t={t}
          load={review}
          onClose={() => setReviewing(false)}
        />
      )}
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
