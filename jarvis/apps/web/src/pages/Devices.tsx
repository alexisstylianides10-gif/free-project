import { useEffect, useState } from "react";
import type { Computer } from "@shared";
import { api } from "../api";
import { jarvis, useResource } from "../store";
import { ago, cx, day, Load, Page, time } from "../ui";

function Pairing({ done, count }: { done(): void; count: number }) {
  const [pairing, setPairing] = useState<{ code: string; expiresAt: number; before: number }>();
  const start = async () => { const r = await jarvis.attempt(api<{ code: string; expiresAt: number }>("/computers/pair", "POST")); if (r) setPairing({ ...r, before: count }); };
  useEffect(() => { void start(); }, []);
  if (pairing && count > pairing.before) return <section className="panel pairing"><h2>Paired</h2><p>Finish choosing folders and apps in the window on that computer.</p><button onClick={done}>Close</button></section>;
  return <section className="panel pairing"><h2>Pair a Windows computer</h2>
    <ol className="how">
      <li>On that computer, <a href="/jarvis-agent.exe" download>download the JARVIS agent</a> and open it. Windows will warn that it doesn't know the publisher: choose More info, then Run anyway.</li>
      <li>When it asks for the pairing code, type this:{pairing && <strong className="code">{pairing.code}</strong>}</li>
      <li>Choose which folders and apps JARVIS may use. Everything else stays out of its reach.</li>
    </ol>
    {pairing && <p className="muted">The code works once, until {time(pairing.expiresAt)}.</p>}
    <div className="row"><button onClick={() => void start()}>New code</button><button onClick={done}>Close</button></div>
  </section>;
}

function Computers() {
  const list = useResource<Computer[]>("/computers", "computers"), [pairing, setPairing] = useState(false);
  const show = (what: string, names?: string[]) => <p key={what}><span className="muted">{what}: </span>{names?.join(", ") || "none"}</p>;
  return <section className="agenda">
    <div className="page-head"><h2>Computers</h2>{!pairing && <button className="primary" onClick={() => setPairing(true)}>Pair a computer</button>}</div>
    <p className="muted">JARVIS can open apps and websites, find and read files, tidy folders and run your workflows on a paired computer. What it may use is set on the computer itself.</p>
    {pairing && <Pairing count={list.data?.length ?? 0} done={() => setPairing(false)} />}
    <Load of={list} empty="No computer is paired.">{(all) => <div className="cards">{all.map((c) => <section key={c.id} className="panel">
      <header><h2>{c.name}</h2><span className="tag"><span className={cx("dot", c.online && "ok")} />{c.online ? "Connected" : c.lastSeenAt ? `Last seen ${ago(c.lastSeenAt)}` : "Not connected"}</span></header>
      {show("Folders", c.abilities.folders)}{show("Apps", c.abilities.apps)}{show("Workflows", c.abilities.workflows)}
      <button className="danger" onClick={() => { if (confirm(`Disconnect "${c.name}" from JARVIS?`)) void jarvis.attempt(api(`/computers/${c.id}`, "DELETE")); }}>Remove</button>
    </section>)}</div>}</Load>
  </section>;
}

function Copy({ label, text }: { label: string; text: string }) {
  const [done, setDone] = useState(false);
  return <span className="copy"><code>{text}</code><button aria-label={`Copy ${label}`} onClick={() => void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(setDone, 2000, false); }, () => jarvis.alert("Copying was blocked. Select the text instead."))}>{done ? "Copied" : "Copy"}</button></span>;
}

function HeyJarvis() {
  const saved = useResource<{ createdAt: number; lastUsedAt: number | null } | null>("/ask/key"), [key, setKey] = useState<string>();
  const make = async () => { const r = await jarvis.attempt(api<{ key: string }>("/ask/key", "POST")); if (r) { setKey(r.key); saved.reload(); } };
  const remove = async () => { await jarvis.attempt(api("/ask/key", "DELETE")); setKey(undefined); saved.reload(); };
  return <section className="agenda"><h2>&ldquo;Hey Jarvis&rdquo; on iPhone</h2>
    <p className="muted">Your iPhone can listen for the words itself, without Siri. It needs iOS 18 or later.</p>
    <div className="cards">
      <section className="panel pairing"><h2>JARVIS opens and listens</h2>
        <ol className="how">
          <li>In Safari open JARVIS, tap Share, then Add to Home Screen. Open it from the Home Screen and sign in there.</li>
          <li>In that app go to Settings and turn on Listen when JARVIS opens.</li>
          <li>In the Shortcuts app tap +, and add the action Open Bookmark with JARVIS as the bookmark. If your iPhone doesn&rsquo;t offer it, use Open URLs with this address, which opens Safari with its own sign-in: <Copy label="address" text={`${location.origin}/?listen`} /></li>
          <li>Name the shortcut Jarvis.</li>
          <li>In the Settings app go to Accessibility, Vocal Shortcuts, Add Action. Choose the Jarvis shortcut, type Hey Jarvis, and say it three times.</li>
          <li>Say &ldquo;Hey Jarvis&rdquo; and allow the microphone.</li>
        </ol>
      </section>
      <section className="panel pairing"><h2>Or: answers aloud, nothing opens</h2>
        <ol className="how">
          <li>Make a key for the shortcut. It can only ask questions and give instructions. Anything that needs your approval still waits in JARVIS.
            {key ? <Copy label="key" text={`Bearer ${key}`} /> : <div className="row"><button onClick={() => void make()}>{saved.data ? "Replace the key" : "Make a key"}</button>{saved.data && <button onClick={() => void remove()}>Remove it</button>}</div>}
            {key && <small className="muted">Copy it now. It isn&rsquo;t shown again.</small>}{!key && saved.data && <small className="muted">{saved.data.lastUsedAt ? `Last used ${ago(saved.data.lastUsedAt)}` : "Not used yet"}</small>}</li>
          <li>In Shortcuts make a new shortcut with the action Dictate Text.</li>
          <li>Add Get Contents of URL with this address: <Copy label="request address" text={`${location.origin}/api/ask`} /> Under Show More set Method to POST. Add a header called Authorization with the key as its text. Under Request Body, JSON, add a text field called text, and choose Dictated Text as its value.</li>
          <li>Add Speak Text, which reads out Contents of URL.</li>
          <li>Give it a phrase under Vocal Shortcuts, in the same way.</li>
        </ol>
      </section>
    </div>
  </section>;
}

export function Devices() {
  const list = useResource<{ id: string; device: string; createdAt: number; lastSeenAt: number; current: boolean }[]>("/auth/sessions");
  return <Page title="Devices"><Computers /><HeyJarvis />
    <section className="agenda"><h2>Signed in</h2>
      <p className="muted">Conversations, memory and settings stay in step across all of these.</p>
      <Load of={list} empty="">{(all) => <ul className="list">{all.map((s) => <li key={s.id}><div className="fill"><strong>{s.device}</strong><small>{s.current ? "This device" : `Last used ${ago(s.lastSeenAt)}`} · signed in {day(s.createdAt)}</small></div>{!s.current && <button onClick={async () => { await jarvis.attempt(api(`/auth/sessions/${s.id}`, "DELETE")); list.reload(); }}>Sign out</button>}</li>)}</ul>}</Load>
    </section>
  </Page>;
}
