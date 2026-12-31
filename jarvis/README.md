# JARVIS

A personal AI assistant: one Cloudflare Worker, one database, one web app that runs on a Windows laptop and an iPhone,
and a small Windows program that lets it work on the laptop itself.
It is independent of the Next.js app in the rest of this repository.

- **Set it up:** [docs/SETUP.md](docs/SETUP.md)
- **How it works and why:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Status

It is live at https://jarvis.alexis-stylianides10.workers.dev. "Tested" means automated tests cover it, using stand-ins for Claude and Google.
**Claude, Google, a real iPhone and a real Windows PC have not been tried yet**: they need your accounts and devices.

| Phase | State | Limits |
|---|---|---|
| 1. Architecture, database, sign-in | Done, tested | |
| 2. Web interface | Done, tested | Desktop and phone layouts, all 12 sections |
| 2. Native iPhone app | **Not built** | Needs a Mac with Xcode. The web app on the Home Screen covers chat, voice and alerts, and "Hey Jarvis" works through the iPhone's Vocal Shortcuts (untried on a device) |
| 3. AI brain and voice | Done, tested | Speech is English only. Hands-free works while the page is open |
| 4. Memory | Done, tested | Finds words, not meanings: "coffee" will not find "espresso" |
| 5. Gmail | Done, tested | Search, read (attachments up to 4 MB), find unanswered, label, archive, draft, send. No filters or deleting |
| 6. Calendar and contacts | Done, tested | Primary calendar only. Calls open the phone's dialler |
| 7. Tasks and automation | Done, tested | Routines run at set times, not in response to events |
| 8. Windows agent | Done, tested under Wine | Opens apps, sites and documents, finds, reads, moves, writes and recycles files, runs workflows you set up. It does not click around in other programs. Unsigned, so Windows warns on first run |
| 9. Proactive features | Done, tested | Morning briefing, important mail (checked every 10 minutes), events, deadlines, topic watching, quiet hours. Delivery to a real phone is untried |
| 10. Security review, deployment | Partly | Deployed. No independent security review |

## Commands

| | |
|---|---|
| `npm run dev` | Build the web app and run everything at http://localhost:8787 |
| `npm run check` | Type-check, build the agent and the web app, and run the unit and integration tests |
| `npm run e2e` | Drive the whole app in a real browser with stand-in services (needs Playwright and Go) |
| `npm run deploy` | Build and deploy to Cloudflare |
