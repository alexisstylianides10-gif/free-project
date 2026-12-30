import { Mail, Paperclip, Phone, Search } from "lucide-react";
import { useDeferredValue, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { CalendarEvent, Contact, EmailSummary } from "@shared";
import { jarvis, useJarvis, useResource } from "../store";
import { ago, cx, day, Load, NeedsGoogle, Page, time } from "../ui";

/** Hands a request to JARVIS in a new conversation and shows it. */
function useAsk() {
  const go = useNavigate();
  return async (text: string) => { await jarvis.open(null); go("/"); await jarvis.send(text); };
}
/** Waits for a pause in typing before searching. */
function useSettled(value: string) {
  const [v, set] = useState(value);
  useEffect(() => { const t = setTimeout(() => set(value), 400); return () => clearTimeout(t); }, [value]);
  return useDeferredValue(v);
}
const SearchBox = ({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) =>
  <label className="search"><Search /><input type="search" value={value} aria-label={label} placeholder={label} onChange={(e) => onChange(e.target.value)} /></label>;
const sender = (from: string) => from.replace(/\s*<.*>/, "").replace(/"/g, "") || from;

export function Emails() {
  const [query, setQuery] = useState(""), [open, setOpen] = useState<string | null>(null);
  const q = useSettled(query), ask = useAsk();
  const ready = useJarvis().status?.google.services.includes("gmail");
  const list = useResource<{ unreadInInbox: number; emails: EmailSummary[] }>(ready ? `/emails?q=${encodeURIComponent(q)}` : null);
  const thread = useResource<{ subject: string; messages: { from: string; to: string; date: string; body: string; truncated: boolean; attachments: string[] }[] }>(open ? `/emails/${open}` : null);
  return <Page title="Emails" actions={ready && <><button onClick={() => void ask("Summarise my unread emails and tell me which ones matter.")}>Summarise unread</button><button onClick={() => void ask("Which emails am I yet to answer this week? Suggest follow-ups.")}>Find unanswered</button></>}>
    <NeedsGoogle service="gmail">
      <SearchBox value={query} onChange={setQuery} label="Search mail, e.g. from:anna has:attachment" />
      <div className="columns">
        <Load of={list} empty="">{(d) => d.emails.length ? <ul className="list">{d.emails.map((e) => <li key={e.messageId} className={cx(e.threadId === open && "active", e.unread && "unread")}><button className="fill" onClick={() => setOpen(e.threadId)}>
          <span className="split-line"><strong>{sender(e.from)}</strong><small>{ago(e.date)}</small></span><span>{e.subject}</span><small>{e.attachments.length > 0 && <Paperclip />}{e.snippet}</small></button></li>)}</ul> : <p className="empty">No mail matches.</p>}</Load>
        <section className="panel reader">{!open ? <p className="empty">Choose an email to read it.</p> : <Load of={thread} empty="">{(t) => <>
          <header><h2>{t.subject}</h2><button onClick={() => void ask(`Draft a reply to the latest email "${t.subject}" from ${sender(t.messages.at(-1)!.from)} (thread ${open}).`)}>Draft a reply</button></header>
          {t.messages.map((m, i) => <article key={i}><p className="split-line"><strong>{sender(m.from)}</strong><small>{day(m.date)}, {time(m.date)}</small></p><pre>{m.body || "(no text)"}</pre>{m.truncated && <p className="muted">Shortened. Open Gmail to read the rest.</p>}{m.attachments.map((a) => <span className="tag" key={a}><Paperclip />{a}</span>)}</article>)}</>}</Load>}</section>
      </div>
    </NeedsGoogle>
  </Page>;
}

export function Calendar() {
  const ready = useJarvis().status?.google.services.includes("calendar");
  const [days, setDays] = useState(14), ask = useAsk();
  const list = useResource<CalendarEvent[]>(ready ? `/events?days=${days}` : null);
  return <Page title="Calendar" actions={ready && <><button onClick={() => void ask("What does tomorrow look like?")}>Brief me on tomorrow</button><select aria-label="Range" value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={7}>7 days</option><option value={14}>14 days</option><option value={60}>60 days</option></select></>}>
    <NeedsGoogle service="calendar">
      <Load of={list} empty="Nothing scheduled.">{(events) => [...Map.groupBy(events, (e) => day(e.start))].map(([d, group]) => <section key={d} className="agenda"><h2>{d}</h2><ul className="list">{group.map((e) => <li key={e.id}>
        <span className="when">{e.allDay ? "All day" : `${time(e.start)} – ${time(e.end)}`}</span><div className="fill"><strong>{e.title}</strong>{e.location && <small>{e.location}</small>}{e.attendees.length > 0 && <small>With {e.attendees.join(", ")}</small>}{e.conflictsWith.length > 0 && <small className="late">Clashes with {e.conflictsWith.join(", ")}</small>}</div></li>)}</ul></section>)}</Load>
    </NeedsGoogle>
  </Page>;
}

export function Contacts() {
  const ready = useJarvis().status?.google.services.includes("contacts");
  const [query, setQuery] = useState(""), q = useSettled(query);
  const list = useResource<Contact[]>(ready ? `/contacts?q=${encodeURIComponent(q)}` : null);
  return <Page title="Contacts"><NeedsGoogle service="contacts">
    <SearchBox value={query} onChange={setQuery} label="Search contacts" />
    <Load of={list} empty="No one matches.">{(all) => <ul className="list">{all.map((c, i) => <li key={i}><div className="fill"><strong>{c.name}</strong><small>{[...c.phones, ...c.emails].join(" · ")}</small></div>
      {c.phones[0] && <a className="button" href={`tel:${c.phones[0].replace(/[^\d+]/g, "")}`} aria-label={`Call ${c.name}`}><Phone /></a>}{c.emails[0] && <a className="button" href={`mailto:${c.emails[0]}`} aria-label={`Email ${c.name}`}><Mail /></a>}</li>)}</ul>}</Load>
  </NeedsGoogle></Page>;
}
