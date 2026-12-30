import { useEffect, useState } from "preact/hooks";
import type { AccountWords } from "./account-words.ts";
import type { Me, Social } from "./accounts.ts";
import { PersonFace, PortraitFace } from "./Portrait.tsx";
import type { Language, Strings } from "./strings.ts";
import { uiOf } from "./games.ts";
import { ratingText } from "./Ranked.tsx";
import { rankedWords } from "./ranked-words.ts";
import { type Invite, SIDES, type Screen } from "./table.ts";

type Words = ReturnType<ReturnType<typeof uiOf>["words"]>;

const NAME = "cards.name";
const lastName = () => {
  try {
    return localStorage.getItem(NAME) ?? "";
  } catch {
    return "";
  }
};

interface NameProps {
  t: Strings;
  x: AccountWords;
  /** Someone with an account plays under its name. */
  me: Me | null;
  onSignIn: () => void;
  title: string;
  note?: string | undefined;
  action: string;
  problem: string | null;
  busy: boolean;
  onName: (name: string) => void;
  onBack: () => void;
  /** More to choose before the table opens. */
  children?: preact.ComponentChildren;
}

/** Asks what the others should call you. */
export function NameScreen({ t, x, me, onSignIn, title, note, action, problem, busy, onName, onBack, children }: NameProps) {
  const [name, setName] = useState(lastName);
  const clean = me ? me.name : name.trim();
  return (
    <main class="learn friends">
      <h1>{title}</h1>
      {note && <p class="lesson-text">{note}</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!clean || busy) return;
          try {
            if (!me) localStorage.setItem(NAME, clean);
          } catch {}
          onName(clean);
        }}
      >
        {me ? (
          <p class="play-as">
            <PortraitFace face={me.face} />
            <span>{x.playAs} <b>{me.name}</b></span>
          </p>
        ) : (
          <label class="name-field">
            {t.yourName}
            <input value={name} onInput={(e) => setName(e.currentTarget.value)} maxLength={16} autocomplete="nickname" enterkeyhint="go" autofocus />
          </label>
        )}
        {children}
        {problem && <p class="problem" role="alert">{problem}</p>}
        <button class="main wide" disabled={!clean || busy}>{busy ? t.oneMoment : action}</button>
        <button type="button" class="plain wide" onClick={onBack}>{t.home}</button>
        {!me && <button type="button" class="link" onClick={onSignIn}>{x.signIn}</button>}
      </form>
    </main>
  );
}

interface JoinProps extends Pick<NameProps, "t" | "x" | "me" | "onSignIn"> {
  language: Language;
  look: () => Promise<Invite>;
  problem: string | null;
  busy: boolean;
  onName: (name: string) => void;
  onBack: () => void;
}

/** What a friend sees after opening the link. */
export function JoinScreen({ t, language, look, ...rest }: JoinProps) {
  const [invite, setInvite] = useState<Invite | "gone" | "failed" | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setInvite(null);
    look().then(setInvite, (e) => setInvite(e.code === "noTable" ? "gone" : "failed"));
  }, [attempt]);

  if (invite === null) return <main class="message"><p role="status">{t.oneMoment}</p></main>;
  if (typeof invite === "string") {
    return (
      <main class="message">
        <p>{invite === "gone" ? t.gone : t.openFailed}</p>
        {invite === "failed" && <button type="button" class="main" onClick={() => setAttempt(attempt + 1)}>{t.tryAgain}</button>}
        <button type="button" class="plain" onClick={rest.onBack}>{t.home}</button>
      </main>
    );
  }
  const r = rankedWords[language];
  const { invitedBy } = uiOf(invite.game).words(t, language);
  const title = invite.names.length > 0 ? invitedBy(t.list(invite.names)) : t.invited;
  if (invite.ranked && !rest.me) {
    return (
      <main class="learn friends">
        <h1>{title}</h1>
        <p class="lesson-text">{r.invited}</p>
        <p class="lesson-text">{r.needsAccount}</p>
        <button type="button" class="main wide" onClick={rest.onSignIn}>{rest.x.signIn}</button>
        <button type="button" class="plain wide" onClick={rest.onBack}>{t.home}</button>
      </main>
    );
  }
  const note = invite.ranked ? r.invited : invite.full ? (rest.me ? rest.x.fullNote : t.fullNote) : invite.started ? t.startedNote : undefined;
  return <NameScreen t={t} title={title} note={note} action={t.join} {...rest} />;
}

export const InviteButton = ({ link, words, t, class: style }: { link: string; words: Words; t: Strings; class: string }) => (
  <ShareButton link={link} title={words.title} text={words.share} label={t.inviteFriends} t={t} class={style} />
);

/** Hands a link to the phone's share sheet, or copies it where there is none. */
export function ShareButton({ link, title, text, label, t, class: style }: { link: string; title: string; text: string; label: string; t: Strings; class: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(timer);
  }, [copied]);
  const share = async () => {
    // On a computer, copying is quicker than the share window.
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ title, text, url: link });
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      prompt(t.copyThis, link);
    }
  };
  return <button type="button" class={style} onClick={share}><span role="status">{copied ? t.copied : label}</span></button>;
}

interface LobbyProps {
  screen: Screen<unknown>;
  link: string;
  words: Words;
  pretend: boolean;
  t: Strings;
  language: Language;
  x: AccountWords;
  /** Null for guests. */
  social: Social | null;
  onInvite: (username: string) => Promise<unknown>;
  onSit: (seat: number) => Promise<string | null>;
  onRemove: (seat: number) => Promise<string | null>;
  onStart: () => Promise<string | null>;
}

/** Friends gather here and choose who plays with whom. You are always at the bottom. */
export function Lobby({ screen, link, words, pretend, t, language, x, social, onInvite, onSit, onRemove, onStart }: LobbyProps) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const r = rankedWords[language];
  const ranked = !!screen.ranked;
  const { players, seat: mine, teams } = screen;
  const partners = new Set(teams).size < players.length;
  const me = players[mine]!;
  const iAmHost = me.kind === "person" && me.host;
  const host = players.find((p) => p.kind === "person" && p.host);
  const free = players.filter((p) => p.kind === "free").length;
  const act = async (what: () => Promise<string | null>) => {
    setBusy(true);
    const error = await what();
    setBusy(false);
    setProblem(error === "offline" || error === "failed" ? t.moveFailed : (ranked && error && r.start[error]) || null);
  };

  return (
    <main class="lobby">
      <h1>{players.length === 2 ? t.lobbyForTwo : partners ? t.lobbyTitle : t.lobbyAlone}</h1>
      {ranked && <p class="ranked-sign">{r.title}</p>}
      {partners && <p>{t.partnersNote}</p>}
      <div class="places">
        {SIDES[players.length]!.map((side, i) => {
          const seat = (mine + i) % players.length;
          const player = players[seat]!;
          const canSit = i > 0 && (player.kind === "free" || iAmHost);
          const content = player.kind === "person" ? (
            <>
              <PersonFace name={player.name} face={player.face} />
              <b>{player.name}</b>
              {player.rating && <small class="rating">{ratingText(player.rating)}</small>}
              {player.username && player.username !== player.name && <small>@{player.username}</small>}
              <small>{i === 0 ? t.you : !player.here ? t.away : canSit ? t.changePlaces : teams[seat] === teams[mine] ? t.partner : ""}</small>
            </>
          ) : (
            <>
              <b>{t.freeSeat}</b>
              <small>{t.sitHere}</small>
            </>
          );
          const style = `place ${side} ${player.kind} ${teams[seat] === teams[mine] ? "ours" : "theirs"}`;
          return (
            <div key={side} class={`spot ${side}`}>
              {canSit ? <button type="button" class={style} disabled={busy} onClick={() => act(() => onSit(seat))}>{content}</button> : <div class={style}>{content}</div>}
              {iAmHost && i > 0 && player.kind === "person" && (
                <button type="button" class="remove" aria-label={t.removeName(player.name)} disabled={busy} onClick={() => act(() => onRemove(seat))}>×</button>
              )}
            </div>
          );
        })}
      </div>
      <div class="lobby-foot">
        {problem && <p role="alert">{problem}</p>}
        {pretend && <p>{t.pretendNote}</p>}
        {free > 0 && !pretend && <InviteButton link={link} words={words} t={t} class={iAmHost && !ranked && free < players.length - 1 ? "plain wide" : "main wide"} />}
        {free > 0 && social && <InviteList friends={social.friends.filter((f) => !players.some((p) => p.kind === "person" && p.username === f.username))} x={x} onInvite={onInvite} />}
        <p>{screen.moveClock ? t.clockNote(t.seconds(screen.moveClock)) : t.noClockNote}</p>
        {iAmHost ? (
          <>
            <button type="button" class={(ranked ? free > 0 : free === players.length - 1 && !pretend) ? "plain wide" : "main wide"} disabled={busy || (ranked && free > 0)} onClick={() => act(onStart)}>{t.startGame}</button>
            {free > 0 && <p>{ranked ? r.needAll(free) : t.botsFill(free, t[screen.level])}</p>}
          </>
        ) : (
          <p role="status">{t.waitingFor(host?.kind === "person" ? host.name : "")}</p>
        )}
      </div>
    </main>
  );
}

/** Friends with an account see the invitation in the app, without a link. */
function InviteList({ friends, x, onInvite }: { friends: Social["friends"]; x: AccountWords; onInvite: (username: string) => Promise<unknown> }) {
  const [sent, setSent] = useState<Record<string, "busy" | "sent" | "failed">>({});
  if (friends.length === 0) return null;
  const invite = async (username: string) => {
    const mark = (how: "busy" | "sent" | "failed") => setSent((all) => ({ ...all, [username]: how }));
    mark("busy");
    await onInvite(username).then(() => mark("sent"), () => mark("failed"));
  };
  return (
    <section class="invite-list">
      <h2>{x.inviteTitle}</h2>
      <ul>
        {friends.map((f) => (
          <li key={f.username} class="who-row">
            <PortraitFace face={f.face} />
            <span><b>{f.name}</b><small>@{f.username}</small></span>
            <button type="button" class="plain" disabled={sent[f.username] === "busy" || sent[f.username] === "sent"} onClick={() => invite(f.username)}>
              <span role="status">{sent[f.username] === "sent" ? x.invited : x.invite}</span>
            </button>
          </li>
        ))}
      </ul>
      {Object.values(sent).includes("failed") ? <p role="alert">{x.failed}</p> : <p>{x.inviteNote}</p>}
    </section>
  );
}
