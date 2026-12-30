import { OPTION_VALUES } from "@cards/biriba";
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
let chosen: { level: BotLevel; seats: number; target: number; sets: boolean } = { level: "easy", seats: 4, target: 3000, sets: true };

export function Start({ t, language, languageButton, gamePicker, busy, problem, onPlay, onFriends, onResume, onHistory }: StartProps) {
  const b = words[language];
  const [setup, choose] = useState(chosen);
  const set = (change: Partial<typeof chosen>) => choose((chosen = { ...setup, ...change }));
  const [learning, setLearning] = useState(false);
  const table: NewTable = { game: "biriba", bots: setup.level, seats: setup.seats, options: { target: setup.target, sets: setup.sets } };

  if (learning) {
    return (
      <>
        <nav class="corner">{languageButton}</nav>
        <Lessons lessons={LESSONS as unknown as Lesson[]} saved="cards.lessons.biriba" t={t} language={language} onClose={() => setLearning(false)} />
      </>
    );
  }
  const pick = <K extends "seats" | "target" | "sets">(name: K, legend: string, values: readonly [(typeof chosen)[K], string][], style: string) => (
    <fieldset class={`targets ${style}`}>
      <legend>{legend}</legend>
      {values.map(([value, label]) => (
        <label key={label}>
          <input type="radio" name={name} checked={setup[name] === value} onChange={() => set({ [name]: value })} />
          <span>{label}</span>
        </label>
      ))}
    </fieldset>
  );
  return (
    <main class="home">
      <nav>{gamePicker}{languageButton}</nav>
      <div class="title">
        <div class="hero" aria-hidden="true">
          {(["9H", "TH", "XX", "QH"] as const).map((card, i) => (
            <span key={card} class="card" style={{ "--i": i }}><CardFace card={card} /></span>
          ))}
        </div>
        <h1 class={language === "el" ? "long" : ""}>{b.title}</h1>
        <p>{b.tagline}</p>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onPlay(table);
        }}
      >
        {onResume && <button type="button" class="plain wide" onClick={onResume}>{t.resume}</button>}
        {pick("seats", b.howMany, [[4, b.four], [2, b.two]], "halves")}
        <fieldset class="levels">
          <legend>{t.whoToPlay}</legend>
          {BOT_LEVELS.map((level) => (
            <label key={level}>
              <input type="radio" name="level" checked={setup.level === level} onChange={() => set({ level })} />
              <span><b>{t[level]}</b><small>{b[`${level}Note`]}</small></span>
            </label>
          ))}
        </fieldset>
        {pick("target", t.playTo, [...OPTION_VALUES.target].sort((x, y) => x - y).map((n) => [n, String(n)]), "thirds")}
        {pick("sets", b.sets, [[true, b.setsOn], [false, b.setsOff]], "halves")}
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
