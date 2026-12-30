import { BOT_LEVELS, type BotLevel } from "@cards/core";
import { OPTION_VALUES, type Action, type Hint, type Review, type View } from "@cards/pilotta";
import { useEffect, useState } from "preact/hooks";
import { Face } from "./Face.tsx";
import { InviteButton, JoinScreen, Lobby, NameScreen } from "./Friends.tsx";
import { Journey } from "./Journey.tsx";
import { ALL_STARS, STOPS, type Stop, countStars, savedStars, setOut, stopOf } from "./journey.ts";
import { CardFace } from "./pilotta/Card.tsx";
import { Game } from "./pilotta/Game.tsx";
import { Lessons } from "./pilotta/Lessons.tsx";
import { useReactions } from "./Reactions.tsx";
import { isMuted, setMuted } from "./sound.ts";
import { type Language, type Strings, firstLanguage, rememberLanguage, strings } from "./strings.ts";
import { type Link, Refused, type Screen, type Seat, type Tables } from "./table.ts";

type PilottaSeat = Seat<View, Action, Hint, Review>;
interface Setup {
  level: BotLevel;
  target: number;
}

export function App({ tables }: { tables: Tables<View, Action, Hint, Review> }) {
  const [language, setLanguage] = useState<Language>(firstLanguage);
  const [setup, setSetup] = useState<Setup>({ level: "easy", target: 301 });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [learning, setLearning] = useState(false);
  const [travelling, setTravelling] = useState(false);
  /** Choosing a name before opening a table for friends. */
  const [naming, setNaming] = useState(false);
  /** The table whose link was opened. */
  const [invited, setInvited] = useState(tables.invited);
  const [seat, setSeat] = useState<PilottaSeat | null>(() => (invited ? tables.resume(invited) : null));
  const t = strings[language];

  useEffect(() => {
    rememberLanguage(language);
    document.title = t.game;
  }, [language]);
  useEffect(() => {
    if (seat || !invited) tables.address(seat);
  }, [seat, invited]);

  const home = () => {
    setSeat(null);
    setInvited(null);
    setNaming(false);
    setProblem(null);
  };
  const enter = async (find: () => Promise<PilottaSeat>) => {
    setBusy(true);
    setProblem(null);
    try {
      setSeat(await find());
      setInvited(null);
      setNaming(false);
    } catch (e) {
      const code = e instanceof Refused ? e.code : "";
      setProblem(code === "tableFull" ? t.tableFull : code === "tooMany" ? t.tooMany : code === "noTable" ? t.gone : t.openFailed);
    }
    setBusy(false);
  };
  const open = (name?: string) => enter(() => tables.open({ game: "pilotta", bots: setup.level, options: { target: setup.target } }, name));

  const visit = (stop: Stop) =>
    enter(async () => {
      const opened = await tables.open({ game: "pilotta", bots: stop.level, options: { target: stop.target } });
      setOut(opened.id, stop.id);
      return opened;
    });

  const languageButton = (short: boolean) => (
    <button type="button" class="language" lang={language === "en" ? "el" : "en"} aria-label={t.otherLanguage} onClick={() => setLanguage(language === "en" ? "el" : "en")}>
      {short ? t.otherLanguageShort : t.otherLanguage}
    </button>
  );

  if (seat) {
    const stop = stopOf(seat.id);
    return (
      <TableScreen
        seat={seat}
        stop={stop}
        language={language}
        pretend={tables.pretend}
        t={t}
        languageButton={languageButton(true)}
        onHome={home}
        onLeave={() => {
          seat.leave();
          home();
          setTravelling(stop !== undefined);
        }}
        onGone={() => {
          seat.leave();
          // The seat is lost, but the table may still be there to come back to.
          setInvited(seat.invite?.split("/").at(-1) ?? null);
          setSeat(null);
        }}
      />
    );
  }
  if (invited || naming) {
    return (
      <>
        <nav class="corner">{languageButton(false)}</nav>
        {invited ? (
          <JoinScreen t={t} look={() => tables.look(invited)} problem={problem} busy={busy} onName={(name) => enter(() => tables.join(invited, name))} onBack={home} />
        ) : (
          <NameScreen t={t} title={t.playFriends} note={t.friendsNote} action={t.openTable} problem={problem} busy={busy} onName={open} onBack={home} />
        )}
      </>
    );
  }
  if (learning) {
    return (
      <>
        <nav class="corner">{languageButton(false)}</nav>
        <Lessons t={t} language={language} onClose={() => setLearning(false)} />
      </>
    );
  }
  if (travelling) {
    return (
      <>
        <nav class="corner">{languageButton(false)}</nav>
        <Journey t={t} language={language} busy={busy} problem={problem} onPlay={(stop) => void visit(stop)} onBack={() => { setProblem(null); setTravelling(false); }} />
      </>
    );
  }
  return (
    <Home t={t} setup={setup} onSetup={setSetup} busy={busy} problem={problem} languageButton={languageButton(false)} onPlay={() => void open()} onFriends={() => { setProblem(null); setNaming(true); }} resume={tables.resume()} onResume={setSeat} onLearn={() => setLearning(true)} onJourney={() => { setProblem(null); setTravelling(true); }} />
  );
}

interface HomeProps {
  t: Strings;
  setup: Setup;
  onSetup: (setup: Setup) => void;
  busy: boolean;
  problem: string | null;
  languageButton: preact.ComponentChildren;
  onPlay: () => void;
  onFriends: () => void;
  resume: PilottaSeat | null;
  onResume: (seat: PilottaSeat) => void;
  onLearn: () => void;
  onJourney: () => void;
}

function Home({ t, setup, onSetup, busy, problem, languageButton, onPlay, onFriends, resume, onResume, onLearn, onJourney }: HomeProps) {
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
        <button type="button" class="quest" onClick={onJourney}>
          <span class="quest-faces" aria-hidden="true">{[STOPS[0]!, STOPS[3]!, STOPS[6]!].map((s) => <Face key={s.id} look={s.rivals[0].look} mood="happy" />)}</span>
          <span><b>{t.journey}</b><small>{t.journeyNote}</small></span>
          <span class="quest-stars">★ {countStars(savedStars())}/{ALL_STARS}</span>
        </button>
        <h2>{t.quick}</h2>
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
        {problem && <p class="problem" role="alert">{problem}</p>}
        <button class="main wide" disabled={busy}>{busy ? t.opening : t.play}</button>
        <div class="buttons">
          <button type="button" class="plain" onClick={onFriends}>{t.playFriends}</button>
          <button type="button" class="plain" onClick={onLearn}>{t.learn}</button>
        </div>
      </form>
    </main>
  );
}

function MuteButton({ t }: { t: Strings }) {
  const [off, setOff] = useState(isMuted);
  return (
    <button
      type="button"
      class="mute"
      aria-label={off ? t.unmute : t.mute}
      onClick={() => {
        setMuted(!off);
        setOff(!off);
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 9.5v5h4l5 4.5v-14l-5 4.5z" fill="currentColor" />
        <path d={off ? "M16 9.5l5 5m0-5l-5 5" : "M15.5 8.5a5 5 0 010 7M18.3 6a8.5 8.5 0 010 12"} />
      </svg>
    </button>
  );
}

interface TableProps {
  stop: Stop | undefined;
  language: Language;
  seat: PilottaSeat;
  t: Strings;
  languageButton: preact.ComponentChildren;
  pretend: boolean;
  /** Goes to the start and keeps the seat. */
  onHome: () => void;
  onLeave: () => void;
  onGone: () => void;
}

function TableScreen({ seat, stop, language, pretend, t, languageButton, onHome, onLeave, onGone }: TableProps) {
  const [screen, setScreen] = useState<Screen<View> | null>(null);
  const [link, setLink] = useState<Link>("live");
  const [round, setRound] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [said, hear] = useReactions();
  useEffect(() => seat.watch(setScreen, setLink, hear), [seat, round]);
  useEffect(() => {
    if (link === "gone" && seat.invite) onGone();
  }, [link]);

  if (link === "gone" || link === "elsewhere") {
    return (
      <main class="message">
        <p>{t[link]}</p>
        {link === "elsewhere" && <button type="button" class="main" onClick={() => setRound(round + 1)}>{t.useHere}</button>}
        <button type="button" class="plain" onClick={link === "gone" ? onLeave : onHome}>{t.home}</button>
      </main>
    );
  }
  // Late friends can still take a bot's seat.
  const canInvite = seat.invite && !pretend && screen?.view && screen.players.some((p) => p.kind === "bot");
  return (
    <div class="table">
      <div class="bar">
        <button type="button" onClick={() => setLeaving(true)}>{t.leave}</button>
        {link === "lost" ? <span role="status">{t.lost}</span> : canInvite && <InviteButton link={seat.invite!} t={t} class="late" />}
        <span class="tools">
          <MuteButton t={t} />
          {languageButton}
        </span>
      </div>
      {screen?.view ? (
        <Game stop={stop} language={language} screen={screen as Screen<View> & { view: View }} t={t} send={seat.send} hint={seat.hint} review={seat.review} start={seat.start} said={said} onReact={seat.react} onLeave={onLeave} />
      ) : screen && seat.invite ? (
        <Lobby screen={screen} link={seat.invite} pretend={pretend} t={t} onSit={seat.sit} onStart={seat.start} />
      ) : (
        <main class="message"><p>{t.opening}</p></main>
      )}
      {leaving && (
        <div class="veil">
          <section class="sheet" role="alertdialog" aria-modal="true" aria-labelledby="leave-title">
            <h2 id="leave-title">{!seat.invite ? t.leaveSure : screen?.view ? t.leaveFriends : t.leaveLobby}</h2>
            <div class="buttons">
              <button type="button" class="plain" onClick={onLeave}>{t.leave}</button>
              <button type="button" class="main" autofocus onClick={() => setLeaving(false)}>{t.stay}</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
