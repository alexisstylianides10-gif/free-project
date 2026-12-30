import type { Shown } from "@cards/rating";
import { useEffect, useState } from "preact/hooks";
import type { GameRating } from "./accounts.ts";
import { signed } from "./Counted.tsx";
import { uiOf } from "./games.ts";
import { rankedWords } from "./ranked-words.ts";
import type { Language, Strings } from "./strings.ts";
import type { Screen } from "./table.ts";

const gain = (n: number) => (n > 0 ? "+" : "") + signed(n);
export const ratingText = ({ value, provisional }: Shown) => `${value}${provisional ? "?" : ""}`;

/** What the game that just ended did to the ratings. Mine comes first. */
export function RatingChanges({ screen, t }: { screen: Screen<unknown>; t: Strings }) {
  const changes = screen.outcome && screen.ranked?.changes;
  if (!changes) return null;
  const mine = changes[screen.seat]!;
  return (
    <div class="rating-changes" role="status">
      <p>
        {t.rating} {mine.before} → <strong>{ratingText({ value: mine.after, provisional: mine.provisional })}</strong> <i class={mine.after >= mine.before ? "up" : "down"}>{gain(mine.after - mine.before)}</i>
      </p>
      <p>{changes.filter((c) => c !== mine).map((c) => `${c.name} ${ratingText({ value: c.after, provisional: c.provisional })} (${gain(c.after - c.before)})`).join(" · ")}</p>
    </div>
  );
}

/** Chooses between a game for fun and one that counts. */
export function RankedChoice({ ranked, language, onChange }: { ranked: boolean; language: Language; onChange: (ranked: boolean) => void }) {
  const r = rankedWords[language];
  return (
    <fieldset class="clocks two">
      <legend>{r.choose}</legend>
      {[false, true].map((value) => (
        <label key={String(value)}>
          <input type="radio" name="ranked" checked={ranked === value} onChange={() => onChange(value)} />
          <span>{value ? r.ranked : r.fun}</span>
        </label>
      ))}
    </fieldset>
  );
}

export const RankedNote = ({ language }: { language: Language }) => (
  <ul class="ranked-note">{rankedWords[language].rankedNote.map((line) => <li key={line}>{line}</li>)}</ul>
);

/** Over the table: why this game does not count, or that everyone else has gone. */
export function RankedSheet({ screen, t, language, onLeave }: { screen: Screen<unknown>; t: Strings; language: Language; onLeave: () => void }) {
  const r = rankedWords[language];
  const [read, setRead] = useState("");
  const off = screen.ranked?.off ?? null;
  const key = `${screen.round} ${off}`;
  useEffect(() => setRead(""), [screen.round]);
  if (!screen.view || !screen.ranked) return null;
  if (screen.ranked.walkover) {
    return (
      <div class="veil">
        <section class="sheet" role="alertdialog" aria-modal="true" aria-labelledby="walkover-title">
          <h2 id="walkover-title">{r.walkover}</h2>
          <p>{r.othersLeft}</p>
          <RatingChanges screen={screen} t={t} />
          <button type="button" class="main" autofocus onClick={onLeave}>{t.home}</button>
        </section>
      </div>
    );
  }
  if (!off || screen.outcome || read === key) return null;
  return (
    <div class="veil">
      <section class="sheet" role="alertdialog" aria-modal="true" aria-labelledby="off-title">
        <h2 id="off-title">{r.offTitle}</h2>
        <p>{r.off[off]}</p>
        <button type="button" class="main" autofocus onClick={() => setRead(key)}>{r.ok}</button>
      </section>
    </div>
  );
}

/** For a profile. */
export function Ratings({ ratings, t, language }: { ratings: GameRating[]; t: Strings; language: Language }) {
  const r = rankedWords[language];
  return (
    <section class="box">
      <h2>{r.ratings}</h2>
      {ratings.length === 0 ? <p>{r.noRatings}</p> : (
        <ul class="ratings">
          {[...ratings].sort((a, b) => b.played - a.played).map((one) => (
            <li key={one.game}>
              <span><b>{uiOf(one.game).words(t, language).title}</b><small>{r.games(one.played)}</small></span>
              <strong>{ratingText(one)}</strong>
            </li>
          ))}
        </ul>
      )}
      {ratings.some((one) => one.provisional) && <p class="note">{r.provisional}</p>}
    </section>
  );
}
