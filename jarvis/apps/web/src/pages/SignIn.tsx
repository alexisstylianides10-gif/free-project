import { useState } from "react";
import { api } from "../api";
import { Orb } from "../Orb";
import { jarvis } from "../store";

function deviceName() {
  const ua = navigator.userAgent;
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac/.test(ua) ? "Mac" : "Linux";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "browser";
  return `${browser} on ${os}`;
}

export function SignIn() {
  const [creating, setCreating] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true); setError("");
    const fields = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    try {
      await api(creating ? "/auth/register" : "/auth/login", "POST", { ...fields, device: deviceName(), ...(creating ? { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } : {}) });
      await jarvis.boot();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  return <div className="signin">
    <Orb state={error ? "error" : busy ? "thinking" : "idle"} progress={0} />
    <form onSubmit={submit}>
      <h1>JARVIS</h1>
      {creating && <>
        <label>Setup code<input name="setupCode" type="password" required autoComplete="off" /><small>The SETUP_CODE set on your server</small></label>
        <label>Your name<input name="name" required maxLength={80} autoComplete="name" /></label>
      </>}
      <label>Email<input name="email" type="email" required autoComplete="username" /></label>
      <label>Password<input name="password" type="password" required minLength={creating ? 12 : 1} autoComplete={creating ? "new-password" : "current-password"} />{creating && <small>At least 12 characters</small>}</label>
      {error && <p className="error-text" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{creating ? "Create account" : "Sign in"}</button>
      <button type="button" className="link" onClick={() => { setCreating(!creating); setError(""); }}>{creating ? "I already have an account" : "First time here? Create your account"}</button>
    </form>
  </div>;
}
