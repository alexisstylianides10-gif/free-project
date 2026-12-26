# Kinora

Closer, wherever life takes you.

A private platform for families: calendar, messages, announcements, tasks, shopping lists, travel, shared expenses and memories. One installation can hold many families. Each family only ever sees its own information.

## Run it on your computer

You need Node.js 22.18 or later. No Cloudflare account is needed for this part.

```bash
npm install
cp .dev.vars.example .dev.vars   # then fill in BETTER_AUTH_SECRET
npm run db:migrate:local
npm run dev
```

Open http://localhost:5173. In development no email is sent. Confirmation links appear at http://localhost:5173/api/dev/outbox, which does not exist in production builds.

## Settings

`deployment.json` holds everything that is not secret.

| Setting | Needed | Meaning |
| --- | --- | --- |
| `databaseId` | yes | ID of the D1 database. The repository names the live one. |
| `appUrl` | yes | Public address, for example `https://family.example.com`. Used in emails and invitation links. |
| `emailFrom` | yes | Sender on a domain verified with Resend, for example `Kinora <hello@example.com>`. |
| `vapidPublicKey`, `vapidSubject` | for push | Public key from `npm run vapid`, and a contact such as `mailto:you@example.com`. |
| `assistantModel` | no | Leave empty. The assistant is prepared on the server but has no screen yet. |

Secrets are never stored in the repository.

| Secret | Needed | Meaning |
| --- | --- | --- |
| `BETTER_AUTH_SECRET` | yes | At least 32 random characters: `openssl rand -base64 48`. Changing it signs everyone out and cancels open invitations. |
| `RESEND_API_KEY` | yes | Sends confirmation, invitation and password emails. Registration is closed without it. |
| `VAPID_PRIVATE_KEY` | for push | Private key from `npm run vapid`. |

## Put it online

Kinora uses Cloudflare Workers, D1, R2 and Durable Objects.

**Plan on Workers Paid (from 5 USD a month).** The free plan allows 10 ms of CPU time per request. Checking a password safely took about 73 ms in a local measurement, so signing in may fail on the free plan. R2 also has to be switched on once in the Cloudflare dashboard.

1. Sign in and create the storage. Keep the bucket private.

   ```bash
   npx cf auth login
   npx cf d1 create --name kinora-family --jurisdiction eu
   npx cf r2 buckets create --name kinora-family-media --cf-r2-jurisdiction eu
   ```

2. Fill in `deployment.json`. The database ID is in the output of the second command.
3. Put the secrets in a file named `.env.production` (`NAME=value`, one per line). Git ignores it.
4. Deploy. This runs the type check and tests, builds, updates the database, then publishes.

   ```bash
   npm run deploy -- --secrets-file .env.production
   ```

5. Open the site, create the first family and confirm that the email arrives. Then delete `.env.production` or move it to a password manager.

### The live installation

https://family.elsewhereai.app runs as the Worker `kinora-family`. Its database and media are stored in the EU. Cloudflare builds and deploys it from GitHub, and the secrets are stored on the Worker. It is separate from the Worker named `kinora`.

## Checks

```bash
npm run typecheck
npm test
```

`npm test` runs the server inside the Workers runtime with real local D1, R2 and Durable Objects. It covers invitations, roles, separation between families and privacy.

`tests/e2e.mjs` walks two people through the app in a real browser. It needs Playwright and a running `npm run dev`. Registration is limited to 10 per hour from one address, so after several runs clear the local limits:

```bash
npx cf d1 raw 1aebbe47-559a-440f-b5c5-3aff75bab978 --local --sql "DELETE FROM rate_limits"
```

## How it is built

| Folder | Contents |
| --- | --- |
| `src/` | React app. `pages/` has one file per section, `components/` the shared design system. |
| `worker/` | API (Hono). `routes/` per section, `lib/` for accounts, permissions, email, push and live updates, `db/` for the schema and migrations. |
| `shared/` | Types, permissions and date rules used by both sides. |
| `tests/` | Server tests and the browser walkthrough. |

- **Live updates.** One Durable Object per family tells open screens which section changed. The screens then load it through the normal API, so permissions always apply.
- **Changing the database.** Edit `worker/db/schema.ts`, run `npm run db:generate`, review the new file in `worker/db/migrations`, then `npm run db:migrate:local`.

## Privacy and security

- Every request takes the family, role and permissions from the signed-in session, never from the browser.
- Passwords are stored only as salted hashes. Invitation codes are stored only as keyed hashes, work once, expire after 7 days and can be revoked.
- Direct messages, private events and restricted expenses are visible only to the people involved. Administrators cannot open them in Kinora.
- Photos and documents are in a private bucket and are served only after a permission check.
- Messages are not end-to-end encrypted. Whoever controls the Cloudflare account can technically read the database.

## Known limits

- Offline, the app opens and says so. It does not show or save family information without a connection.
- Push needs a browser that supports it. On iPhone and iPad, Kinora must first be added to the Home Screen.
- Kinora records who owes whom. It does not connect to banks or move money.
- `npm audit` reports a moderate advisory in `drizzle-kit`, a development tool, through an old `esbuild`. It is not part of the deployed app.
- There is no automatic backup of photos in R2. D1 has its own point-in-time recovery.
