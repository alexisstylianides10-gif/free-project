import { useEffect, useState, useSyncExternalStore } from "react";
import type { Approval, HubEvent, LiveEvent, Message, Notification, OrbState, Settings, Status, Step, User } from "@shared";
import { api, ApiError } from "./api";
import { Microphone, Narrator, Speaker, type MicMode } from "./voice";

type Resource = Extract<HubEvent, { type: "changed" }>["what"];
interface Live { runId: string; text: string; steps: Step[] }
interface State {
  user: User | null | undefined; // undefined while loading
  online: boolean;
  status: Status | null;
  conversationId: string | null;
  messages: Message[];
  approvals: Record<string, Approval>;
  /** Replies in progress, by conversation. */
  live: Record<string, Live>;
  sending: boolean;
  transcribing: boolean;
  mic: MicMode;
  hearing: boolean;
  speaking: boolean;
  alert: string | null;
  /** The user's words as they are being heard, in a live conversation. */
  heard: string;
  /** How long the last spoken answer took to begin, in milliseconds. */
  latency: number | null;
  /** Opened by "Hey Jarvis", but the browser wants a tap before it allows sound. */
  needsTap: boolean;
  notifications: Notification[];
  versions: Partial<Record<Resource, number>>;
}

class Jarvis {
  state: State = { user: undefined, online: true, status: null, conversationId: null, messages: [], approvals: {}, live: {}, sending: false, transcribing: false, mic: "off", hearing: false, speaking: false, alert: null, heard: "", latency: null, needsTap: false, notifications: [], versions: {} };
  private listeners = new Set<() => void>();
  private ws?: WebSocket;
  private retry = 0;
  private alertTimer = 0;
  private narrators = new Map<string, Narrator>();
  /** Conversation whose next server record should be read out, after a spoken "confirm". */
  private speakRecordFor: string | null = null;

  private _speaker?: Speaker;
  /** Created on first use, because browsers warn about audio opened before any interaction. */
  get speaker() { return this._speaker ??= new Speaker(() => this.state.user?.settings.speed ?? 1, () => this.set({ speaking: this._speaker!.speaking }), (m) => this.alert(m)); }
  readonly mic = new Microphone({
    change: () => this.set({ mic: this.mic.mode, hearing: this.mic.hearing }),
    speechStart: () => this.hush(),
    text: (text) => void this.send(text),
    error: (m) => this.alert(m),
    jarvisSpeaking: () => this.state.speaking,
    transcribing: (transcribing) => this.set({ transcribing }),
    live: {
      conversation: () => this.liveConversation(),
      event: (e) => this.live(e),
      sound: (pcm) => { if (this.asked) { this.set({ latency: Math.round(performance.now() - this.asked) }); this.asked = 0; } this.speaker.sound(pcm); },
    },
  });
  private asking = false; // whether the reply being waited for was asked for on this device
  private asked = 0; // when the user last finished speaking
  /** A conversation this device has named but not yet said anything in. */
  private draft: string | null = null;

  private liveConversation(): string {
    if (this.state.conversationId) return this.state.conversationId;
    this.draft = crypto.randomUUID();
    this.set({ conversationId: this.draft, messages: [] });
    return this.draft;
  }
  private live(e: LiveEvent) {
    switch (e.type) {
      case "hush": this.narrators.clear(); this._speaker?.stop(); break;
      case "heard": this.set({ heard: e.text }); break;
      case "said": this.asking = true; this.asked = performance.now(); this.set({ heard: e.text, sending: true, alert: null }); break;
      case "quiet": this.set({ heard: "" }); break;
      case "speak": this.asked = 0; this.speaker.device(e.text); break;
      case "error": this.set({ sending: false, heard: "" }); this.alert(e.message);
    }
  }

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  snapshot = () => this.state;
  private set(patch: Partial<State>) { this.state = { ...this.state, ...patch }; for (const fn of this.listeners) fn(); }

  alert = (message: string | null) => {
    clearTimeout(this.alertTimer);
    this.set({ alert: message });
    if (message) this.alertTimer = window.setTimeout(() => this.set({ alert: null }), 7000);
  };
  /** Runs an action from a button, showing any failure instead of losing it. */
  attempt = async <T,>(work: Promise<T>): Promise<T | undefined> => {
    try { return await work; } catch (e) { if (e instanceof ApiError && e.status === 401) this.set({ user: null }); this.alert((e as Error).message); return undefined; }
  };

  // ── Session ─────────────────────────────────────────────
  boot = async () => {
    try { this.set({ user: await api<User>("/auth/me") }); } catch (e) {
      if (e instanceof ApiError && e.status === 401) { this.set({ user: null }); return; }
      this.alert((e as Error).message);
      setTimeout(this.boot, 4000);
      return;
    }
    this.connect();
    void this.refresh();
    const last = localStorage.getItem("conversation");
    if (last) await this.open(last, true);
  };
  refresh = async () => {
    const [status, notifications, approvals] = await Promise.all([api<Status>("/status"), api<Notification[]>("/notifications"), api<Approval[]>("/approvals")]).catch(() => [null, null, null] as const);
    if (status) this.set({ status, notifications: notifications!, approvals: { ...this.state.approvals, ...Object.fromEntries(approvals!.map((a) => [a.id, a])) } });
  };
  signOut = async () => { await this.attempt(api("/auth/logout", "POST")); localStorage.removeItem("conversation"); location.assign("/"); };
  saveSettings = async (patch: Partial<Omit<Settings, "permissions" | "proactive">> & { permissions?: Partial<Settings["permissions"]>; proactive?: Partial<Settings["proactive"]> }) => {
    if (await this.attempt(api("/settings", "PATCH", patch))) this.set({ user: await api<User>("/auth/me") });
  };

  // ── Live connection ─────────────────────────────────────
  private connect() {
    const ws = this.ws = new WebSocket(`${location.origin.replace("http", "ws")}/api/ws`);
    let heartbeat = 0;
    ws.onopen = () => {
      const reconnected = this.retry > 0;
      this.retry = 0;
      this.set({ online: true });
      heartbeat = window.setInterval(() => ws.readyState === WebSocket.OPEN && ws.send("ping"), 30_000);
      if (reconnected) { this.set({ live: {} }); void this.refresh(); this.bumpAll(); if (this.state.conversationId) void this.open(this.state.conversationId, true); }
    };
    ws.onmessage = ({ data }) => { if (data !== "pong") this.receive(JSON.parse(data as string) as HubEvent); };
    ws.onclose = ({ code }) => {
      clearInterval(heartbeat);
      if (code === 4001) { this.set({ user: null }); return; }
      this.set({ online: false });
      setTimeout(() => this.connect(), Math.min(15_000, 500 * 2 ** this.retry++));
    };
  }
  private bumpAll() { for (const w of ["tasks", "projects", "memories", "reminders", "reports", "conversations", "routines", "computers"] as const) this.bump(w); }
  private bump(what: Resource) { this.set({ versions: { ...this.state.versions, [what]: (this.state.versions[what] ?? 0) + 1 } }); }

  private endLive(conversationId: string) {
    const { [conversationId]: run, ...live } = this.state.live;
    if (!run) return;
    this.narrators.get(run.runId)?.update(run.text, true);
    this.narrators.delete(run.runId);
    this.state = { ...this.state, live }; // shown by the update that follows
  }

  private receive(e: HubEvent) {
    const { live } = this.state;
    switch (e.type) {
      case "run.started": this.set({ sending: false, live: { ...live, [e.conversationId]: { runId: e.runId, text: "", steps: [] } } }); break;
      case "run.delta": {
        const run = live[e.conversationId] ?? { runId: e.runId, text: "", steps: [] };
        const text = run.text + e.text;
        this.set({ live: { ...live, [e.conversationId]: { ...run, text } } });
        this.narrators.get(e.runId)?.update(text, false);
        break;
      }
      case "run.step": this.set({ live: { ...live, [e.conversationId]: { runId: e.runId, text: live[e.conversationId]?.text ?? "", steps: e.steps } } }); break;
      case "run.finished": this.endLive(e.conversationId); this.set({}); break;
      case "message":
        // The saved reply replaces the live one in the same frame, so it never appears twice.
        if (e.message.role === "assistant" && e.message.kind !== "event") this.endLive(e.message.conversationId);
        if (e.message.conversationId === this.draft) { localStorage.setItem("conversation", this.draft); this.draft = null; }
        if (e.message.conversationId === this.state.conversationId) this.set({ heard: "", ...(e.message.role === "assistant" && { sending: false }) });
        if (e.message.conversationId === this.state.conversationId && !this.state.messages.some((m) => m.id === e.message.id)) this.set({ messages: [...this.state.messages, e.message] });
        if (e.message.role === "assistant" && e.message.conversationId === this.state.conversationId && this.asking) {
          this.asking = false;
          const action = e.message.meta.actions?.find((a) => a.type === "phone");
          if (action?.auto && /iPhone|iPad/.test(navigator.userAgent)) this.openOnPhone(action.url);
        }
        if (e.message.kind === "event" && this.speakRecordFor === e.message.conversationId) { this.speakRecordFor = null; this.narrate(e.message.content); }
        break;
      case "approval": this.set({ approvals: { ...this.state.approvals, [e.approval.id]: e.approval } }); break;
      case "notification":
        this.set({ notifications: [e.notification, ...this.state.notifications] });
        this.alert(`${e.notification.title}: ${e.notification.body.slice(0, 200)}`);
        if (this._speaker && !e.quiet) this.narrate(`${e.notification.title}. ${e.notification.body}`);
        break;
      case "changed":
        this.bump(e.what);
        if (e.what === "computers") void this.refresh();
        if (e.what === "settings") void this.refresh();
        if (e.what === "settings") void api<User>("/auth/me").then((user) => this.set({ user }), () => {});
    }
  }

  /** Leaves for another app once JARVIS has finished talking. If iOS refuses, the button in the conversation still works. */
  private openOnPhone(url: string) {
    const from = Date.now();
    let quiet = 0;
    const timer = setInterval(() => {
      quiet = this.state.speaking ? 0 : quiet + 1;
      if (quiet < 6 && Date.now() - from < 8000) return;
      clearInterval(timer);
      if (!document.hidden) location.href = url;
    }, 100);
  }

  // ── Conversation ────────────────────────────────────────
  open = async (id: string | null, quiet = false) => {
    if (id !== this.state.conversationId) this.set({ conversationId: id, messages: [] });
    this.draft = null;
    if (!id) { localStorage.removeItem("conversation"); if (this.mic.mode === "handsfree") this.mic.tell({ type: "conversation", id: this.liveConversation() }); return; }
    this.mic.tell({ type: "conversation", id });
    localStorage.setItem("conversation", id);
    try {
      const { messages, approvals } = await api<{ messages: Message[]; approvals: Approval[] }>(`/conversations/${id}`);
      if (this.state.conversationId !== id) return;
      if (!messages.length && quiet) { this.set({ conversationId: null }); localStorage.removeItem("conversation"); return; }
      this.set({ messages, approvals: { ...this.state.approvals, ...Object.fromEntries(approvals.map((a) => [a.id, a])) } });
    } catch (e) { if (!quiet) this.alert((e as Error).message); }
  };

  send = async (text: string) => {
    this.hush();
    const wantsVoice = this.state.user?.settings.speakReplies;
    if (wantsVoice) this.speaker.unlock();
    this.speakRecordFor = wantsVoice ? this.state.conversationId : null;
    this.asking = true;
    this.set({ sending: true, alert: null });
    const before = this.state.conversationId === this.draft ? null : this.state.conversationId;
    this.draft = null;
    const sent = await this.attempt(api<{ conversationId: string; runId: string }>("/chat", "POST", { text, conversationId: before ?? undefined }));
    this.set({ sending: false });
    if (!sent) return false;
    if (sent.runId) this.speakRecordFor = null;
    if (sent.conversationId !== before && (this.state.conversationId === before || !before)) void this.open(sent.conversationId);
    if (sent.runId && wantsVoice) {
      // Only the device that asked reads the reply aloud. Catch up on anything that streamed in already.
      const narrator = new Narrator(this.speaker);
      const run = this.state.live[sent.conversationId];
      this.narrators.set(sent.runId, narrator);
      if (run?.runId === sent.runId) narrator.update(run.text, false);
      else {
        const { messages } = await api<{ messages: Message[] }>(`/conversations/${sent.conversationId}`).catch(() => ({ messages: [] as Message[] }));
        const last = messages.at(-1);
        // Finished before we could follow it live. If it finished meanwhile, run.finished has already dealt with it.
        if (last?.role === "assistant" && this.narrators.delete(sent.runId)) narrator.update(last.content, true);
      }
    }
    return true;
  };
  private narrate(text: string) { if (this.state.user?.settings.speakReplies) new Narrator(this.speaker).update(text, true); }

  /** Silences JARVIS without cancelling the work. */
  hush = () => { this.narrators.clear(); this.mic.tell({ type: "hush" }); if (this._speaker?.speaking) this._speaker.stop(); };
  /** Silences JARVIS and cancels the reply in progress. */
  stop = async () => {
    this.hush();
    const id = this.state.conversationId;
    if (id && this.state.live[id]) await this.attempt(api(`/conversations/${id}/stop`, "POST"));
  };
  listen = (mode: Exclude<MicMode, "off">) => { if (this.state.user?.settings.speakReplies) this.speaker.unlock(); if (mode !== "handsfree") this.hush(); void this.mic.start(mode); };

  /** Opened by voice: start listening without waiting for a tap, if the browser lets us. */
  wake = async () => {
    await this.mic.start("handsfree");
    if (this.mic.mode === "off") return;
    this.speaker.unlock();
    await new Promise((r) => setTimeout(r, 600));
    this.set({ needsTap: this.mic.blocked || this.speaker.context.state === "suspended" });
  };
  /** Left the screen: a phone cuts the microphone off anyway, and nobody expects to be heard. */
  rest = () => { this.mic.close(); this.set({ needsTap: false }); };
  tapped = () => { this.mic.unlock(); this.speaker.unlock(); this.set({ needsTap: false }); };

  decide = async (id: string, approve: boolean) => {
    const r = await this.attempt(api<{ ok: boolean; reply: string }>(`/approvals/${id}`, "POST", { approve }));
    if (r && !r.ok) this.alert(r.reply);
  };
  readNotifications = async () => { await this.attempt(api("/notifications/read", "POST")); this.set({ notifications: this.state.notifications.map((n) => ({ ...n, readAt: n.readAt ?? Date.now() })) }); };

  /** 0–1 loudness for the orb: the microphone while listening, JARVIS's voice while speaking. */
  loudness(into: Uint8Array<ArrayBuffer>): number {
    if (this.state.speaking && this._speaker) {
      this._speaker.analyser.getByteTimeDomainData(into);
      let peak = 0;
      for (const v of into) peak = Math.max(peak, Math.abs(v - 128) / 128);
      return peak;
    }
    into.fill(128);
    return this.mic.level;
  }
}

export const jarvis = new Jarvis();
export const useJarvis = () => useSyncExternalStore(jarvis.subscribe, jarvis.snapshot);

export function orbState(s: State): OrbState {
  const run = s.conversationId ? s.live[s.conversationId] : undefined;
  if (!s.online) return "error";
  if (s.hearing || (s.mic !== "off" && s.mic !== "handsfree")) return "listening";
  if (s.speaking) return "speaking";
  if (run?.steps.some((x) => x.status === "running")) return "executing";
  if (run || s.sending || s.transcribing) return "thinking";
  if (s.messages.at(-1)?.kind === "error") return "error";
  return s.mic === "handsfree" ? "listening" : "idle";
}

/** Loads data and reloads it whenever any device changes it. */
export function useResource<T>(path: string | null, what?: Resource) {
  const version = useJarvis().versions[what ?? "settings"] ?? 0;
  const [state, set] = useState<{ data?: T; error?: string; loading: boolean; path: string | null }>({ loading: true, path });
  const [nonce, reload] = useState(0);
  useEffect(() => {
    if (!path) return;
    let current = true;
    set((s) => (s.path === path ? { ...s, loading: true } : { loading: true, path }));
    api<T>(path).then((data) => current && set({ data, loading: false, path }), (e: Error) => current && set({ error: e.message, loading: false, path }));
    return () => { current = false; };
  }, [path, what ? version : 0, nonce]);
  return { ...state, reload: () => reload((n) => n + 1) };
}
