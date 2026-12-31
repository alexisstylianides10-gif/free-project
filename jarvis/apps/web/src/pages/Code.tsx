import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { CodeChanges, CodeEvent, CodeJob, CodeJobDetail, Computer } from "@shared";
import { api } from "../api";
import { ApprovalCard, Prose } from "../Chat";
import { jarvis, useJarvis, useResource } from "../store";
import { ago, cx, Load, Page } from "../ui";

const base = (path: string) => path.split(/[\\/]/).at(-1)!;
const STATUS = { running: "Working", waiting: "Needs your OK", done: "Finished", failed: "Didn't finish", stopped: "Stopped" };
const busy = (j: CodeJob) => j.status === "running" || j.status === "waiting";
const form = (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>; };

function SetUp({ computers }: { computers: Computer[] }) {
  const known = computers.find((c) => c.online && c.abilities.code?.problem);
  return <section className="panel pairing"><h2>Set up coding</h2>
    <p>JARVIS codes with Claude Code on your own computer, signed in to your Claude account. The computer must be on while it works; you can be anywhere.</p>
    {known && <p className="notice">{known.name}: {known.abilities.code!.problem}.</p>}
    <ol className="how">
      <li>{computers.length ? <>On that computer, <a href="/jarvis-agent.exe" download>download the newest JARVIS agent</a> and open it. On a Mac, use the line under Devices, Pair a computer.</> : "Pair your computer on the Devices page."}</li>
      <li>In its window choose 7, Coding with Claude Code.</li>
      <li>Say yes to installing what is missing, and sign in to Claude when the browser opens. This needs a paid Claude plan or Console credit.</li>
      <li>Press Enter to accept the folder for new projects. Add folders you already work in, if you have any.</li>
    </ol>
  </section>;
}

function NewJob({ ready, made }: { ready: Computer[]; made(id: string): void }) {
  const [at, setAt] = useState(ready[0]!.name), [fresh, setFresh] = useState(true), [sending, setSending] = useState(false);
  const computer = ready.find((c) => c.name === at) ?? ready[0]!, projects = computer.abilities.code!.projects;
  const start = async (e: React.FormEvent<HTMLFormElement>) => {
    const f = form(e);
    setSending(true);
    const job = await jarvis.attempt(api<CodeJob>("/code", "POST", { computer: computer.name, project: f.project, fresh, task: f.task }));
    setSending(false);
    if (job) made(job.id);
  };
  return <form className="panel code-new" onSubmit={(e) => void start(e)}><h2>What should Claude build?</h2>
    <textarea name="task" required rows={5} maxLength={20_000} aria-label="Task" placeholder="A one-page website for my café in Nicosia, with a menu, opening hours and a map" />
    {ready.length > 1 && <label>Computer<select value={computer.name} onChange={(e) => setAt(e.target.value)}>{ready.map((c) => <option key={c.id}>{c.name}</option>)}</select></label>}
    <div className="segments" role="radiogroup" aria-label="Where">{([[true, "New project"], [false, "Existing project"]] as const).map(([v, l]) => <button type="button" key={l} role="radio" aria-checked={fresh === v} disabled={!v && !projects.length} onClick={() => setFresh(v)}>{l}</button>)}</div>
    {fresh ? <input key="new" name="project" required maxLength={60} aria-label="Project name" placeholder="Project name, like Café website" />
      : <select key="old" name="project" aria-label="Project">{projects.map((p) => <option key={p} value={p}>{base(p)}</option>)}</select>}
    <button className="primary" disabled={sending}>{sending ? "Starting…" : "Start"}</button>
  </form>;
}

function Cloud({ made }: { made(id: string): void }) {
  const [sending, setSending] = useState(false);
  const send = async (e: React.FormEvent<HTMLFormElement>) => {
    const f = form(e), el = e.currentTarget;
    setSending(true);
    const job = await jarvis.attempt(api<CodeJob>("/code/cloud", "POST", f));
    setSending(false);
    if (job) { el.reset(); made(job.id); }
  };
  return <form className="panel code-new" onSubmit={(e) => void send(e)}><h2>Write to a Claude session in the cloud</h2>
    <p className="muted">Leaves a message in a Claude Code session of yours, such as the one that builds JARVIS. The answer appears there, in the Claude app.</p>
    <input name="link" required aria-label="Session link" placeholder="https://claude.ai/code/session_…" />
    <textarea name="text" required rows={2} maxLength={20_000} aria-label="Message" placeholder="Message" />
    <button disabled={sending}>{sending ? "Sending…" : "Send"}</button>
  </form>;
}

function Entry({ e }: { e: CodeEvent }) {
  const { approvals } = useJarvis();
  if (e.kind === "user") return <div className="said">{e.text}</div>;
  if (e.kind === "text") return <Prose>{e.text}</Prose>;
  if (e.kind === "done") return null; // Claude's last words, which are already there
  if (e.kind === "tool") return <code className="did">{e.text}</code>;
  if (e.kind === "problem") return <details className="did"><summary>That step had a problem</summary><pre className="output">{e.text}</pre></details>;
  if (e.kind === "ask") { const a = e.approvalId ? approvals[e.approvalId] : undefined; return a ? <ApprovalCard approval={a} /> : <p className="muted">Asked you: {e.text}</p>; }
  return <p className={e.kind === "failed" ? "notice" : "muted"}>{e.text}</p>;
}

function Changes({ job }: { job: CodeJob }) {
  const [shown, show] = useState<CodeChanges>(), [loading, setLoading] = useState(false);
  useEffect(() => show(undefined), [job.updatedAt]);
  const load = async () => { setLoading(true); show(await jarvis.attempt(api<CodeChanges>(`/code/${job.id}/changes`)) ?? undefined); setLoading(false); };
  const undo = async () => { if (confirm("Take back the changes from the last message?") && await jarvis.attempt(api(`/code/${job.id}/undo`, "POST"))) show(undefined); };
  return <>
    <div className="row"><button disabled={loading} onClick={() => (shown ? show(undefined) : void load())}>{loading ? "Loading…" : shown ? "Hide changes" : "Show changes"}</button><button onClick={() => void undo()}>Undo last changes</button></div>
    {shown && <section className="changes">
      {shown.files.length ? <ul>{shown.files.map((f) => <li key={f}>{f}</li>)}</ul> : <p className="muted">The last message changed no files.</p>}
      {shown.patch && <pre className="output">{shown.patch.split("\n").map((l, i) => <span key={i} className={l.startsWith("+") ? "plus" : l.startsWith("-") ? "minus" : l.startsWith("@@") ? "at" : undefined}>{l}{"\n"}</span>)}</pre>}
      {shown.cut && <p className="muted">Too long to show in full.</p>}
    </section>}
  </>;
}

function Job({ id, back }: { id: string; back(): void }) {
  const job = useResource<CodeJobDetail>(`/code/${id}`, "code"), [sending, setSending] = useState(false);
  const end = useRef<HTMLDivElement>(null), count = job.data?.events.length;
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [count]);
  const more = async (e: React.FormEvent<HTMLFormElement>) => { const f = form(e), el = e.currentTarget; setSending(true); if (await jarvis.attempt(api(`/code/${id}`, "POST", f))) el.reset(); setSending(false); };
  const remove = async () => { if (confirm("Remove this from the list? The project's files stay.") && await jarvis.attempt(api(`/code/${id}`, "DELETE"))) back(); };
  return <><button className="link" onClick={back}>All jobs</button><Load of={job} empty="">{(j) => <section className="job">
    <header><div><h2>{j.kind === "cloud" ? j.title : base(j.project)}</h2><small className="muted">{j.kind === "cloud" ? <a href={j.project} target="_blank" rel="noreferrer noopener">Open the session to read its answers</a> : `${j.project} on ${j.computer}`}{j.cost > 0 && ` · about $${j.cost.toFixed(2)} by Claude's estimate`}</small></div>{j.kind === "local" && <span className={cx("tag", j.status)}>{STATUS[j.status]}</span>}</header>
    <div className="log">{j.events.map((e) => <Entry key={e.n} e={e} />)}{j.status === "running" && <span className="dots" aria-label="Working"><i /><i /><i /></span>}<div ref={end} /></div>
    {busy(j) ? <div className="row"><button className="danger" onClick={() => void jarvis.attempt(api(`/code/${id}/stop`, "POST"))}>Stop</button></div> : <>
      {j.kind === "local" && <Changes job={j} />}
      <form className="add" onSubmit={(e) => void more(e)}><input name="text" required maxLength={20_000} aria-label="Message to Claude" placeholder={j.kind === "cloud" ? "Write to this session" : "What next? Make the buttons bigger…"} /><button className="primary" disabled={sending}>{sending ? "Sending…" : "Send"}</button></form>
      <div className="row"><button onClick={() => void remove()}>Remove from list</button></div>
    </>}
  </section>}</Load></>;
}

export function Code() {
  const [params, setParams] = useSearchParams(), id = params.get("job"), { user } = useJarvis();
  const computers = useResource<Computer[]>("/computers", "computers"), jobs = useResource<CodeJob[]>("/code", "code");
  const go = (job: string | null) => setParams(job ? { job } : {});
  if (id) return <Page title="Code"><Job key={id} id={id} back={() => go(null)} /></Page>;
  const budget = user!.settings.codeBudget;
  return <Page title="Code">
    <p className="muted">Claude Code works in a project on your computer. It asks you before it installs, deletes or publishes anything, or leaves the project.</p>
    <Load of={computers} empty={<SetUp computers={[]} />}>{(all) => {
      const ready = all.filter((c) => c.online && c.abilities.code && !c.abilities.code.problem);
      return ready.length ? <><NewJob ready={ready} made={go} />
        <label className="setting"><div><strong>Limit for each message</strong><small>By Claude&rsquo;s own estimate. On a Claude plan this counts towards your plan&rsquo;s limits.</small></div><select value={budget} onChange={(e) => void jarvis.saveSettings({ codeBudget: Number(e.target.value) })}>{[...new Set([1, 2, 5, 10, 20, budget])].sort((a, b) => a - b).map((v) => <option key={v} value={v}>${v}</option>)}</select></label>
        <Cloud made={go} /></> : <SetUp computers={all} />;
    }}</Load>
    <section className="agenda"><h2>Jobs</h2><Load of={jobs} empty="No jobs yet.">{(all) => <ul className="list">{all.map((j) => <li key={j.id}><button className="fill" onClick={() => go(j.id)}><strong>{j.kind === "cloud" ? j.title : base(j.project)}</strong><span>{j.kind === "cloud" ? j.project : j.title}</span><small>{ago(j.updatedAt)}</small></button>{j.kind === "local" && <span className={cx("tag", j.status)}>{STATUS[j.status]}</span>}</li>)}</ul>}</Load></section>
  </Page>;
}
