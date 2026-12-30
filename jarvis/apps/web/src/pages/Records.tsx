import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { MEMORY_CATEGORIES, PRIORITIES, TASK_STATUSES, type Memory, type Project, type Reminder, type Report, type Task, type TaskEvent } from "@shared";
import { api } from "../api";
import { Prose } from "../Chat";
import { jarvis, useResource } from "../store";
import { ago, cx, day, fromInput, Load, Page, time, toInput } from "../ui";

const words = (s: string) => s[0]!.toUpperCase() + s.slice(1).replace("_", " ");
const remove = (path: string, what: string) => { if (confirm(`Delete ${what}? This can't be undone.`)) void jarvis.attempt(api(path, "DELETE")); };
const Options = ({ of }: { of: readonly string[] }) => of.map((o) => <option key={o} value={o}>{words(o)}</option>);

/** Inline "add one" form. Clears itself once saved. */
function Add({ onAdd, children, label = "Add" }: { onAdd: (f: Record<string, string>) => Promise<unknown>; children: React.ReactNode; label?: string }) {
  return <form className="add" onSubmit={async (e) => { e.preventDefault(); const form = e.currentTarget; if (await jarvis.attempt(onAdd(Object.fromEntries(new FormData(form)) as Record<string, string>))) form.reset(); }}>{children}<button className="primary"><Plus />{label}</button></form>;
}

function TaskDetail({ task: t, projects }: { task: Task; projects: Project[] }) {
  const history = useResource<TaskEvent[]>(`/tasks/${t.id}/history`, "tasks");
  const save = (patch: object) => void jarvis.attempt(api(`/tasks/${t.id}`, "PATCH", patch));
  return <div className="detail">
    <label>Title<input defaultValue={t.title} maxLength={300} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== t.title) save({ title: v }); }} /></label>
    <label>Description<textarea defaultValue={t.description} rows={3} onBlur={(e) => e.target.value !== t.description && save({ description: e.target.value })} /></label>
    <div className="fields">
      <label>Priority<select value={t.priority} onChange={(e) => save({ priority: e.target.value })}><Options of={PRIORITIES} /></select></label>
      <label>Due<input type="datetime-local" defaultValue={toInput(t.dueAt)} onBlur={(e) => fromInput(e.target.value) !== t.dueAt && toInput(t.dueAt) !== e.target.value && save({ dueAt: fromInput(e.target.value) })} /></label>
      <label>Project<select value={t.projectId ?? ""} onChange={(e) => save({ projectId: e.target.value || null })}><option value="">None</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    </div>
    <h3>History</h3>
    <Load of={history} empty="">{(h) => <ul className="lines">{h.map((e, i) => <li key={i}><span>{e.note}</span><span className="when">{e.actor === "jarvis" ? "JARVIS" : "You"}, {ago(e.createdAt)}</span></li>)}</ul>}</Load>
    <button className="danger" onClick={() => remove(`/tasks/${t.id}`, `"${t.title}"`)}><Trash2 />Delete task</button>
  </div>;
}

export function Tasks() {
  const [filter, setFilter] = useState<string>("open"), [open, setOpen] = useState<string | null>(null);
  const tasks = useResource<Task[]>("/tasks", "tasks"), projects = useResource<Project[]>("/projects", "projects").data ?? [];
  const shown = tasks.data?.filter((t) => filter === "all" || (filter === "open" ? t.status !== "done" : t.status === filter));
  return <Page title="Tasks" actions={<select aria-label="Show" value={filter} onChange={(e) => setFilter(e.target.value)}><option value="open">Open</option><option value="all">All</option><Options of={TASK_STATUSES} /></select>}>
    <Add onAdd={(f) => api("/tasks", "POST", { title: f.title, dueAt: fromInput(f.due!) })}><input name="title" required maxLength={300} aria-label="New task" placeholder="New task" /><input name="due" type="datetime-local" aria-label="Due" /></Add>
    <Load of={{ ...tasks, data: shown }} empty="Nothing here.">{(list) => <ul className="list">{list.map((t) => <li key={t.id} className={cx("stack", t.status === "done" && "finished")}><div className="line">
      <input type="checkbox" checked={t.status === "done"} aria-label={`Mark ${t.title} done`} onChange={(e) => void jarvis.attempt(api(`/tasks/${t.id}`, "PATCH", { status: e.target.checked ? "done" : "todo" }))} />
      <button className="fill" aria-expanded={open === t.id} onClick={() => setOpen(open === t.id ? null : t.id)}><strong>{t.title}</strong><small>{[t.projectName, t.priority !== "normal" && `${words(t.priority)} priority`].filter(Boolean).join(" · ")}</small></button>
      {t.dueAt && <span className={cx("when", t.status !== "done" && t.dueAt < Date.now() && "late")}>{day(t.dueAt)}</span>}
      <select aria-label={`Status of ${t.title}`} value={t.status} onChange={(e) => void jarvis.attempt(api(`/tasks/${t.id}`, "PATCH", { status: e.target.value }))}><Options of={TASK_STATUSES} /></select></div>
      {open === t.id && <TaskDetail task={t} projects={projects} />}</li>)}</ul>}</Load>
  </Page>;
}

export function Projects() {
  const projects = useResource<Project[]>("/projects", "projects"), tasks = useResource<Task[]>("/tasks", "tasks").data ?? [];
  return <Page title="Projects">
    <Add onAdd={(f) => api("/projects", "POST", f)}><input name="name" required maxLength={120} aria-label="New project" placeholder="New project" /><input name="description" maxLength={2000} aria-label="Description" placeholder="What is it for?" /></Add>
    <Load of={projects} empty="No projects yet.">{(list) => <div className="cards">{list.map((p) => { const mine = tasks.filter((t) => t.projectId === p.id), done = mine.filter((t) => t.status === "done").length; return <section key={p.id} className="panel">
      <header><h2>{p.name}</h2><select aria-label={`Status of ${p.name}`} value={p.status} onChange={(e) => void jarvis.attempt(api(`/projects/${p.id}`, "PATCH", { status: e.target.value }))}><Options of={["active", "paused", "done"]} /></select></header>
      {p.description && <p>{p.description}</p>}
      {mine.length > 0 ? <><progress value={done} max={mine.length} /><p className="muted">{done} of {mine.length} tasks done</p></> : <p className="muted">No tasks yet</p>}
      <button className="danger" onClick={() => remove(`/projects/${p.id}`, `"${p.name}" (its tasks are kept)`)}><Trash2 />Delete</button></section>; })}</div>}</Load>
  </Page>;
}

export function Research() {
  const reports = useResource<Report[]>("/reports", "reports");
  const [open, setOpen] = useState<string | null>(null);
  const report = reports.data?.find((r) => r.id === open);
  return <Page title="Research" actions={report && <button onClick={() => setOpen(null)}>All reports</button>}>
    {report ? <article className="panel report"><h2>{report.title}</h2><p className="muted">{day(report.createdAt)}</p><Prose>{report.content}</Prose>
      {report.sources.length > 0 && <><h3>Sources</h3><ol className="sources">{report.sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer noopener">{s.title || s.url}</a></li>)}</ol></>}</article>
      : <Load of={reports} empty={'Ask for something like "Research ski resorts in Bulgaria and save a report", and it will be kept here with its sources.'}>{(list) => <ul className="list">{list.map((r) => <li key={r.id}><button className="fill" onClick={() => setOpen(r.id)}><strong>{r.title}</strong><small>{day(r.createdAt)} · {r.sources.length} sources</small></button><button className="ghost" aria-label={`Delete ${r.title}`} onClick={() => remove(`/reports/${r.id}`, `"${r.title}"`)}><Trash2 /></button></li>)}</ul>}</Load>}
  </Page>;
}

export function Reminders() {
  const list = useResource<Reminder[]>("/reminders", "reminders");
  return <Page title="Automation">
    <p className="muted">Reminders appear in JARVIS on any device where it is open, or the next time you open it. Phone alerts and scheduled briefings are not built yet.</p>
    <Add label="Remind me" onAdd={(f) => api("/reminders", "POST", { text: f.text, dueAt: fromInput(f.at!) })}><input name="text" required maxLength={500} aria-label="Remind me to" placeholder="Remind me to…" /><input name="at" type="datetime-local" required aria-label="When" /></Add>
    <Load of={list} empty="No reminders set.">{(all) => <ul className="list">{all.map((r) => <li key={r.id} className={cx(r.status !== "pending" && "finished")}><div className="fill"><strong>{r.text}</strong><small>{day(r.dueAt)}, {time(r.dueAt)}{r.status !== "pending" && ` · ${r.status === "fired" ? "delivered" : "cancelled"}`}</small></div>{r.status === "pending" && <button onClick={() => void jarvis.attempt(api(`/reminders/${r.id}`, "DELETE"))}>Cancel</button>}</li>)}</ul>}</Load>
  </Page>;
}

export function Memories() {
  const list = useResource<Memory[]>("/memories", "memories");
  const [editing, setEditing] = useState<string | null>(null);
  return <Page title="Memory">
    <p className="muted">What JARVIS knows about you. Preferences and system notes apply to every conversation; the rest is recalled when relevant.</p>
    <Add onAdd={(f) => api("/memories", "POST", f)}><input name="content" required minLength={3} maxLength={1000} aria-label="New memory" placeholder="Something JARVIS should remember" /><select name="category" aria-label="Category"><Options of={MEMORY_CATEGORIES} /></select></Add>
    <Load of={list} empty="Nothing remembered yet.">{(all) => MEMORY_CATEGORIES.map((c) => { const mine = all.filter((m) => m.category === c); return mine.length > 0 && <section key={c} className="agenda"><h2>{words(c)}</h2><ul className="list">{mine.map((m) => <li key={m.id}>{editing === m.id
      ? <form className="add fill" onSubmit={async (e) => { e.preventDefault(); if (await jarvis.attempt(api(`/memories/${m.id}`, "PUT", { ...Object.fromEntries(new FormData(e.currentTarget)), category: m.category }))) setEditing(null); }}><input name="content" defaultValue={m.content} autoFocus required minLength={3} maxLength={1000} aria-label="Memory" /><button className="primary">Save</button><button type="button" onClick={() => setEditing(null)}>Cancel</button></form>
      : <><button className="fill" title="Edit" onClick={() => setEditing(m.id)}><span>{m.content}</span><small>{m.source === "jarvis" ? "Learned in conversation" : "Added by you"}, {ago(m.updatedAt)}</small></button><button className="ghost" aria-label={`Forget: ${m.content}`} onClick={() => remove(`/memories/${m.id}`, "this memory")}><Trash2 /></button></>}</li>)}</ul></section>; })}</Load>
  </Page>;
}

export function Devices() {
  const list = useResource<{ id: string; device: string; createdAt: number; lastSeenAt: number; current: boolean }[]>("/auth/sessions");
  return <Page title="Devices">
    <p className="muted">Everywhere you're signed in. Conversations, memory and settings stay in step across all of them.</p>
    <Load of={list} empty="">{(all) => <ul className="list">{all.map((s) => <li key={s.id}><div className="fill"><strong>{s.device}</strong><small>{s.current ? "This device" : `Last used ${ago(s.lastSeenAt)}`} · signed in {day(s.createdAt)}</small></div>{!s.current && <button onClick={async () => { await jarvis.attempt(api(`/auth/sessions/${s.id}`, "DELETE")); list.reload(); }}>Sign out</button>}</li>)}</ul>}</Load>
  </Page>;
}
