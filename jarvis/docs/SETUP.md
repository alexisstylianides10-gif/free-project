# Setting up JARVIS

Run every command from the `jarvis/` folder unless told otherwise. You need Node 22+, Go 1.26+, a Cloudflare account and a Claude Console
account with credit (separate from a claude.ai subscription). Google is optional. The Workers Paid plan is recommended: password hashing
can exceed the free plan's CPU limit, and the free daily Workers AI allowance covers only a few minutes of speech.

## 1. Try it on your own computer

```sh
npm install
cp apps/worker/.dev.vars.example apps/worker/.dev.vars
```

Edit `apps/worker/.dev.vars`: choose a `SETUP_CODE`, and set `CREDENTIALS_KEY` to the output of `openssl rand -base64 32`. Then:

```sh
npx wrangler login     # voice runs on your Cloudflare account, even locally
npm run db:local
npm run dev
```

Open http://localhost:8787 and create your account using the setup code. Without a Claude key everything opens, but JARVIS can't reply.

## 2. Put it online

It is deployed at https://jarvis.alexis-stylianides10.workers.dev. Cloudflare rebuilds it, runs the tests, updates the database and
publishes on every push to `claude/jarvis-development-1g7q0v` that changes `jarvis/`. To change a secret, open the `jarvis` Worker in the
Cloudflare dashboard, then **Settings → Variables and Secrets**.

To deploy to a different account instead:

```sh
cd apps/worker
npx wrangler d1 create jarvis          # copy the database_id it prints into wrangler.jsonc
npm run db:remote
npx wrangler secret put SETUP_CODE
npx wrangler secret put CREDENTIALS_KEY
cd ../.. && npm run deploy
```

Keep `CREDENTIALS_KEY` safe. If you change it, Google has to be connected again.

**On your iPhone:** open the address in Safari, then Share → Add to Home Screen.

## 3. Give it a brain (Claude)

Create a key at https://platform.claude.com/settings/keys and set a monthly spend limit while you are there. In JARVIS open **Settings**, paste
it under **Connections** and press **Check and save**. It is tried out, stored encrypted and never shown again.

You can instead set `ANTHROPIC_API_KEY` in `.dev.vars` or as a Worker secret. A key saved in Settings is used first.

Choose the model in Settings; the list comes from your own account. The default is `DEFAULT_MODEL` in `wrangler.jsonc`.
If your account doesn't have it, JARVIS says so and you can pick another. The default, Opus 5.6, requires Anthropic to keep requests
for 30 days; Sonnet 5.6 and Haiku 5.5 cost less.

## 4. Connect Google (Gmail, Calendar, Contacts)

At https://console.cloud.google.com, in a new project:

1. **APIs & Services → Library:** enable the Gmail API, Google Calendar API and People API.
2. **OAuth consent screen:** choose External, fill in the names, and add your own address as a **test user**.
3. **Credentials → Create credentials → OAuth client ID → Web application.** Add these redirect URIs:
   - `http://localhost:8787/api/google/callback`
   - `https://<your JARVIS address>/api/google/callback`
4. Store the client ID and secret as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, in `.dev.vars` or as Worker secrets (Cloudflare
   dashboard, `jarvis` Worker, **Settings → Variables and Secrets**).
5. In JARVIS: **Settings → Connect**. Google warns that the app is unverified, which is expected for your own app. It asks to read, write
   and send mail (`gmail.modify`) so that JARVIS can label and archive; it can't delete mail for good.

While the Google app is in "Testing", Google ends access every 7 days and JARVIS asks you to reconnect. Moving the app to
"In production" avoids that, still with the warning.

## 5. Get alerts when JARVIS is closed

Open **Automation → Alerts → Turn on** on each device, then **Send a test**. On an iPhone this only works in the copy on your Home Screen, not
in Safari itself. Choose there what to be told about, and your quiet hours.

## 6. Connect your computer

**Windows**

1. In JARVIS open **Devices → Pair a computer** and download the agent on the PC.
2. Open it. It has no paid signing certificate, so Windows warns: choose **More info → Run anyway**.
3. Type the pairing code, then choose which folders and apps JARVIS may use.

It then runs in the background and starts when you sign in to Windows. Open the program again to change folders and apps, add workflows
(such as `npm test` in a project folder), see what JARVIS did, pause it or unpair. To remove it, unpair, then delete
`%LOCALAPPDATA%\JARVIS` and `%APPDATA%\JARVIS`.

**Coding:** in the agent's window choose **7, Coding with Claude Code**. It installs Git and Claude Code if they are missing (after asking), signs
you in to Claude, and asks for a folder for new projects. Then use the **Code** page, or say "build me a website for the bakery".
It uses your own Claude account on that computer, not the key JARVIS talks with.

**Mac** (macOS 13 or later): choose **Mac** under **Devices → Pair a computer**, paste the line it shows into Terminal, and answer the questions.
This has only been compiled, not tried on a Mac.

## 7. "Hey Jarvis" on iPhone

**Devices → "Hey Jarvis" on iPhone** has the steps and the addresses to copy. iOS 18 and later can listen for a phrase of your choice (Settings →
Accessibility → Vocal Shortcuts) and run a shortcut. One kind opens the Home Screen app (Open URLs with `webapp://` and the host name, with **Settings →
Listen when JARVIS opens** turned on) or Safari (Open URLs with `/?listen`), already listening. The other listens, answers aloud
and opens the app, call or message JARVIS sets up, using a key that can only ask; it can't approve actions. A locked iPhone may want Face ID first, above all to open
Safari. This has not been tried on a device.
