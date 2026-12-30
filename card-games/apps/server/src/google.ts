import { digest, fromBase64Url, randomToken, toBase64Url } from "./crypto.ts";
import type { Env } from "./env.ts";
import { type Me, cookie, newSession, newTicket, readCookie, useTicket } from "./sessions.ts";

/** Ties the trip to Google to this browser, so nobody can finish someone else's sign-in. */
const TRIP = "__Host-trip";
/** Someone from Google who still has to choose a username. */
export const NEWCOMER = "__Host-newcomer";

interface Trip {
  verifier: string;
  nonce: string;
  browser: string;
  /** Adds Google to this account instead of signing in. */
  link: string | null;
}

export const hasGoogle = (env: Env) => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

const go = (to: string, cookies: string[] = []) => {
  const headers = new Headers({ location: to, "cache-control": "no-store" });
  for (const c of cookies) headers.append("set-cookie", c);
  return new Response(null, { status: 302, headers });
};
const callback = (origin: string) => `${origin}/api/account/google/callback`;

/** Sends the browser to Google. We ask only who they are, not for their name, email or photo. */
export async function toGoogle(origin: string, env: Env, me: Me | null): Promise<Response> {
  const [verifier, nonce, browser] = [randomToken(), randomToken(16), randomToken()];
  const trip: Trip = { verifier, nonce, browser: await digest(browser), link: me?.id ?? null };
  const state = await newTicket(env, "trip", trip, 10);
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!,
    redirect_uri: callback(origin),
    response_type: "code",
    scope: "openid",
    state,
    nonce,
    code_challenge: toBase64Url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return go(url.href, [cookie(TRIP, browser, 600)]);
}

/** Google's number for the person, or null. */
async function personFrom(code: string, origin: string, env: Env, trip: Trip): Promise<string | null> {
  const answer = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID!,
      client_secret: env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: callback(origin),
      grant_type: "authorization_code",
      code_verifier: trip.verifier,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!answer.ok) return null;
  // The token comes straight from Google over HTTPS, so its signature need not be checked again.
  const { id_token } = await answer.json<{ id_token?: string }>();
  const claims = fromBase64Url(id_token?.split(".")[1]);
  if (!claims) return null;
  const { iss, aud, exp, nonce, sub } = JSON.parse(new TextDecoder().decode(claims));
  const good = ["https://accounts.google.com", "accounts.google.com"].includes(iss) && aud === env.GOOGLE_CLIENT_ID && exp * 1000 > Date.now() && nonce === trip.nonce;
  return good && typeof sub === "string" && sub ? sub : null;
}

/** Back from Google. The page reads the result from the address. */
export async function fromGoogle(request: Request, env: Env, me: Me | null): Promise<Response> {
  const { origin, searchParams } = new URL(request.url);
  const trip = await useTicket<Trip>(env, "trip", searchParams.get("state"));
  const done = (result: string, cookies: string[] = []) => go(`/?account=${result}`, [cookie(TRIP, "", 0), ...cookies]);
  const code = searchParams.get("code");
  if (!trip || !code || trip.browser !== (await digest(readCookie(request, TRIP)))) return done("googleFailed");
  // Signed out, or in as someone else, since the trip began.
  if (trip.link && trip.link !== me?.id) return done("googleFailed");
  const sub = await personFrom(code, origin, env, trip).catch(() => null);
  if (!sub) return done("googleFailed");

  const known = await env.DB.prepare("SELECT user_id FROM google WHERE sub = ?").bind(sub).first<{ user_id: string }>();
  if (trip.link && known?.user_id !== trip.link) {
    if (known) return done("googleTaken");
    // Adding a way in needs a fresh sign-in, or a borrowed phone would be enough to take the account.
    if (!me!.fresh) return done("signInAgain");
    await env.DB.prepare("INSERT INTO google (sub, user_id) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET sub = excluded.sub").bind(sub, trip.link).run();
    return done("googleAdded");
  }
  if (known) {
    const session = await newSession(env, known.user_id);
    await env.DB.batch([session.insert, ...(me ? [env.DB.prepare("DELETE FROM sessions WHERE hash = ?").bind(me.session)] : [])]);
    return done(trip.link ? "signedInAgain" : "signedIn", [session.cookie]);
  }
  return done("newcomer", [cookie(NEWCOMER, await newTicket(env, "newcomer", { sub }, 30), 1800)]);
}
