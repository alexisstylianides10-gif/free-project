import { BOT_LEVELS, type BotLevel } from "@cards/core";
import { OPTION_VALUES, type Action, type Hint, type Review, type View } from "@cards/pilotta";
import { useEffect, useState } from "preact/hooks";
import { CardFace } from "./pilotta/Card.tsx";
import { Game } from "./pilotta/Game.tsx";
import { Lessons } from "./pilotta/Lessons.tsx";
import { type Language, type Strings, firstLanguage, rememberLanguage, strings } from "./strings.ts";
import type { Link, Screen, Seat, Tables } from "./table.ts";

type PilottaSeat = Seat<View, Action, Hint, Review>;
interface Setup {
  level: BotLevel;
  target: number;
}

export function App({ tables }: { tables: Tables<View, Action, Hint, Review> }) {
  const [language, setLanguage] = useState<Language>(firstLanguage);
  const [seat, setSeat] = useState<PilottaSeat | null>(null);
  const [setup, setSetup] = useState<Setup>({ level: "easy", target: 301 });
  const [state, setState] = useState<"idle" | "opening" | "failed">("idle");
  const [learning, setLearning] = useState(false);
  const t = strings[language];

  useEffect(() => {
    rememberLanguage(language);
    document.title = t.game;
  }, [language]);

  const start = async () => {
    setState("opening");
    try {
      setSeat(await tables.open({ game: "pilotta", bots: setup.level, options: { target: setup.target } }));
      setState("idle");
    } catch {
      setState("failed");
    }
  };
  const quit = () => {
    seat?.leave();
    setSeat(null);
  };

  const languageButton = (short: boolean) => (
    <button type="button" class="language" lang={language === "en" ? "el" : "en"} aria-label={t.otherLanguage} onClick={() => setLanguage(language === "en" ? "el" : "en")}>
      {short ? t.otherLanguageShort : t.otherLanguage}
    </button>
  );

  if (seat) {
    return <TableScreen key={String(state)} seat={seat} t={t} languageButton={languageButton(true)} onQuit={quit} onAgain={() => { quit(); void start(); }} />;
  }
  if (learning) {
    return (
      <>
        <nav class="corner">{languageButton(false)}</nav>
        <Lessons t={t} language={language} onClose={() => setLearning(false)} />
      </>
    );
  }
  return (
    <Home t={t} setup={setup} onSetup={setSetup} state={state} languageButton={languageButton(false)} onPlay={start} resume={tables.resume()} onResume={setSeat} onLearn={() => setLearning(true)} />
  );
}

interface HomeProps {
  t: Strings;
  setup: Setup;
  onSetup: (setup: Setup) => void;
  state: "idle" | "opening" | "failed";
  languageButton: preact.ComponentChildren;
  onPlay: () => void;
  resume: PilottaSeat | null;
  onResume: (seat: PilottaSeat) => void;
  onLearn: () => void;
}

function Home({ t, setup, onSetup, state, languageButton, onPlay, resume, onResume, onLearn }: HomeProps) {
  return (
    <main class="home">
      <nav>{languageButton}</nav>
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
          onPlay();
        }}
      >
        {resume && <button type="button" class="plain wide" onClick={() => onResume(resume)}>{t.resume}</button>}
        <fieldset class="levels">
          <legend>{t.whoToPlay}</legend>
          {BOT_LEVELS.map((level) => (
            <label key={level}>
              <input type="radio" name="level" checked={setup.level === level} onChange={() => onSetup({ ...setup, level })} />
              <span><b>{t[level]}</b><small>{t[`${level}Note`]}</small></span>
            </label>
          ))}
        </fieldset>
        <fieldset class="targets">
          <legend>{t.playTo}</legend>
          {[...OPTION_VALUES.target].sort((a, b) => a - b).map((target) => (
            <label key={target}>
              <input type="radio" name="target" checked={setup.target === target} onChange={() => onSetup({ ...setup, target })} />
              <span>{target}</span>
            </label>
          ))}
        </fieldset>
        {state === "failed" && <p class="problem" role="alert">{t.openFailed}</p>}
        <div class="buttons">
          <button type="button" class="plain" onClick={onLearn}>{t.learn}</button>
          <button class="main" disabled={state === "opening"}>{state === "opening" ? t.opening : t.play}</button>
        </div>
      </form>
    </main>
  );
}

interface TableProps {
  seat: PilottaSeat;
  t: Strings;
  languageButton: preact.ComponentChildren;
  onQuit: () => void;
  onAgain: () => void;
}

function TableScreen({ seat, t, languageButton, onQuit, onAgain }: TableProps) {
  const [screen, setScreen] = useState<Screen<View> | null>(null);
  const [link, setLink] = useState<Link>("live");
  const [round, setRound] = useState(0);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => seat.watch(setScreen, setLink), [seat, round]);

  if (link === "gone" || link === "elsewhere") {
    return (
      <main class="message">
        <p>{t[link]}</p>
        {link === "elsewhere" && <button type="button" class="main" onClick={() => setRound(round + 1)}>{t.useHere}</button>}
        <button type="button" class="plain" onClick={onQuit}>{t.home}</button>
      </main>
    );
  }
  return (
    <div class="table">
      <div class="bar">
        <button type="button" onClick={() => setLeaving(true)}>{t.leave}</button>
        {link === "lost" && <span role="status">{t.lost}</span>}
        {languageButton}
      </div>
      {screen?.view ? (
        <Game screen={screen as Screen<View> & { view: View }} t={t} send={seat.send} hint={seat.hint} review={seat.review} onAgain={onAgain} />
      ) : (
        <main class="message"><p>{t.opening}</p></main>
      )}
      {leaving && (
        <div class="veil">
          <section class="sheet" role="alertdialog" aria-modal="true" aria-labelledby="leave-title">
            <h2 id="leave-title">{t.leaveSure}</h2>
            <div class="buttons">
              <button type="button" class="plain" onClick={onQuit}>{t.leave}</button>
              <button type="button" class="main" autofocus onClick={() => setLeaving(false)}>{t.stay}</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
