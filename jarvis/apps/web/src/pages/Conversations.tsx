import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { Conversation } from "@shared";
import { api } from "../api";
import { Composer, HandsFree, Transcript } from "../Chat";
import { jarvis, useJarvis, useResource } from "../store";
import { ago, cx, Load } from "../ui";

export function Conversations() {
  const { conversationId, messages } = useJarvis();
  const list = useResource<Conversation[]>("/conversations", "conversations");
  const [reading, setReading] = useState(false); // small screens show one side at a time
  const open = (id: string | null) => { void jarvis.open(id); setReading(true); };
  const [params, setParams] = useSearchParams(), asked = params.get("id"); // from an alert or a routine
  useEffect(() => { if (asked) { open(asked); setParams({}, { replace: true }); } }, [asked]);
  const remove = async (c: Conversation) => {
    if (!confirm(`Delete "${c.title}"? This can't be undone.`)) return;
    if (await jarvis.attempt(api(`/conversations/${c.id}`, "DELETE")) && c.id === conversationId) void jarvis.open(null);
  };
  return <div className={cx("split", reading && "reading")}>
    <aside>
      <header className="page-head"><h1>Conversations</h1><button onClick={() => open(null)}><Plus />New</button></header>
      <Load of={list} empty="Your conversations will appear here.">{(all) => <ul className="list">{all.map((c) => <li key={c.id} className={cx(c.id === conversationId && "active")}>
        <button className="fill" onClick={() => open(c.id)}><strong>{c.title}</strong><small>{ago(c.updatedAt)}</small></button>
        <button className="ghost" aria-label={`Delete ${c.title}`} onClick={() => void remove(c)}><Trash2 /></button>
      </li>)}</ul>}</Load>
    </aside>
    <section className="thread">
      <button className="link only-small" onClick={() => setReading(false)}>All conversations</button>
      {messages.length || conversationId ? <Transcript /> : <div className="empty grow">Start by typing or speaking below.</div>}
      <div className="dock"><div className="chips"><HandsFree /></div><Composer /></div>
    </section>
  </div>;
}
