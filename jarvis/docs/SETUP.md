# Setting up JARVIS

Run every command from the `jarvis/` folder unless told otherwise. You need Node 22+, a Cloudflare account and an OpenAI account
with billing enabled. Google is optional. The Workers Paid plan is recommended: password hashing can exceed the free plan's CPU limit.

## 1. Try it on your own computer

```sh
npm install
cp apps/worker/.dev.vars.example apps/worker/.dev.vars
```

Edit `apps/worker/.dev.vars`: choose a `SETUP_CODE`, and set `CREDENTIALS_KEY` to the output of `openssl rand -base64 32`. Then:

```sh
npm run db:local
npm run dev
```

Open http://localhost:8787 and create your account using the setup code. Without an OpenAI key everything opens, but JARVIS can't reply.

## 2. Put it online

```sh
cd apps/worker
npx wrangler login
npx wrangler d1 create jarvis          # copy the database_id it prints into wrangler.jsonc
npm run db:remote
npx wrangler secret put SETUP_CODE
npx wrangler secret put CREDENTIALS_KEY
cd ../.. && npm run deploy
```

Keep `CREDENTIALS_KEY` safe. If you change it, Google has to be connected again.

**On your iPhone:** open the address in Safari, then Share → Add to Home Screen.

## 3. Give it a brain (OpenAI)

Create a key at https://platform.openai.com/api-keys and set a monthly spending limit while you are there.

- Locally: `OPENAI_API_KEY` in `.dev.vars`
- Online: `cd apps/worker && npx wrangler secret put OPENAI_API_KEY`

Choose the model in Settings; the list comes from your own account. The default is `DEFAULT_MODEL` in `wrangler.jsonc`.
If your account doesn't have it, JARVIS says so and you can pick another.

## 4. Connect Google (Gmail, Calendar, Contacts)

At https://console.cloud.google.com, in a new project:

1. **APIs & Services → Library:** enable the Gmail API, Google Calendar API and People API.
2. **OAuth consent screen:** choose External, fill in the names, and add your own address as a **test user**.
3. **Credentials → Create credentials → OAuth client ID → Web application.** Add these redirect URIs:
   - `http://localhost:8787/api/google/callback`
   - `https://<your JARVIS address>/api/google/callback`
4. Store the client ID and secret as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, the same way as the OpenAI key.
5. In JARVIS: **Settings → Connect**. Google warns that the app is unverified, which is expected for your own app.

While the Google app is in "Testing", Google ends access every 7 days and JARVIS asks you to reconnect. Moving the app to
"In production" avoids that, still with the warning.

## Siri, until there is an iPhone app

`POST /api/auth/login` with `{"email","password","device":"Shortcuts"}` returns a `token` to clients that aren't browsers. In Apple
Shortcuts, *Dictate Text → Get Contents of URL → Speak Text* can then `POST /api/chat` with the header `Authorization: Bearer <token>`
and the body `{"text": "…", "wait": true}`, and speak the `reply`. This has not been tried on a device. The token grants full access
to your JARVIS, so don't share the shortcut. You can revoke it under Devices.
