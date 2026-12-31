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

export function Devices() {
  const list = useResource<{ id: string; device: string; createdAt: number; lastSeenAt: number; current: boolean }[]>("/auth/sessions");
  return <Page title="Devices"><Computers />
    <section className="agenda"><h2>Signed in</h2>
      <p className="muted">Conversations, memory and settings stay in step across all of these.</p>
      <Load of={list} empty="">{(all) => <ul className="list">{all.map((s) => <li key={s.id}><div className="fill"><strong>{s.device}</strong><small>{s.current ? "This device" : `Last used ${ago(s.lastSeenAt)}`} · signed in {day(s.createdAt)}</small></div>{!s.current && <button onClick={async () => { await jarvis.attempt(api(`/auth/sessions/${s.id}`, "DELETE")); list.reload(); }}>Sign out</button>}</li>)}</ul>}</Load>
    </section>
  </Page>;
}
