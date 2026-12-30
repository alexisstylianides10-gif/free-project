import { BOT_LEVELS, type BotLevel } from "@cards/core";
import { HANDS, KINDS } from "@cards/king";
import { useState } from "preact/hooks";
import { CardFace } from "../Card.tsx";
import type { StartProps } from "../games.ts";
import type { Lesson } from "../lesson.ts";
import { Lessons } from "../Lessons.tsx";
import type { NewTable } from "../table.ts";
import { LESSONS } from "./lessons.ts";
import { words } from "./words.ts";

/** Lasts until the page is closed, so that a second game keeps the choice of the first. */
let chosen: BotLevel = "easy";

export function Start({ t, language, languageButton, gamePicker, busy, problem, onPlay, onFriends, onResume, onHistory }: StartProps) {
  const k = words[language];
  const [level, choose] = useState(chosen);
  const [learning, setLearning] = useState(false);
  const table: NewTable = { game: "king", bots: level, seats: 4, options: {} };

  if (learning) {
    return (
      <>
        <nav class="corner">{languageButton}</nav>
        <Lessons lessons={LESSONS as unknown as Lesson[]} saved="cards.lessons.king" t={t} language={language} onClose={() => setLearning(false)} />
      </>
    );
  }
  return (
    <main class="home">
      <nav>{gamePicker}{languageButton}</nav>
      <div class="title">
        <div class="hero" aria-hidden="true">
          {(["QS", "JD", "KH", "AC"] as const).map((card, i) => (
            <span key={card} class="card" style={{ "--i": i }}><CardFace card={card} /></span>
          ))}
        </div>
        <h1>{k.title}</h1>
        <p>{k.tagline}</p>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onPlay(table);
        }}
      >
        {onResume && <button type="button" class="plain wide" onClick={onResume}>{t.resume}</button>}
        <fieldset class="levels">
          <legend>{t.whoToPlay}</legend>
          {BOT_LEVELS.map((l) => (
            <label key={l}>
              <input type="radio" name="level" checked={level === l} onChange={() => choose((chosen = l))} />
              <span><b>{t[l]}</b><small>{k[`${l}Note`]}</small></span>
            </label>
          ))}
        </fieldset>
        <details class="ten-hands">
          <summary>{k.length}</summary>
          <ul>
            {KINDS.map((kind) => (
              <li key={kind}><b>{k.kinds[kind]}{kind === "trumps" && ` ×${HANDS.filter((h) => h === kind).length}`}</b><span>{k.rules[kind]}</span></li>
            ))}
          </ul>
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
