# Card games

Greek and Cypriot card games online. The games so far are Cypriot Pilotta ([rules](RULES.md)), Biriba ([rules](RULES-BIRIBA.md)), King ([rules](RULES-KING.md)), Xeri ([rules](RULES-XERI.md)), Agonia ([rules](RULES-AGONIA.md)), and nine whose rules are not approved yet: Diloti ([rules](RULES-DILOTI.md)), Kontsina ([rules](RULES-KONTSINA.md)), Koum Kan ([rules](RULES-KOUMKAN.md)), Thanasis ([rules](RULES-THANASIS.md)), Prefa ([rules](RULES-PREFA.md)), Koupes ([rules](RULES-KOUPES.md)), Bourloto ([rules](RULES-BOURLOTO.md)), Vida ([rules](RULES-VIDA.md)) and 66 ([rules](RULES-EKSINTAEKSI.md)). [Accounts](ACCOUNTS.md) are online. [Ratings](RATINGS.md) are built and not online yet.

| Folder | What it is |
|---|---|
| `packages/core` | What every game must provide (`GameModule`), and shuffling. The server knows games only through it. |
| `packages/pilotta` | The Pilotta rules, and the bots in `src/bot`. Pure TypeScript with no UI or network code. |
| `apps/server` | Cloudflare Worker. One Durable Object per table holds the cards, checks every move and moves the bots. It also serves the web app. |
| `packages/biriba` | The same for Biriba. `src/groups.ts` knows what cards go together, and `src/turn.ts` what a player may do in a turn. |
| `packages/king` | The same for King. `src/rules.ts` knows which cards may be played and what a trick costs or brings. |
| `packages/xeri` | The same for Xeri. `src/rules.ts` knows what takes the pile and what everything is worth. |
| `packages/agonia` | The same for Agonia. `src/rules.ts` knows which card fits. |
| `packages/rating` | The rating formula: Glicko-2, partners, games of three and four, leaving ([plan](RATINGS.md)). |
| `packages/kit` | What the nine newer games share: cards, tricks, Belote points, sums, rummy groups, bots and secrecy (`game.ts`). |
| `packages/diloti`, `kontsina`, `koumkan`, `thanasis`, `prefa`, `koupes`, `bourloto`, `vida`, `eksintaeksi` | One file of rules each, written as `Rules` for `makeGame` in the kit. |
| `apps/web` | The web app (Preact), in Greek and English. `src` holds what all games share: lobby, links, clock, history. Each game's own screens and words are in a folder with its name. The nine newer games share the screens in `src/shelf`, and each has one file there with its words and lessons (`Spec`). |

```bash
npm install
npm test      # type check, build, then the engine, bot, coach, server and lesson tests
npm run dev   # the whole app on http://localhost:8787
npm run build # apps/web/dist (the site) and apps/web/dist-preview (one page, no server)
```

**Secrecy:** game state holds every hand and must never leave the server. Send players only what `viewFor(state, seat)` returns.

**Bots:** a bot receives only `BotInput`: its own view, and the tricks already played. Easy plays partly at random. Medium follows simple rules. Hard imagines 60 to 80 deals that fit what it has seen and picks the move that scores best on average. `packages/pilotta/tools` holds the scripts that fitted the bidding and that play the levels against each other; bundle them with esbuild to run them.

**Friends:** opening a table for friends returns a code, and the link `/t/CODE` is all a friend needs. People gather in a lobby, choose seats, and the host starts. Bots take empty seats, and a friend who arrives late takes over a bot's seat. Each person has a secret token in their browser, which brings them back to their seat after a refresh or a lost connection. After 45 seconds away (90 if the line dies without closing), a bot moves for them, but only while somebody else is there waiting. Someone who comes back without the token gets the seat by typing the same name, once a bot would be moving for them. So keep the link among friends: it is the only lock for guests. A seat taken with an account can only be taken back by that account. If the host is gone for 45 seconds, someone else becomes the host. The host can take people out of the lobby.

**Accounts:** optional, in one D1 database (`apps/server/migrations`). `accounts.ts` holds signing in and the person's own data, `players.ts` profiles, friends and deleting, `passkey.ts` the WebAuthn checks, `google.ts` the trip to Google, `results.ts` finished games. A table keeps each result until the database has it, and a result counts once however often it is sent. Internal account ids never leave the server. If the database is down, people play on as guests. When you add a table with personal data, add it to `removeUser` and `download`; a test checks that deleting empties every table. For a local try, `npm run dev` makes the database by itself. To see the Google button, put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `apps/server/.dev.vars`.

**Clock:** the host picks no limit, 30 seconds, 60 seconds (the default) or 2 minutes for each turn. It runs only while someone else is waiting. When it runs out a bot makes that one move. After two missed turns in a row nobody waits for that player any more, until they come back or press "I'm back". Games against bots have no clock.

**One at a time:** every request to a table waits in a queue (`#alone` in `table.ts`), so two that arrive together can never both act on the same state. Put any new table method through it.

**History:** a table keeps its last 20 finished games, for reviews and for the count of wins, and is deleted after 7 days without use or when everybody leaves. Without an account the list "My games" is kept in the browser (`apps/web/src/history.ts`), at most 100 games. With one, the server keeps the results.

**Biriba bots:** they look for the best way to play the rest of the turn, by what groups on the table are worth and may still become (`packages/biriba/src/bot/value.ts`). Hard compares more plans, remembers cards everyone saw being taken, and avoids throwing what the others need. Easy and medium use the same search with blunter judgement and random errors. `packages/biriba/tools/tournament.ts` plays the levels against each other and `tune.ts` tries out other values; run them with `node`. There is no review of finished Biriba hands yet.

**King bots:** easy and medium follow simple rules (`packages/king/src/bot/policy.ts`), and easy often plays any card. Hard and the hints deal out hands the others could hold, which fit everything seen so far, and play each choice to the end of the hand with those simple rules. `packages/king/tools/tournament.ts` plays the levels against each other. There is no review of finished King hands yet.

**Xeri bots:** easy and medium follow simple rules (`packages/xeri/src/bot/policy.ts`), easy often plays any card, and medium forgets the cards that were taken. Hard and the hints remember every card, deal out hands the others could hold, and play each choice until all hands are empty. `packages/xeri/tools/tournament.ts` plays the levels against each other. A view never lists the cards in the pile, because remembering them is part of the game. There is no review of finished rounds yet.

**Agonia bots:** all three share the simple rules in `packages/agonia/src/bot/policy.ts`. Easy often plays any card that fits, medium sometimes does. Hard and the hints also try each choice on the same imagined hands, and leave the simple rules only when another choice is clearly better, because the game has much luck. `tools/tune.ts` found the weights, and `tools/tournament.ts` plays the levels against each other. A player with no answer to a 7 still sends a `draw` action, so nobody can tell from the table who holds a 7. There is no review of finished rounds yet.

**Bots of the nine newer games:** each game has a `simple` way to play. Easy often plays any move, medium plays the simple way. Hard and the hints deal out hands that fit what was seen, and play each choice to the end of the hand in the simple way. In Koum Kan and Thanasis they weigh what a hand may still become instead. A game's `hidden` says which cards a player can't see, so views, bots and hints all hide the same ones. There is no review of finished hands yet.

**Coach:** `packages/pilotta/src/coach` gives hints and reviews finished hands with the hard bot's reasoning, and works out why from facts about the table. Like the bots, it judges only by what the player could know. The server refuses hints when more than one person is at the table. Lessons are data in `apps/web/src/pilotta/lessons.ts`, and the engine decides their answers.

**Journey:** the stops, opponents and star rules are in `apps/web/src/pilotta/journey.ts`, and faces are drawn in `apps/web/src/Face.tsx`. Progress is kept on the device only, so clearing the browser clears the stars. The server knows nothing about it.

**Game feel:** sounds are made in the browser (`apps/web/src/sound.ts`), so there are no audio files. Reactions are a fixed list in `packages/core`, are never stored, and are limited to one a second per player. All motion stops when the device asks for reduced motion.

**Online:** https://card-games.alexis-stylianides10.workers.dev is the Cloudflare Worker `card-games`. Cloudflare builds it from this repository, but only when someone starts the build by hand: Workers & Pages, `card-games`, Deployments. A push does not change the live site. Publishing briefly drops open connections, and players reconnect to their tables by themselves.

**Adding a game:**

1. Write its rules file and have the house rules approved.
2. Implement `GameModule` in a new package and add it to `apps/server/src/games.ts`. That gives it tables, links, lobbies, clocks, bots, reconnecting, reviews and history.
3. Write its start page and table as a `GameUI` and add it to `apps/web/src/games.ts`. Or write a `Spec` in `apps/web/src/shelf` and add it to `specs.ts`, if one of the shared tables fits.

`apps/server/test/platform.test.ts` runs the server with a small made-up game for two to five players without partners, to prove that nothing in it depends on Pilotta.
