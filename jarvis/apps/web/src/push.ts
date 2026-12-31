import { useEffect, useState } from "react";
import { api } from "./api";
import { jarvis } from "./store";

/** Whether this device shows alerts while JARVIS is closed. */
export type AlertState = "checking" | "unsupported" | "install" | "blocked" | "off" | "on";
const isApple = /iPhone|iPad/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
const installed = () => matchMedia("(display-mode: standalone)").matches;

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const base64Url = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

const save = (s: PushSubscription) => api("/push", "POST", { endpoint: s.endpoint, p256dh: base64Url(s.getKey("p256dh")!), auth: base64Url(s.getKey("auth")!) });
const current = async () => (await navigator.serviceWorker.ready).pushManager.getSubscription();

export async function startWorker() {
  if (!supported()) return;
  await navigator.serviceWorker.register("/sw.js");
  // Browsers replace subscriptions from time to time, and signing in again starts a new session: keep the server's copy right.
  const s = Notification.permission === "granted" && await current();
  if (s) await save(s);
}

export function useAlerts() {
  const [state, set] = useState<AlertState>("checking");
  const check = async () => {
    if (!supported()) return set(isApple && !installed() ? "install" : "unsupported");
    if (Notification.permission === "denied") return set("blocked");
    set(await current() ? "on" : "off");
  };
  useEffect(() => { void check(); }, []);
  const turnOn = () => jarvis.attempt((async () => {
    if (await Notification.requestPermission() !== "granted") return check();
    const { key } = await api<{ key: string }>("/push");
    const { pushManager } = await navigator.serviceWorker.ready;
    await save(await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }).catch(() => { throw new Error("This browser could not set up alerts. Check that it allows notifications."); }));
    void jarvis.refresh();
    return check();
  })());
  const turnOff = () => jarvis.attempt((async () => {
    const s = await current();
    if (s) { await api("/push", "DELETE", { endpoint: s.endpoint }); await s.unsubscribe(); }
    void jarvis.refresh();
    return check();
  })());
  return { state, turnOn, turnOff };
}
