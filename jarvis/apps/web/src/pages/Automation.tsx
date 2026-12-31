import { Play, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { Reminder, Routine, Settings } from "@shared";
import { api } from "../api";
import { useAlerts } from "../push";
import { jarvis, useJarvis, useResource } from "../store";
import { ago, cx, day, fromInput, Load, Page, time } from "../ui";
import { Add } from "./Records";

const DAYS = [[1, "Mon"], [2, "Tue"], [3, "Wed"], [4, "Thu"], [5, "Fri"], [6, "Sat"], [0, "Sun"]] as const;
const KINDS = { watch: "Watch a topic", custom: "Do something", briefing: "Briefing" } as const;
const HINT = { watch: "What should I watch? For example: new graphics card prices in Cyprus", custom: "What should I do? For example: review my open tasks and suggest what to drop", briefing: "What should the briefing cover?" } as const;
const onDays = (days: number[]) => days.length === 7 ? "Every day" : days.length === 5 && days.every((d) => d > 0 && d < 6) ? "Weekdays" : DAYS.filter(([d]) => days.includes(d)).map(([, n]) => n).join(", ");

function RoutineForm({ routine: r, done }: { routine?: Routine; done(): void }) {
  const [days, setDays] = useState(r?.days ?? [0, 1, 2, 3, 4, 5, 6]), [kind, setKind] = useState<Routine["kind"]>(r?.kind ?? "watch");
  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const fields = { name: f.name, prompt: f.prompt, time: f.time, days };
    if (await jarvis.attempt(r ? api(`/routines/${r.id}`, "PATCH", fields) : api("/routines", "POST", { ...fields, kind }))) done();
  };
  return <form className="detail panel-form" onSubmit={(e) => void save(e)}>
    <div className="fields">
      <label>Name<input name="name" required maxLength={80} defaultValue={r?.name} autoFocus /></label>
      {!r && <label>Kind<select value={kind} onChange={(e) => setKind(e.target.value as Routine["kind"])}>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>}
      <label>Time<input name="time" type="time" required defaultValue={r?.time ?? "09:00"} /></label>
    </div>
    <label>Instructions<textarea name="prompt" required minLength={3} maxLength={2000} rows={3} defaultValue={r?.prompt} placeholder={HINT[kind]} /></label>
    <div className="chips" role="group" aria-label="Days">{DAYS.map(([d, l]) => <button key={d} type="button" className={cx("chip", days.includes(d) && "on")} aria-pressed={days.includes(d)} onClick={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d])}>{l}</button>)}</div>
    <div className="row"><button className="primary" disabled={!days.length}>Save</button><button type="button" onClick={done}>Cancel</button></div>
  </form>;
}

function Routines() {
  const list = useResource<Routine[]>("/routines", "routines"), { status } = useJarvis();
  const [editing, setEditing] = useState<string | null>(null);
  const change = (r: Routine, patch: object) => void jarvis.attempt(api(`/routines/${r.id}`, "PATCH", patch));
  return <section className="agenda">
    <div className="page-head"><h2>Routines</h2><button className="primary" onClick={() => setEditing("new")}>New routine</button></div>
    <p className="muted">Things JARVIS does by itself and then tells you about. Anything that needs your approval still waits for it.</p>
    {status && !status.ai.configured && <p className="notice">Routines are skipped until JARVIS has a Claude key.</p>}
    {editing === "new" && <RoutineForm done={() => setEditing(null)} />}
    <Load of={list} empty="No routines yet.">{(all) => <ul className="list">{all.map((r) => <li key={r.id} className="stack">
      <div className={cx("line", !r.enabled && "dim")}>
        <input type="checkbox" checked={r.enabled} aria-label={`${r.name} is on`} onChange={(e) => change(r, { enabled: e.target.checked })} />
        <button className="fill" aria-expanded={editing === r.id} onClick={() => setEditing(editing === r.id ? null : r.id)}><strong>{r.name}</strong>
          <small>{onDays(r.days)} at {r.time}{r.enabled && r.nextAt ? ` · next ${day(r.nextAt)}` : ""}{r.lastRunAt ? ` · last run ${ago(r.lastRunAt)}: ${r.lastResult}` : ""}</small></button>
        {r.conversationId && <Link className="button" to={`/conversations?id=${r.conversationId}`}>Results</Link>}
        <button className="ghost" aria-label={`Run ${r.name} now`} title="Run now" disabled={r.lastResult === "running"} onClick={() => void jarvis.attempt(api(`/routines/${r.id}/run`, "POST"))}><Play /></button>
        <button className="ghost" aria-label={`Delete ${r.name}`} onClick={() => { if (confirm(`Delete "${r.name}"? This can't be undone.`)) void jarvis.attempt(api(`/routines/${r.id}`, "DELETE")); }}><Trash2 /></button>
      </div>
      {editing === r.id && <RoutineForm routine={r} done={() => setEditing(null)} />}
    </li>)}</ul>}</Load>
  </section>;
}

const DEVICE = {
  checking: "", unsupported: "This browser can't show alerts while JARVIS is closed.", blocked: "Notifications are blocked. Allow them for JARVIS in this device's settings, then come back.",
  install: "On iPhone and iPad, first add JARVIS to the Home Screen: in Safari tap Share, then Add to Home Screen. Open it from there and return here.",
  off: "Get alerts here even when JARVIS is closed.", on: "This device gets alerts even when JARVIS is closed.",
} as const;

function Alerts() {
  const p = useJarvis().user!.settings.proactive, { state, turnOn, turnOff } = useAlerts();
  const save = (proactive: Partial<Settings["proactive"]>) => void jarvis.saveSettings({ proactive });
  const toggle = (key: "email" | "events" | "deadlines" | "quiet", title: string, about: string) => <label className="setting"><div><strong>{title}</strong><small>{about}</small></div><input type="checkbox" checked={p[key]} onChange={(e) => save({ [key]: e.target.checked })} /></label>;
  const test = async () => { const r = await jarvis.attempt(api<{ sent: number }>("/push/test", "POST")); if (r) jarvis.alert(r.sent ? "Sent. It should appear in a moment." : "The alert could not be delivered. Turn alerts off and on again."); };
  return <section className="panel settings-list"><h2>Alerts</h2>
    <div className="setting"><div><strong>This device</strong><small>{DEVICE[state]}</small></div>{state === "off" ? <button className="primary" onClick={() => void turnOn()}>Turn on</button> : state === "on" && <div className="row"><button onClick={() => void test()}>Send a test</button><button onClick={() => void turnOff()}>Turn off</button></div>}</div>
    {toggle("email", "Important email", "New unread mail that Gmail marks as important, checked every ten minutes")}
    {toggle("events", "Upcoming events", "Before calendar events start")}
    {p.events && <label className="setting"><strong>Notice before events</strong><select value={p.eventLead} onChange={(e) => save({ eventLead: Number(e.target.value) })}>{[...new Set([5, 10, 15, 30, 60, 120, p.eventLead])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{m} minutes</option>)}</select></label>}
    {toggle("deadlines", "Deadlines", "A day before tasks and projects are due, or an hour before those added late")}
    {toggle("quiet", "Quiet hours", "Alerts wait until these end. Reminders you set for a time still come through.")}
    {p.quiet && <div className="setting"><strong>Quiet from</strong><div className="row"><input type="time" aria-label="Quiet from" value={p.quietFrom} onChange={(e) => e.target.value && save({ quietFrom: e.target.value })} /><span>to</span><input type="time" aria-label="Quiet until" value={p.quietTo} onChange={(e) => e.target.value && save({ quietTo: e.target.value })} /></div></div>}
  </section>;
}

function Reminders() {
  const list = useResource<Reminder[]>("/reminders", "reminders");
  return <section className="agenda"><h2>Reminders</h2>
    <Add label="Remind me" onAdd={(f) => api("/reminders", "POST", { text: f.text, dueAt: fromInput(f.at!) })}><input name="text" required maxLength={500} aria-label="Remind me to" placeholder="Remind me to…" /><input name="at" type="datetime-local" required aria-label="When" /></Add>
    <Load of={list} empty="No reminders set.">{(all) => <ul className="list">{all.map((r) => <li key={r.id} className={cx(r.status !== "pending" && "finished")}><div className="fill"><strong>{r.text}</strong><small>{day(r.dueAt)}, {time(r.dueAt)}{r.status !== "pending" && ` · ${r.status === "fired" ? "delivered" : "cancelled"}`}</small></div>{r.status === "pending" && <button onClick={() => void jarvis.attempt(api(`/reminders/${r.id}`, "DELETE"))}>Cancel</button>}</li>)}</ul>}</Load>
  </section>;
}

export const Automation = () => <Page title="Automation"><Routines /><Reminders /><Alerts /></Page>;
