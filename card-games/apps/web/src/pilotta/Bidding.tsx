import { MAX_BID, SUITS, type Action, type Legal, type Suit } from "@cards/pilotta";
import { useState } from "preact/hooks";
import type { Strings } from "../strings.ts";
import { SuitMark } from "../Card.tsx";

interface Props {
  legal: Extract<Legal, { phase: "bidding" }>;
  busy: boolean;
  t: Strings;
  send: (action: Action) => void;
}

export function Bidding({ legal, busy, t, send }: Props) {
  const min = legal.minBid;
  const [wanted, setPoints] = useState(min ?? MAX_BID);
  const [trump, setTrump] = useState<Suit | null>(null);
  const points = Math.max(wanted, min ?? 0);

  return (
    <div class="panel bidding">
      {min !== null && (
        <div class="bid-row">
          <div class="stepper">
            <button type="button" aria-label={t.less} disabled={points <= min} onClick={() => setPoints(points - 10)}>−</button>
            <output aria-live="polite">{points}</output>
            <button type="button" aria-label={t.more} disabled={points >= MAX_BID} onClick={() => setPoints(points + 10)}>+</button>
          </div>
          <div class="suits" role="radiogroup" aria-label={t.pickSuit}>
            {SUITS.map((suit) => (
              <button key={suit} type="button" role="radio" aria-checked={trump === suit} aria-label={t.suits[suit]} onClick={() => setTrump(suit)}>
                <SuitMark suit={suit} />
              </button>
            ))}
          </div>
        </div>
      )}
      <div class="buttons">
        <button type="button" class="plain" disabled={busy} onClick={() => send({ type: "pass" })}>{t.pass}</button>
        {legal.canClose && (
          <button type="button" class="alarm" disabled={busy} onClick={() => send({ type: "close" })}>{t.closed}</button>
        )}
        {min !== null && (
          <button type="button" class="main" disabled={busy || !trump} onClick={() => trump && send({ type: "bid", points, trump })}>
            {trump ? <>{t.bid} {points} <SuitMark suit={trump} /></> : t.pickSuit}
          </button>
        )}
      </div>
    </div>
  );
}
