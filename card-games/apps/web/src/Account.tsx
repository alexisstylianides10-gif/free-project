import type { ComponentChildren } from "preact";
import { useCallback, useEffect, useState } from "preact/hooks";
import { type AccountWords, accountWords } from "./account-words.ts";
import { type Accounts, Failed, type Me, type PastGame, type PlayerCard, type Profile, type Social, type Stat } from "./accounts.ts";
import { comeBackTo } from "./arrival.ts";
import { ShareButton } from "./Friends.tsx";
import { gameUIs, uiOf } from "./games.ts";
import { GameList } from "./History.tsx";
import { finishedGames, fromServer } from "./history.ts";
import { FaceEditor, PortraitFace, randomPortrait } from "./Portrait.tsx";
import { Ratings } from "./Ranked.tsx";
import { CONTACT } from "./site.ts";
import type { Language, Strings } from "./strings.ts";

/** How often to look for requests and invitations while the start screen is open. */
const LOOK_EVERY = 30_000;

export type Page =
  | { at: "signIn" | "recover" | "account" | "edit" | "friends" | "privacy" }
  | { at: "signUp"; google?: boolean }
  | { at: "code"; code: string; again: boolean }
  | { at: "player"; username: string }
  | { at: "games"; username: string; name: string };

/** Who is signed in, and their friends. `idle` while no table is open. */
export function useAccount(accounts: Accounts, idle: boolean) {
  const [me, setMe] = useState<Me | null>(null);
  const [google, setGoogle] = useState(false);
  const [social, setSocial] = useState<Social | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    accounts.look().then((seen) => {
      setMe(seen.me);
      setGoogle(seen.google);
    }, () => {}).finally(() => setLoading(false));
  }, []);
  const refresh = useCallback(async () => {
    try {
      setSocial(await accounts.social());
    } catch (e) {
      if (e instanceof Failed && e.code === "signedOut") setMe(null);
    }
  }, []);
  const username = me?.username;
  useEffect(() => {
    if (!username) return setSocial(null);
    if (!idle) return;
    void refresh();
    const look = () => void (document.visibilityState === "visible" && refresh());
    const timer = setInterval(look, LOOK_EVERY);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [username, idle]);
  /** Does something with friends, then shows how things are now. */
  const act = async <T,>(what: () => Promise<T>) => {
    const done = await what();
    await refresh();
    return done;
  };
  return { me, setMe, google, social, loading, act };
}
type Account = ReturnType<typeof useAccount>;

export function AccountButton({ me, requests, x, onClick }: { me: Me | null; requests: number; x: AccountWords; onClick: () => void }) {
  if (!me) return <button type="button" class="language" onClick={onClick}>{x.signIn}</button>;
  return (
    <button type="button" class="my-face" aria-label={requests > 0 ? `${x.account}. ${x.requests(requests)}` : x.account} onClick={onClick}>
      <PortraitFace face={me.face} />
      {requests > 0 && <i aria-hidden="true">{requests}</i>}
    </button>
  );
}

/** Friends who are waiting at a table. */
export function Calls({ social, x, t, language, onJoin, onDismiss }: { social: Social; x: AccountWords; t: Strings; language: Language; onJoin: (table: string) => void; onDismiss: (username: string) => Promise<unknown> }) {
  if (social.invitations.length === 0) return null;
  return (
    <div class="calls" role="status">
      {social.invitations.slice(0, 3).map((i) => (
        <section key={i.username}>
          <PortraitFace face={i.face} mood="happy" />
          <p>{x.invitation(i.name, uiOf(i.game).words(t, language).title)}</p>
          <div>
            <button type="button" class="plain" onClick={() => void onDismiss(i.username).catch(() => {})}>{x.notNow}</button>
            <button type="button" class="main" onClick={() => onJoin(i.table)}>{x.comeIn}</button>
          </div>
        </section>
      ))}
    </div>
  );
}

interface PagesProps {
  accounts: Accounts;
  account: Account;
  /** The last one is shown. */
  pages: Page[];
  notice: string | null | undefined;
  t: Strings;
  language: Language;
  /** Where to be after a trip to Google. */
  returnTo: string;
  onPages: (pages: Page[], signedIn?: boolean) => void;
}

export function AccountPages({ accounts, account, pages, notice, t, language, returnTo, onPages }: PagesProps) {
  const x = accountWords[language];
  const page = pages.at(-1)!;
  const { me } = account;
  const back = () => onPages(pages.slice(0, -1));
  const open = (next: Page) => onPages([...pages, next]);
  /** After signing in, goes on where the person stopped. */
  const signedIn = (user: Me, code?: string | null, again = false) => {
    account.setMe(user);
    const rest = pages.filter((p) => p.at !== "signIn" && p.at !== "signUp" && p.at !== "recover");
    onPages(code ? [...rest, { at: "code", code, again }] : rest, true);
  };
  const google = () => {
    comeBackTo(returnTo);
    return accounts.goToGoogle();
  };
  useEffect(() => scrollTo(0, 0), [page.at]);

  const common = { accounts, account, x, t, language, back, open };
  const needsMe = page.at === "account" || page.at === "edit" || page.at === "friends";
  if (needsMe && !me) {
    if (account.loading) return <main class="message"><p role="status">{t.oneMoment}</p></main>;
    return <SignIn {...common} notice={notice} google={google} onDone={signedIn} />;
  }
  switch (page.at) {
    case "signIn":
      return <SignIn {...common} notice={notice} google={google} onDone={signedIn} />;
    case "signUp":
      return <SignUp {...common} google={google} fromGoogle={page.google === true} onDone={signedIn} />;
    case "recover":
      return <Recover {...common} onDone={signedIn} />;
    case "code":
      return <Code {...common} code={page.code} again={page.again} back={() => onPages(pages.slice(0, -1), true)} />;
    case "account":
      return <Mine {...common} me={me!} notice={notice} google={google} onCode={(code) => open({ at: "code", code, again: true })} onOut={() => { account.setMe(null); onPages([]); }} />;
    case "edit":
      return <Edit {...common} me={me!} />;
    case "friends":
      return <FriendsPage {...common} me={me!} />;
    case "player":
      return <PlayerPage key={`${page.username} ${me?.username}`} {...common} username={page.username} />;
    case "games":
      return <Games {...common} username={page.username} name={page.name} />;
    case "privacy":
      return <Privacy x={x} back={back} />;
  }
}

interface Common {
  accounts: Accounts;
  account: Account;
  x: AccountWords;
  t: Strings;
  language: Language;
  back: () => void;
  open: (page: Page) => void;
}
type Done = (me: Me, code?: string | null, again?: boolean) => void;
type Google = () => Promise<{ me: Me } | null>;

/** One thing at a time, and words for what went wrong. */
function useTry(x: AccountWords) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const run = async (what: () => Promise<unknown>, elsewhere?: (code: string) => boolean) => {
    setBusy(true);
    setProblem(null);
    try {
      await what();
    } catch (e) {
      const code = e instanceof Failed ? e.code : "failed";
      if (!elsewhere?.(code)) setProblem(x.problems[code] ?? x.failed);
    }
    setBusy(false);
  };
  return { busy, problem, run };
}

const Problem = ({ text }: { text: string | null }) => (text ? <p class="problem" role="alert">{text}</p> : null);

function WaysIn({ accounts, account, x, google, onDone }: Pick<Common, "accounts" | "account" | "x"> & { google: Google; onDone: Done }) {
  const { busy, problem, run } = useTry(x);
  return (
    <>
      <Problem text={problem} />
      {accounts.hasPasskeys ? <button type="button" class="main wide" disabled={busy} onClick={() => run(async () => onDone((await accounts.signIn()).me))}>{x.withPasskey}</button> : <p>{x.noPasskeysHere}</p>}
      {account.google && (
        <button type="button" class="plain wide" disabled={busy} onClick={() => run(async () => { const done = await google(); if (done) onDone(done.me); })}>{x.withGoogle}</button>
      )}
    </>
  );
}

function SignIn({ notice, google, onDone, ...common }: Common & { notice: string | null | undefined; google: Google; onDone: Done }) {
  const { x, back, open } = common;
  return (
    <main class="learn account">
      <h1>{x.signIn}</h1>
      <p class="lesson-text">{x.why}</p>
      <Problem text={notice ?? null} />
      <WaysIn {...common} google={google} onDone={onDone} />
      <p class="note">{x.passkeyNote}</p>
      <section class="box">
        <h2>{x.noAccount}</h2>
        <button type="button" class="plain wide" onClick={() => open({ at: "signUp" })}>{x.create}</button>
      </section>
      <button type="button" class="link" onClick={() => open({ at: "recover" })}>{x.lostPasskey}</button>
      <button type="button" class="link" onClick={() => open({ at: "privacy" })}>{x.privacy}</button>
      <button type="button" class="plain wide" onClick={back}>{x.back}</button>
    </main>
  );
}

function SignUp({ accounts, account, x, language, back, google, fromGoogle, onDone }: Common & { google: Google; fromGoogle: boolean; onDone: Done }) {
  const [username, setUsername] = useState("");
  const [name, setName] = useState("");
  const [face, setFace] = useState(randomPortrait);
  const [adult, setAdult] = useState(false);
  const [reading, setReading] = useState(false);
  const { busy, problem, run } = useTry(x);
  // The form stays as it is while someone reads.
  if (reading) return <Privacy x={x} back={() => setReading(false)} />;
  const possible = fromGoogle || accounts.hasPasskeys;
  return (
    <main class="learn account">
      <h1>{x.create}</h1>
      {!possible && <p>{x.noPasskeysHere}</p>}
      {!possible && account.google && <button type="button" class="main wide" onClick={() => void google()}>{x.withGoogle}</button>}
      {possible && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const { me, code } = await accounts.signUp({ username, name, face, language, adult }, !fromGoogle);
              onDone(me, code);
            });
          }}
        >
          <label class="name-field">
            {x.username}
            <input value={username} onInput={(e) => setUsername(e.currentTarget.value)} required minLength={3} maxLength={16} pattern="[A-Za-z0-9_]+" title={x.problems.badUsername} autocomplete="username" autocapitalize="none" spellcheck={false} aria-describedby="username-note" />
          </label>
          <p class="note" id="username-note">{x.usernameNote}</p>
          <label class="name-field">
            {x.name}
            <input value={name} onInput={(e) => setName(e.currentTarget.value)} required maxLength={16} autocomplete="nickname" />
          </label>
          <h2>{x.yourFace}</h2>
          <FaceEditor face={face} x={x} onFace={setFace} />
          <label class="tick">
            <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.currentTarget.checked)} required />
            {x.adult}
          </label>
          <p class="note">{x.young}</p>
          <button type="button" class="link" onClick={() => setReading(true)}>{x.privacy}</button>
          <Problem text={problem} />
          <button class="main wide" disabled={busy}>{x.createNow}</button>
          {!fromGoogle && <p class="note">{x.phoneAsks}</p>}
        </form>
      )}
      <button type="button" class="plain wide" onClick={back}>{x.back}</button>
    </main>
  );
}

function Recover({ accounts, x, back, onDone }: Common & { onDone: Done }) {
  const [code, setCode] = useState("");
  const { busy, problem, run } = useTry(x);
  return (
    <main class="learn account">
      <h1>{x.recoverTitle}</h1>
      <p class="lesson-text">{x.recoverNote}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const back = await accounts.recover(code);
            onDone(back.me, back.code, true);
          });
        }}
      >
        <label class="name-field">
          {x.code}
          <input class="code" value={code} onInput={(e) => setCode(e.currentTarget.value)} required autocomplete="off" autocapitalize="characters" spellcheck={false} placeholder="XXXXX-XXXXX-XXXXX-XXXXX" />
        </label>
        <Problem text={problem} />
        <button class="main wide" disabled={busy}>{x.signIn}</button>
      </form>
      <button type="button" class="plain wide" onClick={back}>{x.back}</button>
    </main>
  );
}

function Code({ x, code, again, back }: Common & { code: string; again: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <main class="learn account">
      <h1>{x.codeTitle}</h1>
      {again && <p class="lesson-text">{x.codeAgain}</p>}
      <p class="the-code">{code}</p>
      <p class="lesson-text">{x.codeText}</p>
      <button type="button" class="plain wide" onClick={() => void navigator.clipboard?.writeText(code).then(() => setCopied(true), () => {})}><span role="status">{copied ? x.copied : x.copy}</span></button>
      <button type="button" class="main wide" onClick={back}>{x.written}</button>
    </main>
  );
}

function WhoRow({ who, children, onOpen }: { who: PlayerCard; children?: ComponentChildren; onOpen: () => void }) {
  return (
    <li class="who-row">
      <PortraitFace face={who.face} />
      <button type="button" class="who-name" onClick={onOpen}><b>{who.name}</b><small>@{who.username}</small></button>
      {children}
    </li>
  );
}

const month = (since: string, language: Language) => new Intl.DateTimeFormat(language === "el" ? "el-CY" : "en-GB", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${since}-01T00:00:00Z`));

function Results({ stats, x, t, language }: { stats: Stat[]; x: AccountWords; t: Strings; language: Language }) {
  return (
    <section class="box">
      <h2>{x.stats}</h2>
      {stats.length === 0 && <p>{x.noStats}</p>}
      {(["people", "bots"] as const).map((versus) => {
        const rows = gameUIs.flatMap((g) => stats.filter((s) => s.game === g.id && s.versus === versus));
        return rows.length > 0 && (
          <table key={versus} class="stats">
            <thead><tr><th scope="col">{x.versus[versus]}</th><th scope="col">{x.played}</th><th scope="col">{x.won}</th><th scope="col">{x.best}</th></tr></thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.game}>
                  <th scope="row">{uiOf(s.game).words(t, language).title}</th>
                  <td>{s.played}</td>
                  <td>{s.won}<small>{Math.round((100 * s.won) / s.played)}%</small></td>
                  <td>{s.best}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      })}
      {stats.length > 0 && <p class="note">{x.bestNote}</p>}
    </section>
  );
}

const Head = ({ who, since, x, language }: { who: PlayerCard; since: string; x: AccountWords; language: Language }) => (
  <header class="who-head">
    <PortraitFace face={who.face} mood="happy" />
    <div>
      <h1>{who.name}</h1>
      <p>@{who.username}</p>
      <p>{x.since(month(since, language))}</p>
    </div>
  </header>
);

/** My own screen. */
function Mine({ me, notice, google, onCode, onOut, ...common }: Common & { me: Me; notice: string | null | undefined; google: Google; onCode: (code: string) => void; onOut: () => void }) {
  const { accounts, account, x, language, back, open } = common;
  const { busy, problem, run } = useTry(x);
  const [player, setPlayer] = useState<Pick<Profile, "stats" | "ratings"> | null>(null);
  const [deleting, setDeleting] = useState(false);
  /** What to go on with after the person has shown who they are. */
  const [proving, setProving] = useState<(() => Promise<void>) | null>(null);
  useEffect(() => void accounts.player(me.username).then(setPlayer, () => setPlayer({ stats: [], ratings: [] })), [me.username]);

  const guarded = (what: () => Promise<void>) => run(what, (code) => {
    if (code !== "signInAgain") return false;
    setProving(() => what);
    return true;
  });
  const update = (what: () => Promise<{ me: Me; code?: string }>) => guarded(async () => {
    const done = await what();
    account.setMe(done.me);
    if (done.code) onCode(done.code);
  });
  const day = new Intl.DateTimeFormat(language === "el" ? "el-CY" : "en-GB", { day: "numeric", month: "short", year: "numeric" });
  const waysIn = me.passkeys.length + (me.google ? 1 : 0);
  const requests = account.social?.asking.length ?? 0;

  return (
    <main class="learn account">
      <Head who={me} since={me.since} x={x} language={language} />
      {notice && <p class="notice" role="status">{notice}</p>}
      <div class="pair">
        <button type="button" class="main" onClick={() => open({ at: "friends" })}>{x.friends}{requests > 0 && <i class="count" aria-label={x.requests(requests)}>{requests}</i>}</button>
        <button type="button" class="plain" onClick={() => open({ at: "games", username: me.username, name: me.name })}>{x.games}</button>
      </div>
      <button type="button" class="plain wide" onClick={() => open({ at: "edit" })}>{x.edit}</button>
      {player && <Ratings ratings={player.ratings} {...common} />}
      {player && <Results stats={player.stats} {...common} />}

      <section class="box">
        <h2>{x.waysIn}</h2>
        <ul>
          {me.passkeys.map((p) => (
            <li key={p.id} class="who-row">
              <span>{x.passkeyFrom(day.format(p.added))}</span>
              {waysIn > 1 && <button type="button" class="plain" disabled={busy} onClick={() => update(() => accounts.removeWayIn(p.id))}>{x.remove}</button>}
            </li>
          ))}
          {me.google && (
            <li class="who-row">
              <span>Google</span>
              {waysIn > 1 && <button type="button" class="plain" disabled={busy} onClick={() => update(() => accounts.removeWayIn("google"))}>{x.remove}</button>}
            </li>
          )}
        </ul>
        {accounts.hasPasskeys && <button type="button" class="plain wide" disabled={busy} onClick={() => update(() => accounts.addPasskey(me))}>{x.addPasskey}</button>}
        {account.google && !me.google && <button type="button" class="plain wide" disabled={busy} onClick={() => run(async () => { const done = await google(); if (done) account.setMe(done.me); })}>{x.addGoogle}</button>}
        <button type="button" class="plain wide" disabled={busy} onClick={() => update(() => accounts.newCode())}>{x.makeCode}</button>
        <Problem text={problem} />
      </section>

      <button type="button" class="plain wide" disabled={busy} onClick={() => run(async () => { await accounts.signOut(false); onOut(); })}>{x.signOut}</button>
      <button type="button" class="link" disabled={busy} onClick={() => run(async () => { await accounts.signOut(true); onOut(); })}>{x.signOutAll}</button>
      <button type="button" class="link" onClick={() => open({ at: "privacy" })}>{x.privacy}</button>
      <button type="button" class="link" disabled={busy} onClick={() => run(async () => saveFile(await accounts.data()))}>{x.myData}</button>
      <button type="button" class="link" onClick={() => setDeleting(true)}>{x.deleteAccount}</button>
      <button type="button" class="main wide" onClick={back}>{x.back}</button>

      {deleting && (
        <Ask title={x.deleteSure} text={x.deleteText}>
          <button type="button" class="alarm" onClick={() => { setDeleting(false); void guarded(async () => { await accounts.remove(); onOut(); }); }}>{x.deleteNow}</button>
          <button type="button" class="main" autofocus onClick={() => setDeleting(false)}>{x.cancel}</button>
        </Ask>
      )}
      {proving && (
        <Ask title={x.confirmTitle} text={x.confirmText}>
          <WaysIn {...common} google={google} onDone={(user) => {
            const next = proving;
            setProving(null);
            account.setMe(user);
            // Another account's passkey must not carry on with this one's change.
            if (user.username === me.username) void run(next);
          }} />
          <button type="button" class="plain wide" onClick={() => setProving(null)}>{x.cancel}</button>
        </Ask>
      )}
    </main>
  );
}

const Ask = ({ title, text, children }: { title: string; text?: string; children: ComponentChildren }) => (
  <div class="veil fixed">
    <section class="sheet" role="alertdialog" aria-modal="true" aria-labelledby="ask-title">
      <h2 id="ask-title">{title}</h2>
      {text && <p>{text}</p>}
      <div class="stack">{children}</div>
    </section>
  </div>
);

function saveFile(data: Record<string, unknown>) {
  const { status, ...mine } = data;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(mine, null, 2)], { type: "application/json" }));
  link.download = "my-data.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

function Edit({ accounts, account, me, x, language, back }: Common & { me: Me }) {
  const [name, setName] = useState(me.name);
  const [face, setFace] = useState(me.face);
  const { busy, problem, run } = useTry(x);
  return (
    <main class="learn account">
      <h1>{x.edit}</h1>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            account.setMe((await accounts.save({ name, face, language })).me);
            back();
          });
        }}
      >
        <label class="name-field">
          {x.name}
          <input value={name} onInput={(e) => setName(e.currentTarget.value)} required maxLength={16} autocomplete="nickname" />
        </label>
        <FaceEditor face={face} x={x} onFace={setFace} />
        <Problem text={problem} />
        <button class="main wide" disabled={busy}>{x.save}</button>
        <button type="button" class="plain wide" onClick={back}>{x.cancel}</button>
      </form>
    </main>
  );
}

function FriendsPage({ accounts, account, me, x, t, back, open }: Common & { me: Me }) {
  const { busy, problem, run } = useTry(x);
  const [wanted, setWanted] = useState("");
  const { social } = account;
  const see = (username: string) => open({ at: "player", username });
  const answer = (what: "accept" | "decline", username: string) => run(() => account.act(() => accounts.friend(what, username)));
  return (
    <main class="learn account">
      <h1>{x.friends}</h1>
      <Problem text={problem} />
      {social && social.asking.length > 0 && (
        <section class="box">
          <h2>{x.asking}</h2>
          <ul>
            {social.asking.map((who) => (
              <WhoRow key={who.username} who={who} onOpen={() => see(who.username)}>
                <div class="answers">
                  <button type="button" class="plain" disabled={busy} onClick={() => answer("decline", who.username)}>{x.decline}</button>
                  <button type="button" class="main" disabled={busy} onClick={() => answer("accept", who.username)}>{x.accept}</button>
                </div>
              </WhoRow>
            ))}
          </ul>
        </section>
      )}
      <section class="box">
        {!social ? <p role="status">{t.oneMoment}</p> : social.friends.length === 0 ? <p>{x.noFriends}</p> : <ul>{social.friends.map((who) => <WhoRow key={who.username} who={who} onOpen={() => see(who.username)} />)}</ul>}
        <ShareButton link={`${location.origin}/?friend=${me.username}`} title={x.addFriend} text={x.linkText(me.username)} label={x.myLink} t={t} class="main wide" />
      </section>
      <form
        class="box find"
        onSubmit={(e) => {
          e.preventDefault();
          const username = wanted.trim().replace(/^@/, "");
          void run(async () => {
            await accounts.player(username);
            see(username);
          });
        }}
      >
        <h2>{x.addFriend}</h2>
        <label class="name-field">
          {x.theirUsername}
          <input value={wanted} onInput={(e) => setWanted(e.currentTarget.value)} required maxLength={17} autocomplete="off" autocapitalize="none" spellcheck={false} enterkeyhint="search" />
        </label>
        <button class="plain" disabled={busy}>{x.find}</button>
      </form>
      {social && social.asked.length > 0 && (
        <section class="box">
          <h2>{x.asked}</h2>
          <ul>{social.asked.map((who) => <WhoRow key={who.username} who={who} onOpen={() => see(who.username)} />)}</ul>
        </section>
      )}
      <button type="button" class="plain wide" onClick={back}>{x.back}</button>
    </main>
  );
}

function PlayerPage({ accounts, account, username, x, t, language, back, open }: Common & { username: string }) {
  const [player, setPlayer] = useState<Profile | null>(null);
  const [ending, setEnding] = useState(false);
  const { busy, problem, run } = useTry(x);
  useEffect(() => void run(async () => setPlayer(await accounts.player(username))), []);
  const act = (what: "ask" | "accept" | "decline" | "remove") => run(async () => {
    const { relation } = await account.act(() => accounts.friend(what, username));
    setPlayer((p) => p && { ...p, relation });
  });
  if (!player) {
    return (
      <main class="message">
        {problem ? <p role="alert">{problem}</p> : <p role="status">{t.oneMoment}</p>}
        <button type="button" class="plain" onClick={back}>{x.back}</button>
      </main>
    );
  }
  const { relation } = player;
  return (
    <main class="learn account">
      <Head who={player} since={player.since} x={x} language={language} />
      <Problem text={problem} />
      {!account.me && !account.loading ? (
        <>
          <p class="lesson-text">{x.signInFirst}</p>
          <button type="button" class="main wide" onClick={() => open({ at: "signIn" })}>{x.signIn}</button>
        </>
      ) : relation === "none" ? (
        <button type="button" class="main wide" disabled={busy} onClick={() => act("ask")}>{x.ask}</button>
      ) : relation === "asksYou" ? (
        <div class="pair">
          <button type="button" class="plain" disabled={busy} onClick={() => act("decline")}>{x.decline}</button>
          <button type="button" class="main" disabled={busy} onClick={() => act("accept")}>{x.accept}</button>
        </div>
      ) : relation === "asked" ? (
        <>
          <p class="notice" role="status">{x.waiting}</p>
          <button type="button" class="plain wide" disabled={busy} onClick={() => act("remove")}>{x.takeBack}</button>
        </>
      ) : null}
      <Ratings ratings={player.ratings} t={t} language={language} />
      <Results stats={player.stats} x={x} t={t} language={language} />
      {(relation === "friend" || relation === "me") && <button type="button" class="plain wide" onClick={() => open({ at: "games", username: player.username, name: player.name })}>{relation === "me" ? x.games : x.gamesOf(player.name)}</button>}
      {relation === "friend" && <button type="button" class="link" onClick={() => setEnding(true)}>{x.unfriend}</button>}
      <button type="button" class="plain wide" onClick={back}>{x.back}</button>
      {ending && (
        <Ask title={x.unfriendSure(player.name)}>
          <button type="button" class="plain" onClick={() => { setEnding(false); void act("remove"); }}>{x.unfriend}</button>
          <button type="button" class="main" autofocus onClick={() => setEnding(false)}>{x.cancel}</button>
        </Ask>
      )}
    </main>
  );
}

function Games({ accounts, account, username, name, x, t, language, back }: Common & { username: string; name: string }) {
  const [games, setGames] = useState<PastGame[] | null>(null);
  const { problem, run } = useTry(x);
  useEffect(() => void run(async () => setGames(await accounts.history(username))), []);
  const mine = account.me?.username === username;
  const known = new Set(games?.map((g) => g.id));
  const here = mine && games ? finishedGames().filter((g) => !known.has(g.id)) : [];
  return (
    <main class="learn account past">
      <h1>{mine ? x.games : x.gamesOf(name)}</h1>
      <Problem text={problem} />
      {!games && !problem && <p role="status">{t.oneMoment}</p>}
      {games && (games.length > 0 ? <GameList games={games.map((g) => fromServer(g, x))} t={t} language={language} /> : <p>{x.noStats}</p>)}
      {here.length > 0 && (
        <>
          <h2>{x.onlyHere}</h2>
          <p class="note">{x.onlyHereNote}</p>
          <GameList games={here} t={t} language={language} />
        </>
      )}
      <button type="button" class="plain wide" onClick={back}>{x.back}</button>
    </main>
  );
}

function Privacy({ x, back }: { x: AccountWords; back: () => void }) {
  return (
    <main class="learn account privacy">
      <h1>{x.privacy}</h1>
      {x.privacyPage.map(([title, lines]) => (
        <section key={title} class="box">
          <h2>{title}</h2>
          {lines.map((line) => <p key={line}>{line}</p>)}
        </section>
      ))}
      <p>{CONTACT ? x.contact(CONTACT) : x.contactMissing}</p>
      <button type="button" class="plain wide" onClick={back}>{x.back}</button>
    </main>
  );
}
