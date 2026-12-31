import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AREAS, VOICE_ABOUT, VOICES, type Area, type Level, type Voice } from "@shared";
import { api } from "../api";
import { jarvis, useJarvis, useResource } from "../store";
import { ago, cx, Load, Page } from "../ui";
import { chooseMic, chosenMic, listensOnOpen, Microphone, setListensOnOpen } from "../voice";

const LEVELS = ["Off", "Read", "Prepare", "Execute"];
const ABOUT: Record<Area, string> = { gmail: "Read mail, label it, write drafts, send", calendar: "See events, create and change them", contacts: "Look people up, prepare calls", tasks: "Tasks, projects and reminders", memory: "Recall, remember and forget", research: "Search the web, save reports", automation: "Set up and change routines", computer: "Use your paired computers, within what each one allows" };
const GOOGLE: Record<string, string> = { connected: "Google is connected.", partial: "Google is connected, but you left some permissions out.", declined: "Google was not connected.", failed: "Google did not complete the sign-in. Please try again.", invalid: "That sign-in link had expired. Please try again." };

/** Tries the whole path from microphone to words, without sending anything to JARVIS. */
function MicrophoneTest() {
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]), [picked, pick] = useState(chosenMic), [level, setLevel] = useState(0);
  const [state, setState] = useState("Checks that JARVIS can hear you"), [on, setOn] = useState(false);
  const mic = useRef<Microphone>(null);
  const list = () => navigator.mediaDevices?.enumerateDevices().then((all) => setMics(all.filter((d) => d.kind === "audioinput" && d.deviceId && d.deviceId !== "default" && d.deviceId !== "communications")), () => {});
  useEffect(() => { void list(); return () => mic.current?.close(); }, []);
  useEffect(() => { if (!on) return; const t = setInterval(() => setLevel(mic.current?.level ?? 0), 80); return () => { clearInterval(t); setLevel(0); }; }, [on]);
  const test = async () => {
    jarvis.mic.close();
    jarvis.hush();
    mic.current ??= new Microphone({ change: () => setOn(mic.current!.mode !== "off"), speechStart: () => setState("I hear you. Pause when you're done."), text: (t) => setState(`I heard: "${t}"`), error: setState, jarvisSpeaking: () => false, transcribing: (busy) => busy && setState("Working out what you said…") });
    setState("Say something…");
    await mic.current.start("once");
    void list(); // names appear once the microphone is allowed
  };
  return <>
    <label className="setting"><div><strong>Microphone</strong><small>On this device</small></div><select value={mics.some((m) => m.deviceId === picked) ? picked : ""} onChange={(e) => { chooseMic(e.target.value); pick(e.target.value); mic.current?.close(); jarvis.mic.close(); }}><option value="">Chosen by the browser</option>{mics.map((m, i) => <option key={m.deviceId} value={m.deviceId}>{m.label || `Microphone ${i + 1}`}</option>)}</select></label>
    <div className="setting"><div><strong>Test the microphone</strong><small role="status">{state}</small>{on && <meter aria-label="Loudness" value={level} max={1} />}</div><button onClick={() => (on ? mic.current?.close() : void test())}>{on ? "Stop" : "Test"}</button></div>
  </>;
}

const SAMPLE = "Right, everything's running and nothing is on fire. What are we building today?";
/** Tapping a voice switches to it and lets it introduce itself. */
function VoicePicker({ voice }: { voice: Voice }) {
  const choose = (v: Voice) => { jarvis.speaker.unlock(); jarvis.hush(); jarvis.speaker.say(SAMPLE, v); if (v !== voice) void jarvis.saveSettings({ voice: v }); };
  return <section className="panel" id="voice"><h2>JARVIS's voice</h2><p className="muted">Tap one to hear it and use it. You can also just tell JARVIS: &ldquo;change your voice&rdquo; or &ldquo;talk faster&rdquo;.</p>
    <div className="voices" role="radiogroup" aria-label="Voice">{VOICES.map((v) => <button key={v} role="radio" aria-checked={v === voice} onClick={() => choose(v)}><strong>{v[0]!.toUpperCase() + v.slice(1)}</strong><small>{VOICE_ABOUT[v]}</small></button>)}</div>
  </section>;
}
export function Settings() {
  const { user, status } = useJarvis(), s = user!.settings;
  const [params, setParams] = useSearchParams();
  const activity = useResource<{ action: string; outcome: string; detail: string; createdAt: number }[]>("/activity");
  const models = useResource<string[]>(status?.ai.configured ? "/models" : null);
  const result = params.get("google");
  useEffect(() => { if (result) { jarvis.alert(GOOGLE[result] ?? null); setParams({}, { replace: true }); void jarvis.refresh(); } }, [result]);
  const connect = async () => { const r = await jarvis.attempt(api<{ url: string }>("/google/connect", "POST")); if (r) location.assign(r.url); };
  const claudeKey = async (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = e.currentTarget; if (await jarvis.attempt(api("/claude-key", "PUT", Object.fromEntries(new FormData(f))))) { f.reset(); jarvis.alert("Claude is connected. Say hello."); void jarvis.refresh(); } };
  const password = async (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = e.currentTarget; if (await jarvis.attempt(api("/auth/password", "POST", Object.fromEntries(new FormData(f))))) { f.reset(); jarvis.alert("Password changed. Other devices have been signed out."); } };
  const erase = async (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); const body = Object.fromEntries(new FormData(e.currentTarget)); if (confirm("Delete your account and everything JARVIS knows? This can't be undone.") && await jarvis.attempt(api("/auth/delete-account", "POST", body))) { localStorage.clear(); location.assign("/"); } };
  return <Page title="Settings" actions={<button onClick={() => void jarvis.signOut()}>Sign out</button>}><div className="settings">
    <VoicePicker voice={s.voice} />
    <section className="panel"><h2>Connections</h2>
      <div className="setting"><div><strong>Claude</strong><small>{status?.ai.configured ? "Connected." : "JARVIS can't think without a Claude key."} Make one in the <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer noopener">Claude Console</a>, and set a spending limit there.</small></div><span className={cx("dot", status?.ai.configured ? "ok" : "bad")} /></div>
      <form className="add" onSubmit={claudeKey}><input name="key" type="password" required autoComplete="off" aria-label="Claude key" placeholder={status?.ai.configured ? "Paste a new key to replace it" : "Paste your key: sk-ant-…"} /><button className={status?.ai.configured ? "" : "primary"}>Check and save</button></form>
      <div className="setting"><div><strong>Google</strong><small>{!status ? "" : !status.google.configured ? "Not configured. Add a Google OAuth client to the server (docs/SETUP.md, step 4)." : status.google.connected ? `${status.google.account}: ${status.google.services.join(", ") || "nothing granted"}` : status.google.expired ? "Access expired" : "Not connected"}</small></div>
        {status?.google.configured && <div className="row">{(status.google.connected || status.google.expired) && <button onClick={async () => { await jarvis.attempt(api("/google/disconnect", "POST")); void jarvis.refresh(); }}>Disconnect</button>}<button className={status.google.connected ? "" : "primary"} onClick={() => void connect()}>{status.google.connected || status.google.expired ? "Reconnect" : "Connect"}</button></div>}</div>
    </section>
    <section className="panel"><h2>Permissions</h2><p className="muted">The most JARVIS may do in each area. Even at Execute, sending, inviting, changing events, deleting, and moving or writing files always ask you first.</p>
      {AREAS.map((a) => <div className="setting" key={a}><div><strong>{a[0]!.toUpperCase() + a.slice(1)}</strong><small>{ABOUT[a]}</small></div><div className="segments" role="radiogroup" aria-label={`${a} permission`}>{LEVELS.map((l, i) => <button key={l} role="radio" aria-checked={s.permissions[a] === i} onClick={() => void jarvis.saveSettings({ permissions: { [a]: i as Level } })}>{l}</button>)}</div></div>)}
    </section>
    <section className="panel"><h2>Voice and manner</h2>
      <label className="setting"><strong>Speak replies aloud</strong><input type="checkbox" checked={s.speakReplies} onChange={(e) => { if (!e.target.checked) jarvis.hush(); void jarvis.saveSettings({ speakReplies: e.target.checked }); }} /></label>
      <label className="setting"><strong>Speed</strong><select value={s.speed} onChange={(e) => void jarvis.saveSettings({ speed: Number(e.target.value) })}>{[...new Set([0.9, 1, 1.15, 1.25, 1.35, 1.5, s.speed])].sort().map((v) => <option key={v} value={v}>{v}×</option>)}</select></label>
      <MicrophoneTest />
      <label className="setting"><div><strong>Listen when JARVIS opens</strong><small>On this device. Starts a conversation each time JARVIS comes up, and stops when you leave it.</small></div><input type="checkbox" defaultChecked={listensOnOpen()} onChange={(e) => setListensOnOpen(e.target.checked)} /></label>
      <label className="setting"><div><strong>Call me</strong><small>How JARVIS addresses you</small></div><input key={s.addressAs} defaultValue={s.addressAs} maxLength={40} placeholder={user!.name} onBlur={(e) => e.target.value !== s.addressAs && void jarvis.saveSettings({ addressAs: e.target.value })} /></label>
      <label className="setting"><strong>Time zone</strong><select value={s.timezone} onChange={(e) => void jarvis.saveSettings({ timezone: e.target.value })}>{[...new Set([s.timezone, "UTC", ...Intl.supportedValuesOf("timeZone")])].map((z) => <option key={z}>{z}</option>)}</select></label>
      <label className="setting"><div><strong>AI model when talking</strong><small>{models.error ?? "Haiku answers fastest, so live conversation uses it"}</small></div><select value={s.voiceModel} onChange={(e) => void jarvis.saveSettings({ voiceModel: e.target.value })}>{[...new Set([s.voiceModel, ...(models.data ?? [])])].map((m) => <option key={m}>{m}</option>)}</select></label>
      <label className="setting"><div><strong>AI model when typing</strong><small>{models.error ?? "Larger models reason better, cost more and answer slower"}</small></div><select value={s.model} onChange={(e) => void jarvis.saveSettings({ model: e.target.value })}>{[...new Set([s.model, ...(models.data ?? [])])].map((m) => <option key={m}>{m}</option>)}</select></label>
    </section>
    <section className="panel"><h2>Activity log</h2><p className="muted">Every action JARVIS took or was refused.</p>
      <Load of={activity} empty="Nothing yet.">{(list) => <ul className="lines scroll">{list.map((a, i) => <li key={i}><span className={cx("dot", a.outcome === "ok" ? "ok" : a.outcome === "failed" ? "bad" : "")} /><span>{a.action.replace(/[._]/g, " ")} <small>{a.outcome}{a.detail && `: ${a.detail}`}</small></span><span className="when">{ago(a.createdAt)}</span></li>)}</ul>}</Load>
    </section>
    <section className="panel"><h2>Account</h2>
      <div className="setting"><div><strong>{user!.name}</strong><small>{user!.email}</small></div><a className="button" href="/api/export" download>Export my data</a></div>
      <form className="add" onSubmit={password}><input name="current" type="password" required autoComplete="current-password" aria-label="Current password" placeholder="Current password" /><input name="next" type="password" required minLength={12} autoComplete="new-password" aria-label="New password" placeholder="New password" /><button>Change password</button></form>
      <form className="add" onSubmit={erase}><input name="password" type="password" required autoComplete="current-password" aria-label="Password to confirm deletion" placeholder="Password" /><button className="danger">Delete my account</button></form>
    </section>
  </div></Page>;
}
