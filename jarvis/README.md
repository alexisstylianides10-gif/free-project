# JARVIS

A personal AI assistant: one Cloudflare Worker, one database, one web app that runs on a computer and an iPhone,
and a small program for Windows and Mac that lets it work on the computer itself.
It is independent of the Next.js app in the rest of this repository.

- **Set it up:** [docs/SETUP.md](docs/SETUP.md)
- **How it works and why:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Status

It is live at https://jarvis.alexis-stylianides10.workers.dev. "Tested" means automated tests cover it, using stand-ins for Claude and Google.
Live conversation with the real Claude has been checked on the deployed app, in a browser with recorded speech.
**Google, a real iPhone, a real Windows PC and a real Mac have not been tried yet**: they need your accounts and devices.

| Phase | State | Limits |
|---|---|---|
| 1. Architecture, database, sign-in | Done, tested | |
| 2. Web interface | Done, tested | Desktop and phone layouts, all 12 sections |
| 2. Native iPhone app | **Not built** | Needs a Mac with Xcode. The web app on the Home Screen covers chat, voice and alerts, and "Hey Jarvis" works through the iPhone's Vocal Shortcuts (untried on a device) |
| 3. AI brain and voice | Done, tested | Speech is English only. Live conversation works while the page is open. Answers usually start one to two seconds after you stop talking |
| 4. Memory | Done, tested | Finds words, not meanings: "coffee" will not find "espresso" |
| 5. Gmail | Done, tested | Search, read (attachments up to 4 MB), find unanswered, label, archive, draft, send. No filters or deleting |
| 6. Calendar and contacts | Done, tested | Primary calendar only. Calls, messages, FaceTime, directions, apps and shortcuts on the iPhone start with your tap, or without one through the "Hey Jarvis" shortcut. No app can answer your calls |
| 7. Tasks and automation | Done, tested | Routines run at set times, not in response to events |
| 8. Windows and Mac agent | Done. Windows tested under Wine, Mac only compiled | Opens apps, sites and documents, finds, reads, moves, writes and recycles files, runs workflows you set up. It does not click around in other programs. Unsigned, so Windows warns on first run |
| Coding | Done. Tested on Linux with the real Claude Code and a stand-in for Claude; not yet on a real Windows PC or Mac | Hands work to Claude Code in a project on your computer, shows every step, asks before anything risky, undoes changes. Can leave a message in a Claude Code session on claude.ai; that part is untested |
| 9. Proactive features | Done, tested | Morning briefing, important mail (checked every 10 minutes), events, deadlines, topic watching, quiet hours. Delivery to a real phone is untried |
| 10. Security review, deployment | Partly | Deployed. No independent security review |

## Commands

| | |
|---|---|
| `npm run dev` | Build the web app and run everything at http://localhost:8787 |
| `npm run check` | Type-check, build the agent and the web app, and run the unit and integration tests |
| `npm run e2e` | Drive the whole app in a real browser with stand-in services (needs Playwright and Go) |
| `npm run deploy` | Build and deploy to Cloudflare |
