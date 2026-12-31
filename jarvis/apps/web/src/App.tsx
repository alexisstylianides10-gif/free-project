import { Bell, BookOpen, Brain, CalendarDays, CheckSquare, Clock, CodeXml, FolderKanban, House, Mail, Menu, MessagesSquare, MonitorSmartphone, Settings as Cog, Users, WifiOff, X } from "lucide-react";
import { listensOnOpen } from "./voice";
import { useEffect, useState } from "react";
import { NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { Automation } from "./pages/Automation";
import { Code } from "./pages/Code";
import { Devices } from "./pages/Devices";
import { Home } from "./pages/Home";
import { Conversations } from "./pages/Conversations";
import { Calendar, Contacts, Emails } from "./pages/Google";
import { Memories, Projects, Research, Tasks } from "./pages/Records";
import { Settings } from "./pages/Settings";
import { Orb } from "./Orb";
import { SignIn } from "./pages/SignIn";
import { startWorker } from "./push";
import { jarvis, useJarvis } from "./store";
import { ago, cx, setZone } from "./ui";

const NAV = [
  ["/", "Home", House], ["/conversations", "Conversations", MessagesSquare], ["/emails", "Emails", Mail], ["/calendar", "Calendar", CalendarDays], ["/contacts", "Contacts", Users],
  ["/tasks", "Tasks", CheckSquare], ["/projects", "Projects", FolderKanban], ["/research", "Research", BookOpen], ["/reminders", "Automation", Clock], ["/memory", "Memory", Brain],
  ["/code", "Code", CodeXml], ["/devices", "Devices", MonitorSmartphone], ["/settings", "Settings", Cog],
] as const;

export function App() {
  const { user, alert, online, notifications, needsTap } = useJarvis();
  const [menu, setMenu] = useState(false), [bell, setBell] = useState(false);
  const { pathname } = useLocation(), go = useNavigate();
  useEffect(() => { void jarvis.boot(); }, []);
  useEffect(() => {
    if (!user) return;
    void startWorker().catch(() => {}); // alerts are optional; the Automation page explains when they don't work
    const tapped = (e: MessageEvent<{ path?: string }>) => { if (e.data?.path) void go(e.data.path); };
    navigator.serviceWorker?.addEventListener("message", tapped);
    return () => navigator.serviceWorker?.removeEventListener("message", tapped);
  }, [user?.id]);
  useEffect(() => { setMenu(false); setBell(false); if (pathname !== "/settings") jarvis.alert(null); }, [pathname]);
  useEffect(() => {
    if (!user) return;
    const called = new URLSearchParams(location.search).has("listen");
    if (called) void go("/", { replace: true }); // so a reload doesn't start listening again
    if (called || (listensOnOpen() && !document.hidden)) void jarvis.wake();
    // A Home Screen app usually comes back from the background instead of loading again.
    const seen = () => { if (listensOnOpen()) { if (document.hidden) jarvis.rest(); else void jarvis.wake(); } };
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, [user?.id]);
  setZone(user?.settings.timezone);
  const toast = alert && <div className="toast" role="alert"><span>{alert}</span><button aria-label="Dismiss" onClick={() => jarvis.alert(null)}><X /></button></div>;
  if (user === undefined) return <div className="boot"><Orb state="thinking" />{toast}</div>;
  if (!user) return <><SignIn />{toast}</>;
  const unread = notifications.filter((n) => !n.readAt).length;
  return <div className="shell">
    <nav className={cx("nav", menu && "open")} aria-label="Sections">
      <div className="brand">JARVIS</div>
      {NAV.map(([to, label, Icon]) => <NavLink key={to} to={to} end={to === "/"}><Icon />{label}</NavLink>)}
    </nav>
    {menu && <div className="scrim" onClick={() => setMenu(false)} />}
    <header className="top">
      <button className="ghost only-small" aria-label="Menu" onClick={() => setMenu(true)}><Menu /></button>
      {!online && <span className="offline"><WifiOff />Reconnecting…</span>}
      <div className="bell">
        <button className="ghost" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`} aria-expanded={bell} onClick={() => { setBell(!bell); if (!bell && unread) void jarvis.readNotifications(); }}><Bell />{unread > 0 && <b>{unread}</b>}</button>
        {bell && <div className="popover">{notifications.length ? notifications.slice(0, 12).map((n) => <button key={n.id} className="fill" onClick={() => { setBell(false); void go(n.path); }}><strong>{n.title}</strong><span>{n.body}</span><small>{ago(n.createdAt)}</small></button>) : <p className="muted">Nothing to report.</p>}</div>}
      </div>
    </header>
    <main><Routes>
      <Route path="/" element={<Home />} />
      <Route path="/conversations" element={<Conversations />} />
      <Route path="/emails" element={<Emails />} />
      <Route path="/calendar" element={<Calendar />} />
      <Route path="/contacts" element={<Contacts />} />
      <Route path="/tasks" element={<Tasks />} />
      <Route path="/projects" element={<Projects />} />
      <Route path="/research" element={<Research />} />
      <Route path="/reminders" element={<Automation />} />
      <Route path="/memory" element={<Memories />} />
      <Route path="/code" element={<Code />} />
      <Route path="/devices" element={<Devices />} />
      <Route path="/settings" element={<Settings />} />
      <Route path="*" element={<Home />} />
    </Routes></main>
    {needsTap && <button className="wake" onClick={jarvis.tapped}>Tap to talk to JARVIS</button>}
    {toast}
  </div>;
}
