# Card games

Greek and Cypriot card games online. Version 1 is Cypriot Pilotta. The rules are in [RULES.md](RULES.md).

| Folder | What it is |
|---|---|
| `packages/core` | The `GameModule` interface that every game implements, and shuffling. |
| `packages/pilotta` | The Pilotta rules. Pure TypeScript with no UI or network code. |
| `apps/server` | Cloudflare Worker. One Durable Object per table holds the cards and checks every move. |
| `apps/bench` | A page for trying the rules by hand. Not part of the product. |

```bash
npm install
npm test                      # type check, engine tests, server tests
npm run dev:server            # the server on http://localhost:8787
npm run build -w @cards/bench # writes apps/bench/dist/index.html
```

**Secrecy:** game state holds every hand and must never leave the server. Send players only what `viewFor(state, seat)` returns.

**Adding a game:** implement `GameModule` in a new package and add it to `apps/server/src/games.ts`.
