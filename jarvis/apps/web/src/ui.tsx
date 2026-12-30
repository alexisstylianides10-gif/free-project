import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useJarvis } from "./store";

export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");
const tz = () => ({ timeZone: zone });
let zone: string | undefined;
export const setZone = (z?: string) => { zone = z; };
export const day = (t: number | string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", ...tz() }).format(new Date(t));
export const time = (t: number | string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", ...tz() }).format(new Date(t));
export function ago(t: number | string) {
  const s = (Date.now() - new Date(t).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return day(t);
}

export function Page({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return <div className="page"><header className="page-head"><h1>{title}</h1>{actions && <div className="row">{actions}</div>}</header>{children}</div>;
}
export function Load<T>({ of, empty, children }: { of: { data?: T; error?: string; loading: boolean }; empty: ReactNode; children: (data: T) => ReactNode }) {
  if (of.error) return <p className="empty error-text">{of.error}</p>;
  if (of.data === undefined) return <div className="skeleton" aria-label="Loading"><i /><i /><i /></div>;
  if (Array.isArray(of.data) && !of.data.length) return <div className="empty">{empty}</div>;
  return <>{children(of.data)}</>;
}
/** Shown on pages that need Google when it is not connected. */
export function NeedsGoogle({ service, children }: { service: "gmail" | "calendar" | "contacts"; children: ReactNode }) {
  const { status } = useJarvis();
  if (!status) return null;
  if (status.google.services.includes(service)) return <>{children}</>;
  const { configured, expired, connected } = status.google;
  return <div className="empty">
    <p>{!configured ? "Google sign-in has not been set up on this server yet." : expired ? "Google access has expired." : connected ? "You connected Google without allowing this." : "Connect Google to use this page."}</p>
    <Link className="button" to="/settings">{configured ? (connected || expired ? "Reconnect Google" : "Connect Google") : "See what's needed"}</Link>
  </div>;
}
/** datetime-local value ↔ timestamp, in the browser's own zone. */
export const fromInput = (v: string) => (v ? new Date(v).getTime() : null);
export const toInput = (t: number | null) => { if (!t) return ""; const d = new Date(t); return new Date(t - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
