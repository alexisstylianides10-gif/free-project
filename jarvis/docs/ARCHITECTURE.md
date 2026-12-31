# Architecture

```
 Browser / iPhone web app      Windows or Mac agent (outgoing WebSocket, its own key)
      │  HTTPS + WebSocket            │
 Cloudflare Worker ── serves apps/web, signs users in, validates every request
      ├── D1: all durable data, with FTS5 for memory and conversation search
      ├── UserHub (Durable Object, one per user): runs the agent, syncs devices, and holds the clock
      ├── Claude: Messages API (reasoning, tools, web search)
      ├── Workers AI: Deepgram Flux and Nova 3 (listening), Aura 2 (speaking)
      ├── Web Push: alerts to phones and browsers
      └── Google: OAuth, Gmail, Calendar, People
```

| Path | Purpose |
|---|---|
| `apps/worker/src/hub.ts` | Live runs, broadcasts, approvals, reminders, crash recovery |
| `apps/worker/src/agent/run.ts` | The agent loop, and `execute()`, the only route by which a tool can run |
| `apps/worker/src/agent/tools.ts` | Every tool: schema, permission level, when it asks for approval |
| `apps/worker/src/google/` | OAuth and Google APIs |
| `apps/worker/src/live.ts` | Live conversation: turns, interruption, speaking while Claude writes |
| `apps/worker/src/voice.ts` | Speech in and out, one recording at a time |
| `apps/worker/src/phone.ts` | What JARVIS may open on the iPhone, as links built on the server |
| `apps/worker/src/proactive.ts`, `routines.ts` | What to alert about, and scheduled work |
| `apps/worker/src/computers.ts` | Pairing and commands to computers |
| `apps/worker/src/code.ts` | Coding jobs: starting, following, undoing. The agent's side is `apps/desktop/code.go` |
| `apps/desktop/` | The Windows and Mac agent (Go). `files.go` holds the limits on files |
| `apps/web/src/store.ts` | Client state and the live connection |
| `apps/web/src/voice.ts` | Microphone, playback, interruption |

## Decisions

**The agent runs in a Durable Object.** Every device sees the same reply stream, closing the laptop doesn't cancel the work, and a
conversation can't have two runs at once. If Cloudflare restarts the object, an alarm marks the lost run as interrupted.

**Claude thinks; Workers AI listens and speaks.** Claude has no speech API. Deepgram's models run on the same Cloudflare account, so
voice needs no extra key. Aura has no speed setting there, so the browser changes speed itself without altering pitch.

**A live conversation is one open line.** Sound goes from the browser to the Durable Object and on to Flux, which decides when you have
finished. `VOICE_MODEL` (a fast Claude, changeable in Settings) starts writing, and Aura speaks the first phrase while the rest is still being
written. Flux also says when you have
*probably* finished: Claude starts on an answer then, and it is thrown away if you go on. No tool runs until the turn is certain.
Speaking over JARVIS stops it; hearing its own words back does not. If a line can't be opened, the app falls back to recording one
turn at a time, then to the device's own voice. The `live.pace` log line records how long each answer took to start.

**The phone is reached through links, not control.** Apps, routes and unsent messages try to open by themselves on the iPhone that asked, and
stay as a button in case iOS refuses. Calls and shortcuts always wait for a tap. A shortcut has no such limit, so
`/api/ask?open` also returns one link for it to open. It returns none once the run has read outside content such as email.

**Taking web search away mid-reply drops Claude's reasoning so far.** Claude ties its reasoning to the exact tool list and rejects it if
the list changes. Removing search after private data is read (see below) is worth that small loss, which happens at most once per reply.

**Web search does not use code execution.** Claude's newer search can filter results by running code. That is switched off.

**One alarm per user is the clock.** Reminders, routines, deadlines and Google checks are all due times in the database; the user's hub sets one
alarm for the earliest. Queues and R2 are not configured, because nothing needs them.

**The agent enforces its own limits.** The folders, apps and workflows are chosen on the PC and stored there, so neither the model nor a
break-in on the server can widen them. It connects outwards and opens no port. Outside a coding project (point 7 below) it runs no command of the model's choosing.

## Security model

The model is treated as untrusted: it proposes, the server decides.

1. **Permission ceiling.** Each area is set to Off, Read, Prepare or Execute. It is checked when tools are offered, when they run, and
   again when an approval is carried out. Routines run under the same rules.
2. **Approvals.** Sending, inviting, changing or cancelling events, deleting, and moving or writing files on a computer are held. The exact arguments are stored, shown, and run
   once. The model has no tool to approve. Saying "confirm" is matched by fixed rules, only when the latest reply asked for one thing.
3. **Prompt injection.** Emails, web pages, events and contacts are labelled as untrusted. After any are read, saving a memory or creating
   an event also needs approval, and once private Google data is read, web search is removed for the rest of that run so it can't be used
   to leak data. These limits apply per reply: earlier replies remain in the conversation, so this reduces the risk, not removes it.
4. **Secrets.** API keys stay on the server; the Claude key entered in Settings is stored encrypted and never sent back. The iPhone shortcut's key
   can only ask questions, and saying "confirm" through it approves nothing. Google tokens are AES-256-GCM encrypted and bound to their owner. Session tokens are stored
   only as hashes. Text resembling a credential is refused by memory, on a best-effort basis. It is still kept in conversation history.
5. **Browser.** HttpOnly cookies, same-origin checks (WebSockets included), a strict Content-Security-Policy, and no images in messages.
6. **Computers.** Files are reached through handles confined to the allowed folders, so links can't lead out. Hidden files, `.env` and key
   files are left alone, nothing is overwritten by a move, and deleted or replaced files go to the Recycle Bin. The computer's key is
   encrypted by Windows for that user, only works for receiving commands, and stops working when the computer is removed.
   A workflow is a real command: whoever can edit the files it runs decides what it does.
7. **Coding.** The agent starts the user's own Claude Code in one project and answers its permission questions through a local,
   password-protected MCP server. The rules are in `apps/desktop/rules.go`: editing ordinary files in the project, looking around, and
   running its tests, builds and scripts go ahead; everything else becomes an approval, and unknown tools are refused. The project's own
   Claude settings, hooks and MCP servers are not loaded, so a project can't loosen this. This limits what Claude *does*, not what the
   project's code does once run: that is ordinary code with the user's rights, and Claude can edit it. Copies for undo are kept in a private Git
   repository in the agent's own folder, without `.env` and key files. After other people's text has been read, starting a job is held for approval.
7. **Accountability.** Every tool call is logged, including refusals. Data can be exported, and deleting an account erases it.
