import { type Mistake, type Review as HandReview, teamOf } from "@cards/pilotta";
import { useEffect, useState } from "preact/hooks";
import type { Strings } from "../strings.ts";
import { moveText, whyText } from "./advice.ts";
import { CardFace, cardName } from "./Card.tsx";
import { Rich } from "./Rich.tsx";
import { sortHand } from "./sort.ts";

interface Props {
  hands: number[];
  seat: number;
  /** By seat at the table. */
  names: string[];
  t: Strings;
  load: (hand: number) => Promise<HandReview>;
  onClose: () => void;
}

/** Your mistakes in one hand or a whole game, judged by what you knew when you played. */
export function Review({ hands, seat, names, t, load, onClose }: Props) {
  const [reviews, setReviews] = useState<HandReview[]>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const wanted = hands.join();

  useEffect(() => {
    let stopped = false;
    setFailed(false);
    void (async () => {
      // One at a time, so that the first results show at once.
      const list: HandReview[] = [];
      for (const hand of hands) {
        try {
          list.push(await load(hand));
        } catch {
          if (!stopped) setFailed(true);
          return;
        }
        if (stopped) return;
        setReviews([...list]);
      }
    })();
    return () => {
      stopped = true;
    };
  }, [wanted, attempt]);

  const ready = reviews.length === hands.length;
  const choices = reviews.reduce((n, r) => n + r.choices, 0);
  const mistakes = reviews.flatMap((r) => r.mistakes.map((mistake) => ({ hand: r.hand, mistake })));
  const wrong = mistakes.filter(({ mistake }) => mistake.cost !== null).length;

  return (
    <div class="veil top">
      <section class="sheet review" role="dialog" aria-modal="true" aria-labelledby="review-title">
        <h2 id="review-title">{t.review}</h2>
        <p role="status">
          {ready ? (mistakes.length === 0 ? t.noMistakes(choices) : t.goodChoices(choices - wrong, choices)) : failed ? t.reviewFailed : t.reviewing(reviews.length + 1, hands.length)}
        </p>
        {mistakes.map(({ hand, mistake }, i) => (
          <MistakeCard key={i} mistake={mistake} hand={hands.length > 1 ? hand + 1 : null} seat={seat} names={names} t={t} />
        ))}
        {ready && mistakes.length > 0 && <p class="fine">{t.reviewNote}</p>}
        {failed && <button type="button" class="plain" onClick={() => setAttempt(attempt + 1)}>{t.tryAgain}</button>}
        <button type="button" class="main" autofocus onClick={onClose}>{t.close}</button>
      </section>
    </div>
  );
}

function MistakeCard({ mistake, hand, seat, names, t }: { mistake: Mistake; hand: number | null; seat: number; names: string[]; t: Strings }) {
  const { did, better, contract, tricksDone } = mistake;
  const where = [hand === null ? null : t.handNumber(hand), tricksDone === null ? t.inBidding : t.trickNumber(tricksDone + 1)].filter(Boolean).join(", ");
  const card = (action: Mistake["did"]) => (action.type === "play" ? action.card : null);
  return (
    <article class="mistake">
      <h3>
        {where}
        {contract && <span> · {t.trump} <Rich text={`{${contract.trump}}`} suits={t.suits} /> ({teamOf(contract.seat) === teamOf(seat as 0) ? t.we : t.they} {contract.points})</span>}
      </h3>
      {mistake.trick.length > 0 && (
        <div class="was-played">
          {mistake.trick.map(({ seat: from, card: c }) => (
            <span key={c}><small>{names[from]}</small><span class="card" role="img" aria-label={cardName(c, t)}><CardFace card={c} /></span></span>
          ))}
        </div>
      )}
      <p class="had">
        <span class="label">{t.youHad}</span>
        {sortHand(mistake.hand, contract?.trump).map((c) => (
          <b key={c} class={c === card(better) ? "good" : c === card(did) ? "bad" : ""}><Rich text={`${c[0] === "T" ? "10" : c[0]}{${c[1]}}`} suits={t.suits} /></b>
        ))}
      </p>
      <dl>
        <div><dt>{t.youDid}</dt><dd><Rich text={moveText(did, t)} suits={t.suits} /></dd></div>
        <div class="good"><dt>{t.betterMove}</dt><dd><Rich text={moveText(better, t)} suits={t.suits} /></dd></div>
      </dl>
      <p><Rich text={whyText(mistake.why, t)} suits={t.suits} /></p>
      {mistake.cost !== null && <p class="fine">{t.cost(Math.max(1, Math.round(mistake.cost)))}</p>}
    </article>
  );
}
