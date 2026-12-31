# JARVIS

A personal AI assistant: one Cloudflare Worker, one database, one web app that runs on a Windows laptop and an iPhone.
It is independent of the Next.js app in the rest of this repository.

- **Set it up:** [docs/SETUP.md](docs/SETUP.md)
- **How it works and why:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Status

"Tested" means automated tests cover it, using stand-ins for Claude, the voice service and Google. **Nothing here has yet been run against the
real services**, because that needs your credentials.

| Phase | State | Notes |
|---|---|---|
| 1. Architecture, database, sign-in | Done, tested | |
| 2. Web interface | Done, tested | Desktop and phone layouts, all 12 sections |
| 2. Native iPhone app | **Not started** | Needs a Mac with Xcode. Until then, add the web app to the Home Screen |
| 3. AI brain and voice | Done, tested | Claude for thinking, Deepgram on Cloudflare Workers AI for speech (English only). Streaming, tool use, push-to-talk, hands-free with interruption while the page is open |
| 4. Memory | Done, tested | Keyword recall, not semantic: "coffee" will not find "espresso" |
| 5. Gmail | Done, tested | Search, read, find unanswered, draft, send. No labelling, archiving or attachment contents |
| 6. Calendar and contacts | Done, tested | Primary calendar only. Calls open the phone's dialler |
| 7. Tasks and automation | Partly | Tasks, projects, reminders and multi-step requests work. No background jobs or scheduled workflows |
| 8. Windows desktop agent | **Not started** | JARVIS says it can't open programs or files |
| 9. Proactive features | **Not started** | No morning briefing, new-mail alerts, topic monitoring, quiet hours or phone push. Reminders show only in JARVIS |
| 10. Security review, deployment | Partly | Deploy dry-run passes. Not deployed, no independent review |

## Commands

| | |
|---|---|
| `npm run dev` | Build the web app and run everything at http://localhost:8787 |
| `npm run check` | Type-check, build and run the unit and integration tests |
| `npm run e2e` | Drive the whole app in a real browser with stand-in services (needs Playwright) |
| `npm run deploy` | Build and deploy to Cloudflare |
