import { BOT_LEVELS, type BotLevel } from "@cards/core";
import { OPTION_VALUES } from "@cards/pilotta";
import { useState } from "preact/hooks";
import { Face } from "../Face.tsx";
import type { StartProps } from "../games.ts";
import type { NewTable } from "../table.ts";
import { CardFace } from "../Card.tsx";
import { Journey } from "./Journey.tsx";
import { ALL_STARS, STOPS, countStars, savedStars, setOut, stopOf } from "./journey.ts";
import type { Lesson } from "../lesson.ts";
import { Lessons } from "../Lessons.tsx";
import { LESSONS } from "./lessons.ts";

/** Lasts until the page is closed, so that a second game keeps the choices of the first. */
let chosen: { level: BotLevel; target: number } = { level: "easy", target: 301 };

const table = (level: BotLevel, target: number): NewTable => ({ game: "pilotta", bots: level, options: { target } });

export function Start({ t, language, languageButton, gamePicker, busy, problem, onCalm, onPlay, onFriends, onResume, onHistory, left }: StartProps) {
  const [setup, choose] = useState(chosen);
  const setSetup = (next: typeof chosen) => choose((chosen = next));
  const [learning, setLearning] = useState(false);
  // Leaving a game of the journey leads back to the map.
  const [travelling, setTravelling] = useState(left !== null && stopOf(left) !== undefined);
  const quick = table(setup.level, setup.target);

  if (learning) {
    return (
      <>
        <nav class="corner">{languageButton}</nav>
        <Lessons lessons={LESSONS as unknown as Lesson[]} saved="cards.lessons" t={t} language={language} onClose={() => setLearning(false)} />
      </>
    );
  }
  if (travelling) {
    return (
      <>
        <nav class="corner">{languageButton}</nav>
        <Journey t={t} language={language} busy={busy} problem={problem} onPlay={(stop) => onPlay(table(stop.level, stop.target), (id) => setOut(id, stop.id))} onBack={() => { onCalm(); setTravelling(false); }} />
      </>
    );
  }
  return (
    <main class="home">
      <nav>{gamePicker}{languageButton}</nav>
      <div class="title">
        <div class="hero" aria-hidden="true">
          {(["JH", "KS", "QD", "AC"] as const).map((card, i) => (
            <span key={card} class="card" style={{ "--i": i }}><CardFace card={card} /></span>
          ))}
        </div>
        <h1>{t.game}</h1>
        <p>{t.tagline}</p>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onPlay(quick);
        }}
      >
        {onResume && <button type="button" class="plain wide" onClick={onResume}>{t.resume}</button>}
        <button type="button" class="quest" onClick={() => { onCalm(); setTravelling(true); }}>
          <span class="quest-faces" aria-hidden="true">{[STOPS[0]!, STOPS[3]!, STOPS[6]!].map((s) => <Face key={s.id} look={s.rivals[0].look} mood="happy" />)}</span>
          <span><b>{t.journey}</b><small>{t.journeyNote}</small></span>
          <span class="quest-stars">★ {countStars(savedStars())}/{ALL_STARS}</span>
        </button>
        <h2>{t.quick}</h2>
        <fieldset class="levels">
          <legend>{t.whoToPlay}</legend>
          {BOT_LEVELS.map((level) => (
            <label key={level}>
              <input type="radio" name="level" checked={setup.level === level} onChange={() => setSetup({ ...setup, level })} />
              <span><b>{t[level]}</b><small>{t[`${level}Note`]}</small></span>
            </label>
          ))}
        </fieldset>
        <fieldset class="targets">
          <legend>{t.playTo}</legend>
          {[...OPTION_VALUES.target].sort((a, b) => a - b).map((target) => (
            <label key={target}>
              <input type="radio" name="target" checked={setup.target === target} onChange={() => setSetup({ ...setup, target })} />
              <span>{target}</span>
            </label>
          ))}
        </fieldset>
        {problem && <p class="problem" role="alert">{problem}</p>}
        <button class="main wide" disabled={busy}>{busy ? t.opening : t.play}</button>
        <div class="buttons">
          <button type="button" class="plain" onClick={() => onFriends(quick)}>{t.playFriends}</button>
          <button type="button" class="plain" onClick={() => setLearning(true)}>{t.learn}</button>
        </div>
        {onHistory && <button type="button" class="plain wide" onClick={onHistory}>{t.history}</button>}
      </form>
    </main>
  );
}
