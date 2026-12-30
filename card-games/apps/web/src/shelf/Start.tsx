import { BOT_LEVELS, type BotLevel } from "@cards/core";
import { useState } from "preact/hooks";
import { CardFace } from "../Card.tsx";
import type { StartProps } from "../games.ts";
import { Lessons } from "../Lessons.tsx";
import type { NewTable } from "../table.ts";
import { type Spec, say } from "./spec.ts";
import { words } from "./words.ts";

/** Lasts until the page is closed, so that a second game keeps the choices of the first. */
interface Setup {
  level: BotLevel;
  seats: number;
  value: number;
}
const chosen = new Map<string, Setup>();

export function Start({ spec, t, language, languageButton, gamePicker, busy, problem, onPlay, onFriends, onResume, onHistory }: StartProps & { spec: Spec }) {
  const x = words[language];
  const { key, label, values } = spec.option;
  const [setup, choose] = useState<Setup>(chosen.get(spec.id) ?? { level: "easy", seats: spec.seats[0]!, value: values[0]![0] });
  const set = (change: Partial<Setup>) => {
    const next = { ...setup, ...change };
    chosen.set(spec.id, next);
    choose(next);
  };
  const [learning, setLearning] = useState(false);
  const table: NewTable = { game: spec.id, bots: setup.level, seats: setup.seats, options: { [key]: setup.value } };

  if (learning) {
    return (
      <>
        <nav class="corner">{languageButton}</nav>
        <Lessons lessons={spec.lessons} saved={`cards.lessons.${spec.id}`} t={t} language={language} onClose={() => setLearning(false)} />
      </>
    );
  }
  const title = say(spec.title, language);
  const width = (n: number) => (n === 2 ? "halves" : "thirds");
  return (
    <main class="home">
      <nav>{gamePicker}{languageButton}</nav>
      <div class="title">
        <div class="hero" aria-hidden="true">
          {spec.hero.map((card, i) => <span key={card} class="card" style={{ "--i": i }}><CardFace card={card} /></span>)}
        </div>
        <h1 class={title.length > 7 ? "long" : ""}>{title}</h1>
        <p>{say(spec.tagline, language)}</p>
      </div>
      <form onSubmit={(e) => { e.preventDefault(); onPlay(table); }}>
        {onResume && <button type="button" class="plain wide" onClick={onResume}>{t.resume}</button>}
        {spec.seats.length > 1 && (
          <fieldset class={`targets ${width(spec.seats.length)}`}>
            <legend>{x.howMany}</legend>
            {spec.seats.map((seats) => (
              <label key={seats}>
                <input type="radio" name="seats" checked={setup.seats === seats} onChange={() => set({ seats })} />
                <span>{spec.pairs && seats === 4 ? x.pairs : spec.seats.length > 2 ? seats : x.seats[seats]}</span>
              </label>
            ))}
          </fieldset>
        )}
        <fieldset class={`targets ${width(values.length)}`}>
          <legend>{say(label, language)}</legend>
          {values.map(([value, name]) => (
            <label key={value}>
              <input type="radio" name="value" checked={setup.value === value} onChange={() => set({ value })} />
              <span>{say(name, language)}</span>
            </label>
          ))}
        </fieldset>
        <fieldset class="levels">
          <legend>{t.whoToPlay}</legend>
          {BOT_LEVELS.map((level) => (
            <label key={level}>
              <input type="radio" name="level" checked={setup.level === level} onChange={() => set({ level })} />
              <span><b>{t[level]}</b><small>{x[`${level}Note`]}</small></span>
            </label>
          ))}
        </fieldset>
        <details class="ten-hands">
          <summary>{x.whatCounts}</summary>
          <ul>{spec.counts.map(([what, worth]) => <li key={what[0]}><b>{say(what, language)}</b><span>{say(worth, language)}</span></li>)}</ul>
        </details>
        {problem && <p class="problem" role="alert">{problem}</p>}
        <button class="main wide" disabled={busy}>{busy ? t.opening : t.play}</button>
        <div class="buttons">
          <button type="button" class="plain" onClick={() => onFriends(table)}>{t.playFriends}</button>
          <button type="button" class="plain" onClick={() => setLearning(true)}>{t.learn}</button>
        </div>
        {onHistory && <button type="button" class="plain wide" onClick={onHistory}>{t.history}</button>}
      </form>
    </main>
  );
}
