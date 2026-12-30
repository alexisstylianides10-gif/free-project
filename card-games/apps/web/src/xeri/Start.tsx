import { BOT_LEVELS, type BotLevel } from "@cards/core";
import { useState } from "preact/hooks";
import { CardFace } from "../Card.tsx";
import type { StartProps } from "../games.ts";
import type { Lesson } from "../lesson.ts";
import { Lessons } from "../Lessons.tsx";
import type { NewTable } from "../table.ts";
import { LESSONS } from "./lessons.ts";
import { words } from "./words.ts";

/** Lasts until the page is closed, so that a second game keeps the choices of the first. */
let chosen: { level: BotLevel; seats: number } = { level: "easy", seats: 2 };

export function Start({ t, language, languageButton, gamePicker, busy, problem, onPlay, onFriends, onResume, onHistory }: StartProps) {
  const x = words[language];
  const [setup, choose] = useState(chosen);
  const set = (change: Partial<typeof chosen>) => choose((chosen = { ...setup, ...change }));
  const [learning, setLearning] = useState(false);
  const table: NewTable = { game: "xeri", bots: setup.level, seats: setup.seats, options: {} };

  if (learning) {
    return (
      <>
        <nav class="corner">{languageButton}</nav>
        <Lessons lessons={LESSONS as unknown as Lesson[]} saved="cards.lessons.xeri" t={t} language={language} onClose={() => setLearning(false)} />
      </>
    );
  }
  return (
    <main class="home">
      <nav>{gamePicker}{languageButton}</nav>
      <div class="title">
        <div class="hero" aria-hidden="true">
          {(["7H", "7C", "JS", "TD"] as const).map((card, i) => (
            <span key={card} class="card" style={{ "--i": i }}><CardFace card={card} /></span>
          ))}
        </div>
        <h1>{x.title}</h1>
        <p>{x.tagline}</p>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onPlay(table);
        }}
      >
        {onResume && <button type="button" class="plain wide" onClick={onResume}>{t.resume}</button>}
        <fieldset class="targets halves">
          <legend>{x.howMany}</legend>
          {([[2, x.two], [4, x.four]] as const).map(([seats, label]) => (
            <label key={seats}>
              <input type="radio" name="seats" checked={setup.seats === seats} onChange={() => set({ seats })} />
              <span>{label}</span>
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
          <ul>{x.values.map(([what, points]) => <li key={what}><b>{what}</b><span>{points}</span></li>)}</ul>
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
