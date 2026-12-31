import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { CalendarEvent, Task } from "@shared";
import { ApprovalCard, Composer, Talk, Transcript } from "../Chat";
import { Orb, type Mark } from "../Orb";
import { jarvis, orbState, useJarvis, useResource } from "../store";
import { ago, cx, day, Load, time } from "../ui";

const SAYS = { idle: "At your service", listening: "Listening", thinking: "Thinking", speaking: "Speaking", executing: "Working on it", error: "Something needs attention" };
const COMMANDS = ["Summarise my day", "Check my emails", "What's happening tomorrow?"];
/** How far through its day a moment is, in the user's time zone. */
const through = (t: number | string) => { const [h, m] = time(t).split(":").map(Number); return (h! * 60 + m!) / 1440; };
const within = (t: number) => { const min = Math.round((t - Date.now()) / 60_000); return min < 1 ? "now" : min < 60 ? `in ${min} min` : min < 1440 ? `in ${Math.floor(min / 60)} h ${min % 60} min` : day(t); };

/** The sound going in or out, drawn from the live signal. */
function Meter() {
  const bars = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const wave = new Uint8Array(new ArrayBuffer(256)), past = new Array<number>(24).fill(0);
    const timer = setInterval(() => {
      past.push(Math.min(1, jarvis.loudness(wave) * 1.6)); past.shift();
      if (bars.current) [...bars.current.children].forEach((b, i) => { (b as HTMLElement).style.scale = `1 ${Math.max(0.06, past[i]!)}`; });
    }, 60);
    return () => clearInterval(timer);
  }, []);
  return <div className="meter" ref={bars} aria-hidden>{Array.from({ length: 24 }, (_, i) => <i key={i} />)}</div>;
}

export function Home() {
  const s = useJarvis();
  const [now, tick] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => tick(Date.now()), 1000); return () => clearInterval(t); }, []);
  const state = orbState(s);
  const run = s.conversationId ? s.live[s.conversationId] : undefined;
  const settled = run?.steps.filter((x) => x.status !== "running").length ?? 0;
  const talking = s.messages.length > 0 || Boolean(run) || s.sending || Boolean(s.heard);
  const pending = Object.values(s.approvals).filter((a) => a.status === "pending" && a.expiresAt > Date.now() && (a.conversationId !== s.conversationId || a.tool === "code_permission"));
  const tasks = useResource<Task[]>("/tasks", "tasks");
  const events = useResource<CalendarEvent[]>(s.status?.google.services.includes("calendar") ? "/events?days=2" : null);
  const activity = useResource<{ action: string; outcome: string; createdAt: number }[]>("/activity", "conversations");
  const hour = Number(time(now).slice(0, 2)), date = day(now);
  const open = tasks.data?.filter((t) => t.status !== "done"), overdue = open?.filter((t) => t.dueAt && t.dueAt < now).length ?? 0;
  const timed = [...(events.data ?? []).filter((e) => !e.allDay).map((e) => ({ title: e.title, at: new Date(e.start).getTime() })), ...(open ?? []).filter((t) => t.dueAt).map((t) => ({ title: t.title, at: t.dueAt! }))].sort((a, b) => a.at - b.at);
  const next = timed.find((e) => e.at > now);
  const marks: Mark[] = timed.filter((e) => day(e.at) === date).map((e) => ({ at: through(e.at), soon: e.at > now && e.at - now < 3600_000 }));
  const conversing = s.mic === "handsfree";
  return <div className="home">
    <section className={cx("stage", talking && "talking")}>
      <div className="presence">
        <button className="core" aria-label={conversing ? "End the conversation" : "Tap to talk"} title={conversing ? "End the conversation" : "Tap to talk"} onClick={() => (conversing ? jarvis.mic.close() : jarvis.listen("handsfree"))}>
          <Orb state={state} progress={run?.steps.length ? settled / run.steps.length : 0} marks={marks} today={through(now)} />
        </button>
        <p className={cx("state", state)} role="status">{!s.online ? "Offline, reconnecting" : state === "error" ? SAYS.error : run?.steps.find((x) => x.status === "running")?.label ?? SAYS[state]}</p>
      </div>
      {talking ? <Transcript /> : <div className="greeting">
        <h1>Good {hour < 5 ? "evening" : hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening"}, {s.user!.settings.addressAs || s.user!.name.split(" ")[0]}.</h1>
        {s.status && !s.status.ai.configured && <p className="notice">JARVIS has no Claude key yet, so it can't reply. <Link to="/settings">See what's needed</Link></p>}
      </div>}
      <div className="dock">
        <div className="chips">
          <Talk />
          {talking ? <button className="chip" onClick={() => void jarvis.open(null)}>New conversation</button> : COMMANDS.map((c) => <button key={c} className="chip" onClick={() => void jarvis.send(c)}>{c}</button>)}
          <Link className="chip" to="/settings">Change voice</Link>
        </div>
        <Composer />
      </div>
    </section>
    <aside className="side left" aria-label="Status">
      <section className="panel now"><time>{time(now)}</time><span>{date}</span>
        <p>{next ? <>Next: {next.title} <b>{within(next.at)}</b></> : "Nothing scheduled ahead."}</p></section>
      <section className="panel"><h2>Voice</h2>
        <Meter />
        <dl className="readout"><div><dt>Microphone</dt><dd>{conversing ? "live" : s.mic === "off" ? "off" : "on"}</dd></div><div><dt>Last answer began in</dt><dd>{s.latency === null ? "–" : `${(s.latency / 1000).toFixed(1)} s`}</dd></div></dl>
      </section>
      <section className="panel"><h2><Link to="/settings">Systems</Link></h2>
        {s.status && <ul className="lines">
          <li><span className={cx("dot", s.online ? "ok" : "bad")} /><span>Live connection</span><span className="when">{s.online ? "online" : "offline"}</span></li>
          <li><span className={cx("dot", s.status.ai.configured ? "ok" : "bad")} /><span>AI</span><span className="when">{s.status.ai.configured ? s.status.ai.model : "no key"}</span></li>
          <li><span className={cx("dot", s.status.google.connected ? "ok" : s.status.google.expired ? "bad" : "")} /><span>Google</span><span className="when">{s.status.google.connected ? "connected" : s.status.google.expired ? "expired" : "not connected"}</span></li>
          <li><span className={cx("dot", s.status.database === "ok" ? "ok" : "bad")} /><span>Database</span><span className="when">{s.status.database === "ok" ? "working" : "error"}</span></li>
          {s.status.computers.map((c) => <li key={c.name}><span className={cx("dot", c.online && "ok")} /><span>{c.name}</span><span className="when">{c.online ? "connected" : "off"}</span></li>)}
          <li><span className={cx("dot", s.status.pushDevices > 0 && "ok")} /><span>Alerts</span><span className="when">{s.status.pushDevices ? `${s.status.pushDevices} device${s.status.pushDevices > 1 ? "s" : ""}` : "off"}</span></li>
        </ul>}
      </section>
    </aside>
    <aside className="side right" aria-label="Agenda">
      {pending.length > 0 && <section className="panel"><h2>Needs your approval</h2>{pending.map((a) => <ApprovalCard key={a.id} approval={a} />)}</section>}
      <section className="panel"><h2><Link to="/calendar">Coming up</Link></h2>
        {s.status && !s.status.google.services.includes("calendar") ? <p className="muted"><Link to="/settings">Connect Google</Link> to see your calendar.</p>
          : <Load of={events} empty="Nothing in the next two days.">{(list) => <ul className="lines">{list.slice(0, 5).map((e) => <li key={e.id}><span className="when">{e.allDay ? day(e.start) : `${day(e.start).split(" ")[0]} ${time(e.start)}`}</span><span>{e.title}{e.conflictsWith.length > 0 && <em> clashes with {e.conflictsWith.join(", ")}</em>}</span></li>)}</ul>}</Load>}
      </section>
      <section className="panel"><h2><Link to="/tasks">Active tasks</Link>{open && open.length > 0 && <span className={cx("count", overdue > 0 && "late")}>{overdue ? `${overdue} overdue` : open.length}</span>}</h2>
        <Load of={{ ...tasks, data: open }} empty="All clear. Tell JARVIS to add one.">{(list) => <ul className="lines">{list.slice(0, 6).map((t) => <li key={t.id}><span className={cx("dot", t.priority)} title={`${t.priority} priority`} /><span>{t.title}</span>{t.dueAt && <span className={cx("when", t.dueAt < Date.now() && "late")}>{day(t.dueAt)}</span>}</li>)}</ul>}</Load>
      </section>
      <section className="panel"><h2>Recent activity</h2>
        <Load of={activity} empty="Nothing yet.">{(list) => <ul className="lines">{list.slice(0, 5).map((a, i) => <li key={i}><span className={cx("dot", a.outcome === "ok" ? "ok" : a.outcome === "failed" ? "bad" : "")} /><span>{a.action.replace(/[._]/g, " ")}</span><span className="when">{ago(a.createdAt)}</span></li>)}</ul>}</Load>
      </section>
    </aside>
  </div>;
}
