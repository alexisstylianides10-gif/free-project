import { CLOCKS, type Clock } from "@cards/core";
import { useEffect, useState } from "preact/hooks";
import { accountWords } from "./account-words.ts";
import { AccountButton, AccountPages, Calls, type Page, useAccount } from "./Account.tsx";
import type { Accounts, Social } from "./accounts.ts";
import type { Arrival } from "./arrival.ts";
import { InviteButton, JoinScreen, Lobby, NameScreen } from "./Friends.tsx";
import { type GameUI, gameUIs, uiOf } from "./games.ts";
import { History } from "./History.tsx";
import { finishedGames, remember, summarise } from "./history.ts";
import { RankedChoice, RankedNote, RankedSheet } from "./Ranked.tsx";
import { rankedWords } from "./ranked-words.ts";
import { useReactions } from "./Reactions.tsx";
import { isMuted, setMuted } from "./sound.ts";
import { type Language, type Strings, firstLanguage, rememberLanguage, strings } from "./strings.ts";
import { type AnySeat, type Link, type NewTable, Refused, type Screen, type Tables } from "./table.ts";

const GAME = "cards.game";
const savedGame = () => {
  try {
    return localStorage.getItem(GAME) ?? "";
  } catch {
    return "";
  }
};
const saveGame = (id: string) => {
  try {
    localStorage.setItem(GAME, id);
  } catch {}
};

/** Everything that is the same for every game. What differs comes from games.ts. */
export function App({ tables, accounts, arrival }: { tables: Tables; accounts: Accounts; arrival: Arrival }) {
  const [language, setLanguage] = useState<Language>(firstLanguage);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  /** The table for friends that is about to open, while its host types a name. */
  const [naming, setNaming] = useState<NewTable | null>(null);
  const [clock, setClock] = useState<Clock>(60);
  const [ranked, setRanked] = useState(false);
  /** The table whose link was opened. */
  const [invited, setInvited] = useState(tables.invited);
  const [seat, setSeat] = useState<AnySeat | null>(() => (invited ? tables.resume(invited) : null));
  const [left, setLeft] = useState<string | null>(null);
  const t = strings[language];
  const [gameId, setGameId] = useState(savedGame);
  const game = uiOf(gameId);
  const words = game.words(t, language);
  const x = accountWords[language];
  const r = rankedWords[language];
  const account = useAccount(accounts, seat === null);
  const { me, social } = account;
  /** The screens about accounts, over whatever is open. */
  const [pages, setPages] = useState<Page[]>(() => {
    const first: Page[] = arrival.friend ? [{ at: "player", username: arrival.friend }] : [];
    if (arrival.result === "newcomer") return [...first, { at: "signUp", google: true }];
    if (arrival.result === "googleFailed") return [...first, { at: "signIn" }];
    return first.length > 0 || !arrival.result || (arrival.result === "signedIn" && invited) ? first : [{ at: "account" }];
  });
  const [notice, setNotice] = useState(arrival.result);

  useEffect(() => {
    rememberLanguage(language);
    document.title = words.title;
  }, [language, gameId]);
  useEffect(() => {
    if (seat || !invited) tables.address(seat);
  }, [seat, invited]);

  const home = () => {
    setSeat(null);
    setInvited(null);
    setNaming(null);
    setProblem(null);
    setLeft(null);
  };
  const enter = async (find: () => Promise<AnySeat>, before?: (id: string) => void) => {
    setBusy(true);
    setProblem(null);
    try {
      const found = await find();
      before?.(found.id);
      const invitation = social?.invitations.find((i) => i.table === found.id);
      if (invitation) void account.act(() => accounts.friend("dismiss", invitation.username)).catch(() => {});
      setSeat(found);
      setInvited(null);
      setNaming(null);
    } catch (e) {
      const code = e instanceof Refused ? e.code : "";
      const why: Record<string, string> = { needsAccount: r.needsAccount, rankedRunning: r.running, accountsDown: r.start.accountsDown!, paused: r.paused(e instanceof Refused ? e.minutes : 0) };
      setProblem(why[code] ?? (code === "tableFull" ? t.tableFull : code === "tooMany" ? t.tooMany : code === "noTable" ? t.gone : t.openFailed));
    }
    setBusy(false);
  };

  const languageButton = (short: boolean) => (
    <button type="button" class="language" lang={language === "en" ? "el" : "en"} aria-label={t.otherLanguage} onClick={() => setLanguage(language === "en" ? "el" : "en")}>
      {short ? t.otherLanguageShort : t.otherLanguage}
    </button>
  );

  if (seat) {
    return (
      <TableScreen
        seat={seat}
        language={language}
        pretend={tables.pretend}
        t={t}
        social={social}
        onInvite={(username) => accounts.invite(username, seat.id)}
        languageButton={languageButton(true)}
        onHome={home}
        onLeave={() => {
          seat.leave();
          home();
          setLeft(seat.id);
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
  if (pages.length > 0) {
    return (
      <>
        <nav class="corner">{languageButton(false)}</nav>
        <AccountPages
          accounts={accounts}
          account={account}
          pages={pages}
          notice={notice && x.results[notice]}
          t={t}
          language={language}
          returnTo={invited ? `/t/${invited}` : pages[0]?.at === "player" ? `/?friend=${pages[0].username}` : "/"}
          onPages={(next, signedIn) => {
            setNotice(null);
            // Someone who only stopped to sign in goes on with what they were doing.
            setPages(next.length === 0 && signedIn && !invited && !naming ? [{ at: "account" }] : next);
          }}
        />
      </>
    );
  }
  const signIn = () => setPages([{ at: "signIn" }]);
  if (invited || naming) {
    return (
      <>
        <nav class="corner">{languageButton(false)}</nav>
        {invited ? (
          <JoinScreen t={t} x={x} me={me} onSignIn={signIn} language={language} look={() => tables.look(invited)} problem={problem} busy={busy} onName={(name) => enter(() => tables.join(invited, name))} onBack={home} />
        ) : (
          <NameScreen t={t} x={x} me={me} onSignIn={signIn} title={t.playFriends} note={me && ranked ? undefined : t.friendsNote} action={t.openTable} problem={problem} busy={busy} onName={(name) => enter(() => tables.open({ ...naming!, clock, ranked: ranked && !!me }, name))} onBack={home}>
            {me ? <RankedChoice ranked={ranked} language={language} onChange={setRanked} /> : <p class="note">{r.withAccount}</p>}
            {me && ranked ? <RankedNote language={language} /> : <fieldset class="clocks">
              <legend>{t.moveClock}</legend>
              {CLOCKS.map((c) => (
                <label key={c}>
                  <input type="radio" name="clock" checked={clock === c} onChange={() => setClock(c)} />
                  <span>{c === 0 ? t.noClock : t.seconds(c)}</span>
                </label>
              ))}
            </fieldset>}
          </NameScreen>
        )}
      </>
    );
  }
  if (looking) {
    return (
      <>
        <nav class="corner">{languageButton(false)}</nav>
        <History games={finishedGames()} t={t} language={language} onBack={() => setLooking(false)} />
      </>
    );
  }
  const gamePicker = (
    <GamePicker game={game} t={t} language={language} onPick={(id) => { setProblem(null); setLeft(null); setGameId(id); saveGame(id); }} />
  );
  const resume = tables.resume();
  return (
    <>
      {social && <Calls social={social} x={x} t={t} language={language} onJoin={(table) => setInvited(table)} onDismiss={(username) => account.act(() => accounts.friend("dismiss", username))} />}
      <game.Start
        key={`${game.id} ${left}`}
        t={t}
        language={language}
        languageButton={
          <span class="tools">
            <AccountButton me={me} requests={social?.asking.length ?? 0} x={x} onClick={() => setPages([{ at: me ? "account" : "signIn" }])} />
            {languageButton(true)}
          </span>
        }
        gamePicker={gamePicker}
        busy={busy}
        problem={problem}
        onCalm={() => setProblem(null)}
        onPlay={(table, before) => void enter(() => tables.open(table), before)}
        onFriends={(table) => { setProblem(null); setNaming(table); }}
        onResume={resume && (() => setSeat(resume))}
        onHistory={me ? () => setPages([{ at: "games", username: me.username, name: me.name }]) : finishedGames().length > 0 ? () => setLooking(true) : null}
        left={left}
      />
    </>
  );
}

/** One button that opens the list of all games. */
function GamePicker({ game, t, language, onPick }: { game: GameUI; t: Strings; language: Language; onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    addEventListener("keydown", close);
    return () => removeEventListener("keydown", close);
  }, [open]);
  return (
    <>
      <button type="button" class="all-games" aria-haspopup="dialog" onClick={() => setOpen(true)}>{t.allGames(gameUIs.length)}</button>
      {open && (
        <div class="veil fixed" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
          <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="games-title">
            <h2 id="games-title">{t.whichGame}</h2>
            <div class="games">
              {gameUIs.map((g) => <button key={g.id} type="button" autofocus={g === game} aria-pressed={g === game} onClick={() => { setOpen(false); onPick(g.id); }}>{g.words(t, language).title}</button>)}
            </div>
          </section>
        </div>
      )}
    </>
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
  social: Social | null;
  onInvite: (username: string) => Promise<unknown>;
  language: Language;
  seat: AnySeat;
  t: Strings;
  languageButton: preact.ComponentChildren;
  pretend: boolean;
  /** Goes to the start and keeps the seat. */
  onHome: () => void;
  onLeave: () => void;
  onGone: () => void;
}

function TableScreen({ social, onInvite, seat, language, pretend, t, languageButton, onHome, onLeave, onGone }: TableProps) {
  const [screen, setScreen] = useState<Screen<unknown> | null>(null);
  const [link, setLink] = useState<Link>("live");
  const [round, setRound] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [said, hear] = useReactions();
  useEffect(() => seat.watch(setScreen, setLink, hear), [seat, round]);
  useEffect(() => {
    if (link === "gone" && seat.invite) onGone();
  }, [link]);
  const over = screen?.outcome != null;
  useEffect(() => {
    const finished = screen && summarise(seat.id, screen, Date.now());
    if (finished) remember(finished);
  }, [over, screen?.round]);

  if (link === "gone" || link === "elsewhere") {
    return (
      <main class="message">
        <p>{t[link]}</p>
        {link === "elsewhere" && <button type="button" class="main" onClick={() => setRound(round + 1)}>{t.useHere}</button>}
        <button type="button" class="plain" onClick={link === "gone" ? onLeave : onHome}>{t.home}</button>
      </main>
    );
  }
  const { Board, words } = uiOf(screen?.game ?? "");
  const me = screen?.players[screen.seat];
  // Late friends can still take a bot's seat.
  const r = rankedWords[language];
  const counts = !!screen?.ranked && !screen.ranked.off && !!screen.view && !over;
  const canInvite = seat.invite && !pretend && !screen?.ranked && screen?.view && screen.players.some((p) => p.kind === "bot");
  return (
    <div class="table">
      <div class="bar">
        <button type="button" onClick={() => setLeaving(true)}>{t.leave}</button>
        {link === "lost" ? <span role="status">{t.lost}</span> : canInvite && <InviteButton link={seat.invite!} words={words(t, language)} t={t} class="late" />}
        {link !== "lost" && screen?.view && screen.ranked && <span class="ranked-sign">{screen.ranked.off ? r.notRanked : r.ranked}</span>}
        <span class="tools">
          <MuteButton t={t} />
          {languageButton}
        </span>
      </div>
      {screen?.view ? (
        <Board screen={screen as Screen<unknown> & { view: {} }} seat={seat} t={t} language={language} said={said} onLeave={onLeave} />
      ) : screen && seat.invite ? (
        <Lobby screen={screen} link={seat.invite} words={words(t, language)} pretend={pretend} t={t} language={language} x={accountWords[language]} social={social} onInvite={onInvite} onSit={seat.sit} onRemove={seat.remove} onStart={seat.start} />
      ) : (
        <main class="message"><p>{t.opening}</p></main>
      )}
      {screen && <RankedSheet screen={screen} t={t} language={language} onLeave={onLeave} />}
      {me?.kind === "person" && me.asleep && screen?.view && !over && (
        <div class="veil">
          <section class="sheet" role="alertdialog" aria-modal="true" aria-labelledby="asleep-title">
            <h2 id="asleep-title">{t.asleepTitle}</h2>
            <p>{counts ? r.asleep : t.asleepText}</p>
            <button type="button" class="main" autofocus onClick={() => void seat.back()}>{t.imBack}</button>
          </section>
        </div>
      )}
      {leaving && (
        <div class="veil">
          <section class="sheet" role="alertdialog" aria-modal="true" aria-labelledby="leave-title">
            <h2 id="leave-title">{counts ? r.leave : !seat.invite ? t.leaveSure : screen?.view ? t.leaveFriends : t.leaveLobby}</h2>
            {counts && <p>{r.leaveEarly}</p>}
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
