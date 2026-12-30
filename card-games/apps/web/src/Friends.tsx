import { useEffect, useState } from "preact/hooks";
import type { Strings } from "./strings.ts";
import type { Invite, Screen } from "./table.ts";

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
  title: string;
  note?: string | undefined;
  action: string;
  problem: string | null;
  busy: boolean;
  onName: (name: string) => void;
  onBack: () => void;
}

/** Asks what the others should call you. */
export function NameScreen({ t, title, note, action, problem, busy, onName, onBack }: NameProps) {
  const [name, setName] = useState(lastName);
  const clean = name.trim();
  return (
    <main class="learn friends">
      <h1>{title}</h1>
      {note && <p class="lesson-text">{note}</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!clean || busy) return;
          try {
            localStorage.setItem(NAME, clean);
          } catch {}
          onName(clean);
        }}
      >
        <label class="name-field">
          {t.yourName}
          <input value={name} onInput={(e) => setName(e.currentTarget.value)} maxLength={16} autocomplete="nickname" enterkeyhint="go" autofocus />
        </label>
        {problem && <p class="problem" role="alert">{problem}</p>}
        <button class="main wide" disabled={!clean || busy}>{busy ? t.oneMoment : action}</button>
        <button type="button" class="plain wide" onClick={onBack}>{t.home}</button>
      </form>
    </main>
  );
}

interface JoinProps {
  t: Strings;
  look: () => Promise<Invite>;
  problem: string | null;
  busy: boolean;
  onName: (name: string) => void;
  onBack: () => void;
}

/** What a friend sees after opening the link. */
export function JoinScreen({ t, look, ...rest }: JoinProps) {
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
  const note = invite.full ? t.fullNote : invite.started ? t.startedNote : undefined;
  return <NameScreen t={t} title={invite.names.length > 0 ? t.invitedBy(t.list(invite.names)) : t.invited} note={note} action={t.join} {...rest} />;
}

/** Hands the link to the phone's share sheet, or copies it where there is none. */
export function InviteButton({ link, t, class: style }: { link: string; t: Strings; class: string }) {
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
        await navigator.share({ title: t.game, text: t.shareText, url: link });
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
  return <button type="button" class={style} onClick={share}><span role="status">{copied ? t.copied : t.inviteFriends}</span></button>;
}

interface LobbyProps {
  screen: Screen<unknown>;
  link: string;
  pretend: boolean;
  t: Strings;
  onSit: (seat: number) => Promise<string | null>;
  onStart: () => Promise<string | null>;
}

/** Friends gather here and choose who plays with whom. You are always at the bottom. */
export function Lobby({ screen, link, pretend, t, onSit, onStart }: LobbyProps) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);
  const { players, seat: mine } = screen;
  const me = players[mine]!;
  const iAmHost = me.kind === "person" && me.host;
  const host = players.find((p) => p.kind === "person" && p.host);
  const free = players.filter((p) => p.kind === "free").length;
  const act = async (what: () => Promise<string | null>) => {
    setBusy(true);
    const error = await what();
    setBusy(false);
    setProblem(error === "offline" || error === "failed");
  };

  return (
    <main class="lobby">
      <h1>{t.lobbyTitle}</h1>
      <p>{t.partnersNote}</p>
      <div class="places">
        {(["me", "right", "top", "left"] as const).map((side, i) => {
          const seat = (mine + i) % players.length;
          const player = players[seat]!;
          const canSit = i > 0 && (player.kind === "free" || iAmHost);
          const content = player.kind === "person" ? (
            <>
              <b>{player.name}</b>
              <small>{i === 0 ? t.you : !player.here ? t.away : canSit ? t.changePlaces : side === "top" ? t.partner : ""}</small>
            </>
          ) : (
            <>
              <b>{t.freeSeat}</b>
              <small>{t.sitHere}</small>
            </>
          );
          const style = `place ${side} ${player.kind} ${i % 2 === 0 ? "ours" : "theirs"}`;
          return canSit ? (
            <button key={side} type="button" class={style} disabled={busy} onClick={() => act(() => onSit(seat))}>{content}</button>
          ) : (
            <div key={side} class={style}>{content}</div>
          );
        })}
      </div>
      <div class="lobby-foot">
        {problem && <p role="alert">{t.moveFailed}</p>}
        {pretend && <p>{t.pretendNote}</p>}
        {free > 0 && !pretend && <InviteButton link={link} t={t} class={iAmHost && free < 3 ? "plain wide" : "main wide"} />}
        {iAmHost ? (
          <>
            <button type="button" class={free === 3 && !pretend ? "plain wide" : "main wide"} disabled={busy} onClick={() => act(onStart)}>{t.startGame}</button>
            {free > 0 && <p>{t.botsFill(free, t[screen.level])}</p>}
          </>
        ) : (
          <p role="status">{t.waitingFor(host?.kind === "person" ? host.name : "")}</p>
        )}
      </div>
    </main>
  );
}
