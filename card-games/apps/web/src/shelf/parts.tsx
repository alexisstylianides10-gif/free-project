import type { Reaction } from "@cards/core";
import { useState } from "preact/hooks";
import { ClockBar, type Countdown } from "../Clock.tsx";
import { signed } from "../Counted.tsx";
import { ReactionRow } from "../Reactions.tsx";
import { Rich } from "../Rich.tsx";
import type { Language, Strings } from "../strings.ts";
import type { ShelfHint } from "./hooks.ts";
import { type AnyAction, type Spec, type View, fill, say, sideOfSeat } from "./spec.ts";
import type { Words } from "./words.ts";

/** Every side's score, and a line about the hand. */
export function Top({ spec, view, sides, t, language }: { spec: Spec; view: View; sides: string[]; t: Strings; language: Language }) {
  const mine = sideOfSeat(spec, view.seat, view.seats);
  const order = sides.map((_, i) => (mine + i) % sides.length);
  return (
    <header class="agonia-top shelf-top">
      <div class="chips" style={{ "--seats": sides.length }}>
        {order.map((side) => (
          <span key={side} class={view.result === null && sideOfSeat(spec, view.turn, view.seats) === side ? "turn" : ""}>
            <small class="who">{sides[side]}</small>
            <b>{signed(view.scores[side]!)}</b>
            <small class="held"><Rich text={say(spec.note(view, side), language)} t={t} /></small>
          </span>
        ))}
      </div>
      <small class="goal"><Rich text={say(spec.about(view), language)} t={t} /></small>
    </header>
  );
}

interface StatusProps {
  text: string;
  mine: boolean;
  alone: boolean;
  countdown: Countdown;
  advice: ShelfHint | null;
  asking: boolean;
  help: () => void;
  react: (reaction: Reaction) => void;
  t: Strings;
}
export function StatusRow({ text, mine, alone, countdown, advice, asking, help, react, t }: StatusProps) {
  const [reacting, setReacting] = useState(false);
  return (
    <div class="status-row">
      {!alone && (
        <span class="react">
          <button type="button" class="react-button" aria-label={t.react} aria-expanded={reacting} onClick={() => setReacting(!reacting)}>😀</button>
          {reacting && <ReactionRow t={t} onReact={(r) => { react(r); setReacting(false); }} />}
        </span>
      )}
      <p class={`status ${mine ? "mine" : ""}`} role="status"><Rich text={text} t={t} /></p>
      {mine && <ClockBar countdown={countdown} />}
      {alone && mine && !advice && <button type="button" class="hint-button" disabled={asking} onClick={help}>{t.hint}</button>}
    </div>
  );
}

export function Advice({ spec, view, advice, t, language }: { spec: Spec; view: View; advice: ShelfHint; t: Strings; language: Language }) {
  return (
    <div class="hint" role="status">
      <p>
        <strong>{t.suggest} <Rich text={say(spec.move(advice.action, view), language)} t={t} /></strong>
        <Rich text={fill(say(spec.why[advice.why.key]!, language), advice.why, language)} t={t} />
      </p>
    </div>
  );
}

interface PanelProps {
  spec: Spec;
  view: View;
  /** Moves that need no card. */
  moves: AnyAction[];
  advice: ShelfHint | null;
  busy: boolean;
  perform: (action: AnyAction) => void;
  t: Strings;
  x: Words;
  language: Language;
}
const STRAINS = ["S", "C", "D", "H", "N"];

/** Buttons for everything but playing a card. Bids are put together from a number and a suit. */
export function Panel({ spec, view, moves, advice, busy, perform, t, x, language }: PanelProps) {
  const bids = moves.flatMap((action) => {
    const bid = spec.bid?.(action);
    return bid ? [{ ...bid, action }] : [];
  });
  const wide = bids.length > 4;
  const others = wide ? moves.filter((m) => !spec.bid?.(m)) : moves;
  const levels = [...new Set(bids.map((b) => b.level))].sort((a, b) => a - b);
  const tip = advice && spec.bid?.(advice.action);
  const [chosen, choose] = useState<{ level: number; suit: string } | null>(null);
  const [seen, setSeen] = useState<unknown>(null);
  if (tip && seen !== advice) {
    setSeen(advice);
    choose(tip);
  }
  const level = levels.includes(chosen?.level ?? -1) ? chosen!.level : (levels[0] ?? 0);
  const at = levels.indexOf(level);
  const pick = bids.find((b) => b.level === level && b.suit === chosen?.suit);
  const label = (action: AnyAction) => <Rich text={say(spec.move(action, view), language)} t={t} />;
  const suits = STRAINS.filter((s) => bids.some((b) => b.suit === s));
  const move = (step: number) => choose({ level: levels[at + step]!, suit: chosen?.suit ?? "" });
  return (
    <div class="panel shelf-panel">
      {wide && (
        <div class="bid-row">
          <div class="stepper">
            <button type="button" aria-label={x.less} disabled={at <= 0} onClick={() => move(-1)}>−</button>
            <output aria-live="polite">{level}</output>
            <button type="button" aria-label={x.more} disabled={at >= levels.length - 1} onClick={() => move(1)}>+</button>
          </div>
          <div class="suits" role="radiogroup" aria-label={t.pickSuit}>
            {suits.map((suit) => (
              <button key={suit} type="button" role="radio" disabled={!bids.some((b) => b.level === level && b.suit === suit)} aria-checked={chosen?.suit === suit} {...(suit === "N" ? { "aria-label": say(["no trumps", "άχροα"], language) } : {})} onClick={() => choose({ level, suit })}>
                {suit === "N" ? <small>{say(["none", "άχροα"], language)}</small> : <Rich text={`{${suit}}`} t={t} />}
              </button>
            ))}
          </div>
        </div>
      )}
      <div class="buttons">
        {others.map((action) => {
          const best = advice ? JSON.stringify(advice.action) === JSON.stringify(action) : !wide && others.length > 1 && action === others.find((m) => m.type !== "pass" && m.type !== "out" && !spec.loud?.(m));
          return <button key={JSON.stringify(action)} type="button" class={spec.loud?.(action) ? "alarm" : best ? "main" : "plain"} disabled={busy} onClick={() => perform(action)}>{label(action)}</button>;
        })}
        {wide && <button type="button" class="main" disabled={busy || !pick} onClick={() => pick && perform(pick.action)}>{pick ? label(pick.action) : t.pickSuit}</button>}
      </div>
    </div>
  );
}
