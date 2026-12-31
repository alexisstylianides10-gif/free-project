import { Link } from "react-router-dom";
import type { CalendarEvent, Task } from "@shared";
import { ApprovalCard, Composer, HandsFree, Transcript } from "../Chat";
import { Orb } from "../Orb";
import { jarvis, orbState, useJarvis, useResource } from "../store";
import { ago, cx, day, Load, time } from "../ui";

const SAYS = { idle: "At your service", listening: "Listening", thinking: "Thinking", speaking: "Speaking", executing: "Working on it", error: "Something needs attention" };
const COMMANDS = ["Summarise my day", "Check my emails", "What's happening tomorrow?"];

export function Home() {
  const s = useJarvis();
  const state = orbState(s);
  const run = s.conversationId ? s.live[s.conversationId] : undefined;
  const settled = run?.steps.filter((x) => x.status !== "running").length ?? 0;
  const talking = s.messages.length > 0 || Boolean(run) || s.sending;
  const pending = Object.values(s.approvals).filter((a) => a.status === "pending" && a.expiresAt > Date.now() && a.conversationId !== s.conversationId);
  const tasks = useResource<Task[]>("/tasks", "tasks");
  const events = useResource<CalendarEvent[]>(s.status?.google.services.includes("calendar") ? "/events?days=2" : null);
  const activity = useResource<{ action: string; outcome: string; createdAt: number }[]>("/activity", "conversations");
  const hour = Number(time(Date.now()).slice(0, 2));
  return <div className="home">
    <section className={cx("stage", talking && "talking")}>
      <div className="presence">
        <Orb state={state} progress={run?.steps.length ? settled / run.steps.length : 0} />
        <p className={cx("state", state)} role="status">{!s.online ? "Offline, reconnecting" : state === "error" ? SAYS.error : run?.steps.find((x) => x.status === "running")?.label ?? SAYS[state]}</p>
      </div>
      {talking ? <Transcript /> : <div className="greeting">
        <h1>Good {hour < 5 ? "evening" : hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening"}, {s.user!.settings.addressAs || s.user!.name.split(" ")[0]}.</h1>
        {s.status && !s.status.ai.configured && <p className="notice">JARVIS has no Claude key yet, so it can't reply. <Link to="/settings">See what's needed</Link></p>}
      </div>}
      <div className="dock">
        <div className="chips">
          <HandsFree />
          {talking ? <button className="chip" onClick={() => void jarvis.open(null)}>New conversation</button> : COMMANDS.map((c) => <button key={c} className="chip" onClick={() => void jarvis.send(c)}>{c}</button>)}
        </div>
        <Composer />
      </div>
    </section>
    <aside className="side">
      {pending.length > 0 && <section className="panel"><h2>Needs your approval</h2>{pending.map((a) => <ApprovalCard key={a.id} approval={a} />)}</section>}
      <section className="panel"><h2><Link to="/calendar">Coming up</Link></h2>
        {s.status && !s.status.google.services.includes("calendar") ? <p className="muted"><Link to="/settings">Connect Google</Link> to see your calendar.</p>
          : <Load of={events} empty="Nothing in the next two days.">{(list) => <ul className="lines">{list.slice(0, 5).map((e) => <li key={e.id}><span className="when">{e.allDay ? day(e.start) : `${day(e.start).split(" ")[0]} ${time(e.start)}`}</span><span>{e.title}{e.conflictsWith.length > 0 && <em> clashes with {e.conflictsWith.join(", ")}</em>}</span></li>)}</ul>}</Load>}
      </section>
      <section className="panel"><h2><Link to="/tasks">Active tasks</Link></h2>
        <Load of={{ ...tasks, data: tasks.data?.filter((t) => t.status !== "done") }} empty="All clear. Tell JARVIS to add one.">{(list) => <ul className="lines">{list.slice(0, 6).map((t) => <li key={t.id}><span className={cx("dot", t.priority)} title={`${t.priority} priority`} /><span>{t.title}</span>{t.dueAt && <span className={cx("when", t.dueAt < Date.now() && "late")}>{day(t.dueAt)}</span>}</li>)}</ul>}</Load>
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
      <section className="panel"><h2>Recent activity</h2>
        <Load of={activity} empty="Nothing yet.">{(list) => <ul className="lines">{list.slice(0, 5).map((a, i) => <li key={i}><span className={cx("dot", a.outcome === "ok" ? "ok" : a.outcome === "failed" ? "bad" : "")} /><span>{a.action.replace(/[._]/g, " ")}</span><span className="when">{ago(a.createdAt)}</span></li>)}</ul>}</Load>
      </section>
    </aside>
  </div>;
}
