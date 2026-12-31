# Architecture

```
 Browser / iPhone web app          (later: iOS app, Windows agent, using bearer tokens)
      │  HTTPS + WebSocket, one origin
 Cloudflare Worker ── serves apps/web, signs users in, validates every request
      ├── D1: all durable data, with FTS5 for memory and conversation search
      ├── UserHub (Durable Object, one per user): runs the agent, syncs devices, fires reminders
      ├── Claude: Messages API (reasoning, tools, web search)
      ├── Workers AI: Deepgram Nova 3 (listening) and Aura 2 (speaking)
      └── Google: OAuth, Gmail, Calendar, People
```

| Path | Purpose |
|---|---|
| `apps/worker/src/hub.ts` | Live runs, broadcasts, approvals, reminders, crash recovery |
| `apps/worker/src/agent/run.ts` | The agent loop, and `execute()`, the only route by which a tool can run |
| `apps/worker/src/agent/tools.ts` | Every tool: schema, permission level, when it asks for approval |
| `apps/worker/src/google/` | OAuth and Google APIs |
| `apps/worker/src/voice.ts` | Speech in and out |
| `apps/web/src/store.ts` | Client state and the live connection |
| `apps/web/src/voice.ts` | Microphone, playback, interruption |

## Decisions

**The agent runs in a Durable Object.** Every device sees the same reply stream, closing the laptop doesn't cancel the work, and a
conversation can't have two runs at once. If Cloudflare restarts the object, an alarm marks the lost run as interrupted.

**Claude thinks; Workers AI listens and speaks.** Claude has no speech API. Deepgram's models run on the same Cloudflare account, so
voice needs no extra key. Aura has no speed setting there, so the browser changes speed itself without altering pitch.

**Taking web search away mid-reply drops Claude's reasoning so far.** Claude ties its reasoning to the exact tool list and rejects it if
the list changes. Removing search after private data is read (see below) is worth that small loss, which happens at most once per reply.

**Web search does not use code execution.** Claude's newer search can filter results by running code. That is switched off.

**Queues and R2 are not configured,** because nothing uses them yet. Queues belong with background jobs (phases 7 and 9), R2 with files.

## Security model

The model is treated as untrusted: it proposes, the server decides.

1. **Permission ceiling.** Each area is set to Off, Read, Prepare or Execute. It is checked when tools are offered, when they run, and
   again when an approval is carried out.
2. **Approvals.** Sending, inviting, changing or cancelling events and deleting are held. The exact arguments are stored, shown, and run
   once. The model has no tool to approve. Saying "confirm" is matched by fixed rules, only when the latest reply asked for one thing.
3. **Prompt injection.** Emails, web pages, events and contacts are labelled as untrusted. After any are read, saving a memory or creating
   an event also needs approval, and once private Google data is read, web search is removed for the rest of that run so it can't be used
   to leak data. These limits apply per reply: earlier replies remain in the conversation, so this reduces the risk, not removes it.
4. **Secrets.** API keys stay on the server. Google tokens are AES-256-GCM encrypted and bound to their owner. Session tokens are stored
   only as hashes. Text resembling a credential is refused by memory, on a best-effort basis. It is still kept in conversation history.
5. **Browser.** HttpOnly cookies, same-origin checks (WebSockets included), a strict Content-Security-Policy, and no images in messages.
6. **Accountability.** Every tool call is logged, including refusals. Data can be exported, and deleting an account erases it.
