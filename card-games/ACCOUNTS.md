# Accounts: the plan for Phase 3

**Status: approved on 30 December 2026 with every ★ choice. Built and tested on a local server, not online yet.** What is left before it can go online is in [section 12](#12-before-accounts-go-online).

## 1. What stays the same

Nobody needs an account. A guest opens the page, plays bots, and joins a friend's room with a name, as today. Accounts add things that a device alone cannot keep: a profile, friends, stats and history on every device, and later ratings.

## 2. Signing in

| Way | Cost | Good | Bad |
|---|---|---|---|
| **Google** ★ | Free as far as I know. I found no official page that says so. | One tap, familiar, works on a new phone, survives a change of web address | Needs a one-time setup in your Google account. Google learns that the person signed in here. |
| **Passkey** ★ (fingerprint, face or screen lock) | Free | No password, nothing to steal, we learn nothing about the person | Tied to the web address: see section 8. Some people have never used one. |
| Code by email | Needs your own domain. Sending with Cloudflare also needs the $5 a month plan. | Works for everyone | Costs money, and we would store email addresses |
| Username and password | Free | Familiar | No reset without email. The free plan allows about 10 ms of computing per request, too little to protect passwords well. **I advise against it.** |

★ Google and passkeys together. One account can have both.

Someone with only a passkey gets a **recovery code** once, to write down. If they lose both the passkey and the code, nobody can restore the account, and the sign-up page says so.

From Google we ask for the basic sign-in only and store Google's number for the person. We do not store their email, name or photo.

## 3. Profile

- **Username:** unique, 3 to 16 characters, Latin letters, numbers and `_`. Friends find each other by it. One alphabet only, because Greek Α and Latin A look the same and invite impostors.
- **Display name:** shown at the table, up to 16 characters, Greek or Latin.
- **Avatar:** ★ built from our own drawn faces (hair, moustache, hat, colours). No photo uploads: they would need checking by a person, and storage.
- Usernames and display names pass a short list of blocked words in both languages. It will not catch everything. Reports come in Phase 7.

## 4. Friends

- Add someone by username or with a personal link. They must accept.
- Whoever declines a request is not asked again by the same person. Full blocking comes in Phase 7.
- "Invite" puts an invitation to your room in a friend's app. They see it when the app is open. There are no notifications on a closed phone yet.
- ★ No "online now" sign at first. It costs many database writes and tells people when you are around.

## 5. Stats and history

- For each game: games played, wins, win rate, best run of wins. Games against people and against bots are counted **separately**.
- History: the last 200 games, with date, players, places and scores. Moves are not stored. Replays belong to the review in Phase 6.
- **The table writes the result, never the browser**, so nobody can make up a win. A result is saved once, even if the server has to try again.
- Games from before the account stay in the list on that device. They do not count in the stats, because the server cannot check them.
- ★ Anyone can see a profile with its stats. Only you and your friends can see your history.

## 6. Security

- Signing in gives the browser a random key in a cookie that scripts cannot read. The database holds only its hash. It ends after 90 days without a visit. "Sign out everywhere" ends them all.
- The cookie is needed for signing in and is used for nothing else. No tracking, no ads.
- Limits on sign-ups, sign-ins, username searches and friend requests.
- Changing a sign-in method, or deleting the account, asks for a fresh sign-in.
- Internal account numbers never reach other players.
- This also closes a known gap: today anyone with the link can take an absent player's seat by typing their name. **A seat taken with an account can only be taken back by that account.** Guests keep today's rule.

## 7. Personal data

**Stored:** username, display name, avatar, language, month of joining, sign-in keys, friends, results. **Not stored by us:** real name, email, phone, birthday, photo, address. Cloudflare handles IP addresses to deliver the page, and we use them for a minute to limit abuse.

- **Where:** a new Cloudflare D1 database, set to run and store its data in the European Union.
- **Delete account:** one button in the app, at once, for good. Profile, sign-ins, friends and stats go. In other people's history the name becomes "Deleted player". Cloudflare's automatic backups still hold the old data for up to 7 days, and so can a table that was played at in the last 7 days.
- **Download my data:** one button, one file.
- **Accounts nobody uses:** ★ deleted after 24 months.
- **Age:** ★ accounts are for people of 16 or older, asked with one tick box. Younger players can play as guests. European law lets each country set an age from 13 to 16 for children to consent on their own, so 16 is the safe choice everywhere. I could not open an official source for the limits in Cyprus and Greece.
- **Privacy page:** a short one in Greek and English must go live together with accounts. The full policy follows in Phase 7. **I am not a lawyer. Have someone check it before you invite strangers.**

## 8. Cost and limits

Everything above is planned for the free plan.

- D1 allows 100,000 written rows and 5 million read rows a day, and 5 GB in total. A finished game with four accounts writes roughly 20 to 30 rows (my estimate), so the tables themselves stay the tighter limit, not the accounts.
- The limits are shared with your other projects on the same Cloudflare account. At the limit, signing in and saving results stop until midnight UTC (2 or 3 in the morning in Cyprus). ★ Playing as a guest goes on, and results wait at the table and are saved later.
- **Your own web address:** passkeys belong to one address. If the site moves from `card-games.alexis-stylianides10.workers.dev` to its own domain later, passkeys made before stop working in some browsers, and those people need Google or their recovery code. A domain costs money each year (the price depends on the name). If you want one, it is best to have it **before** accounts open.

## 9. What was chosen

| | Choice | ★ Chosen | Not chosen |
|---|---|---|---|
| 1 | Sign-in | Google and passkey | Passkey only (no setup for you), or Google only |
| 2 | Web address | Stay on the free one for now | Buy a domain first |
| 3 | Avatars | Our own faces | Photo uploads |
| 4 | Who sees stats | Everyone | Friends only |
| 5 | Who sees history | You and your friends | Only you |
| 6 | "Online now" | Not yet | Friends see it |
| 7 | Smallest age | 16 | Lower, after legal advice |
| 8 | Unused accounts | Deleted after 24 months | Kept |

## 10. What I need from you

1. The choices above.
2. A contact address for the privacy page. It will be public, so a separate one is better than your private one.
3. For Google: about ten minutes in Google Cloud. I will write the steps when the code is ready. The secret goes straight into Cloudflare, **never into this chat**.
4. Your OK before I create the database on your Cloudflare account, and again before accounts go live.

## 11. Order of work

1. Database, passkeys, recovery code, sessions, sign out, delete account, download my data.
2. Profile and avatars.
3. Tables know accounts: seats, saved results, stats, history.
4. Friends and invitations.
5. Google sign-in and the privacy page.

Each step comes with tests, among them: one player cannot read or change another's data, a result is counted once, and deleting really empties every table. After step 5: full test run, preview, list of what is unfinished, and your OK. The preview page has no server, so it can only show the screens. Real sign-ins are tested on a local server and then on the live site.

## 12. Before accounts go online

1. **Contact address.** Put it in `apps/web/src/site.ts`. Without it the privacy page shows a note in its place.
2. **Database.** Done on 30 December 2026: D1 database `card-games`, jurisdiction `eu`, with the tables of `0001_accounts.sql`. For later migrations run `npx wrangler d1 migrations apply card-games --remote` in `apps/server` before the deploy. Accounts went online on 30 December 2026, with commit `ab0c866`. The tables of `0002_ratings.sql` followed on 31 December 2026, with commit `1f28c19`. After a deploy, new tables can meet the old version for about three minutes.
3. **Google (optional).** Without it the button is hidden and everyone uses passkeys.
   1. In Google Cloud, make a project, then an OAuth consent screen: external, published, no extra scopes.
   2. Make a client of type "Web application" with this redirect address: `https://card-games.alexis-stylianides10.workers.dev/api/account/google/callback`.
   3. In Cloudflare, open the Worker `card-games` and add two secrets: `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
4. **Privacy page.** Someone who knows the law should read it, and check the age of 16 for Cyprus and Greece.
5. **Weekly clean-up.** Nothing to do. The app has its own timer (`apps/server/src/keeper.ts`), because all five scheduled jobs of the Cloudflare account are taken.

## 13. Known limits

- A username cannot be changed.
- A passkey belongs to the web address. After a move to another domain people need their recovery code, Google or a new passkey.
- Someone who loses their passkey, their recovery code and Google cannot get the account back.
- The list of rude words is short and will miss some.
- Invitations are only seen while the app is open. There are no notifications on the phone.
- Someone who leaves before the end gets no result for that game. Leaving gets a penalty with ratings, in Phase 4.
- Tested with Chromium's pretend fingerprint reader and a pretend Google, not with real phones or the real Google.
