import { ArrowUp, Check, CircleAlert, ExternalLink, Hourglass, Loader2, Mic, Phone, Smartphone, Square, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import { useNavigate } from "react-router-dom";
import remarkGfm from "remark-gfm";
import type { Approval, ClientAction, Message, Step } from "@shared";
import { jarvis, useJarvis } from "./store";
import { cx, day, time } from "./ui";

/** Images are never rendered: loading one from message text could leak data to whoever wrote it. */
export const Prose = ({ children }: { children: string }) => (
  <div className="prose"><Markdown remarkPlugins={[remarkGfm]} components={{ img: ({ alt }) => <span>{alt}</span>, a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer noopener">{children}</a> }}>{children}</Markdown></div>
);

const ICON: Record<Step["status"], React.ReactNode> = { running: <Loader2 className="spin" />, done: <Check />, failed: <CircleAlert />, awaiting_approval: <Hourglass /> };
const STATUS: Record<Step["status"], string> = { running: "in progress", done: "done", failed: "failed", awaiting_approval: "waiting for you" };
const Steps = ({ steps }: { steps: Step[] }) => (
  <ul className="steps">{steps.map((s, i) => <li key={i} className={s.status}>{ICON[s.status]}{s.label}{s.status !== "done" && <span>, {STATUS[s.status]}</span>}</li>)}</ul>
);

export function ApprovalCard({ approval: a }: { approval: Approval }) {
  const [busy, setBusy] = useState(false);
  const decide = async (yes: boolean) => { setBusy(true); await jarvis.decide(a.id, yes); setBusy(false); };
  const status = a.status === "pending" && a.expiresAt < Date.now() ? "expired" : a.status;
  return <section className={cx("approval", status)} aria-label={a.title}>
    <h3>{a.title}</h3>
    <dl>{a.details.map((d) => <div key={d.label}><dt>{d.label}</dt><dd>{d.value}</dd></div>)}</dl>
    {status === "pending"
      ? <div className="row"><button className="primary" disabled={busy} onClick={() => decide(true)}>Approve</button><button disabled={busy} onClick={() => decide(false)}>Decline</button></div>
      : <p className="muted">{{ executing: "Working on it…", done: "Approved and done", failed: a.result ?? "Failed", rejected: "Declined", expired: "Expired without a decision" }[status]}</p>}
  </section>;
}

function Action({ action }: { action: ClientAction }) {
  const go = useNavigate();
  return action.type === "call"
    ? <a className="button primary" href={`tel:${action.number}`}><Phone />Call {action.name}</a>
    : action.type === "phone"
    ? <a className="button primary" href={action.url}><Smartphone />{action.label}{!/iPhone|iPad/.test(navigator.userAgent) && <small>on your iPhone</small>}</a>
    : action.type === "link"
      ? <a className="button" href={action.url} target="_blank" rel="noreferrer noopener" title={action.url}><ExternalLink />{action.label}<small>{new URL(action.url).hostname}</small></a>
      : <button onClick={() => void go(action.path)}>Open {action.label}</button>;
}

function Bubble({ m }: { m: Message }) {
  const { approvals } = useJarvis();
  const { steps, citations, approvalIds, actions, stopped, routine, output } = m.meta;
  if (routine) return <p className="muted scheduled">Scheduled: {routine}, {day(m.createdAt)} {time(m.createdAt)}</p>;
  if (m.role === "user") return <div className="said">{m.content}</div>;
  if (m.kind !== "text") return <div className={cx("record", m.kind)}>{m.kind === "error" ? <CircleAlert /> : <Check />}<span>{m.content}{output && <pre className="output">{output}</pre>}{actions?.map((a, i) => <Action key={i} action={a} />)}</span></div>;
  return <article className="reply">
    {steps && <Steps steps={steps} />}
    {m.content && <Prose>{m.content}</Prose>}
    {stopped && <p className="muted">Stopped</p>}
    {approvalIds?.map((id) => approvals[id] && <ApprovalCard key={id} approval={approvals[id]} />)}
    {actions && <div className="row">{actions.map((a, i) => <Action key={i} action={a} />)}</div>}
    {citations && <ol className="sources" aria-label="Sources">{citations.map((c) => <li key={c.url}><a href={c.url} target="_blank" rel="noreferrer noopener">{c.title || new URL(c.url).hostname}</a></li>)}</ol>}
  </article>;
}

export function Transcript() {
  const { messages, live, conversationId, sending, heard } = useJarvis();
  const run = conversationId ? live[conversationId] : undefined;
  const end = useRef<HTMLDivElement>(null), stick = useRef(true);
  const onScroll = (e: React.UIEvent<HTMLDivElement>) => { const t = e.currentTarget; stick.current = t.scrollHeight - t.scrollTop - t.clientHeight < 80; };
  useEffect(() => { stick.current = true; }, [conversationId]);
  useEffect(() => { if (stick.current) end.current?.scrollIntoView({ block: "end" }); }, [messages, run?.text, run?.steps, heard]);
  return <div className="transcript" onScroll={onScroll} role="log" aria-label="Conversation">
    {messages.map((m) => <Bubble key={m.id} m={m} />)}
    {heard && <div className="said hearing">{heard}</div>}
    {(run || sending) && <article className="reply live">
      {run?.steps.length ? <Steps steps={run.steps} /> : null}
      {run?.text ? <Prose>{run.text}</Prose> : !run?.steps.length && <span className="dots" aria-label="Thinking"><i /><i /><i /></span>}
    </article>}
    <div ref={end} />
  </div>;
}

export function Composer({ autoFocus }: { autoFocus?: boolean }) {
  const { live, conversationId, mic, hearing, speaking, transcribing } = useJarvis();
  const [text, setText] = useState("");
  const field = useRef<HTMLTextAreaElement>(null), pressed = useRef(0);
  const busy = Boolean(conversationId && live[conversationId]) || speaking;
  useEffect(() => { const f = field.current; if (f) { f.style.height = "auto"; f.style.height = `${Math.min(f.scrollHeight, 180)}px`; } }, [text]);
  const send = async () => {
    const t = text.trim();
    if (!t) return;
    setText("");
    if (!(await jarvis.send(t))) setText((now) => now || t); // give the words back if they were not delivered
  };
  // A tap opens a live conversation. Holding works as push-to-talk.
  const down = (e: React.PointerEvent) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); if (mic !== "off") { jarvis.mic.finish(); if (jarvis.mic.mode !== "off") jarvis.mic.close(); pressed.current = 0; } else { pressed.current = Date.now(); jarvis.listen("hold"); } };
  const up = () => { if (!pressed.current) return; if (Date.now() - pressed.current > 350) jarvis.mic.finish(); else jarvis.listen("handsfree"); pressed.current = 0; };
  const label = mic === "off" ? "Talk to JARVIS. Hold to push to talk." : "Stop listening";
  return <form className="composer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
    <button type="button" className={cx("mic", mic !== "off" && "on")} aria-label={label} title={label} onPointerDown={down} onPointerUp={up} onPointerCancel={up}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (mic === "off") jarvis.listen("handsfree"); else jarvis.mic.close(); } }}><Mic /></button>
    <textarea ref={field} rows={1} value={text} autoFocus={autoFocus} aria-label="Message JARVIS" placeholder={transcribing ? "One moment…" : hearing ? "Listening…" : mic !== "off" ? "Go ahead, I'm listening" : "Ask JARVIS anything"}
      onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} />
    {busy && !text.trim()
      ? <button type="button" className="send stop" aria-label="Stop" title="Stop" onClick={() => void jarvis.stop()}><Square /></button>
      : <button className="send" aria-label="Send" title="Send" disabled={!text.trim()}><ArrowUp /></button>}
  </form>;
}

/** Starts and ends a live conversation. */
export const Talk = () => {
  const { mic } = useJarvis();
  const on = mic === "handsfree";
  return <button className={cx("chip", on && "on")} aria-pressed={on} title="Just talk. Interrupt whenever you like, and say goodbye to hang up." onClick={() => (on ? jarvis.mic.close() : jarvis.listen("handsfree"))}>{on ? <X /> : <Mic />}{on ? "End conversation" : "Start talking"}</button>;
};
