import { parsePortrait } from "@cards/core";
import { digest, newRecoveryCode, randomToken, readRecoveryCode } from "./crypto.ts";
import { type Env, type Reply, reply } from "./env.ts";
import { NEWCOMER, hasGoogle } from "./google.ts";
import { cleanName, isReserved, isRude, isUsername } from "./names.ts";
import { type Passkey, challengeOf, isSignedBy, newPasskey } from "./passkey.ts";
import { cardOf, historyOf, removeUser, statsOf } from "./players.ts";
import { ratingsOf } from "./ranked.ts";
import { type Me, SESSION, type User, cookie, newSession, newTicket, readCookie, useTicket } from "./sessions.ts";

type Input = Record<string, unknown>;

const MAX_PASSKEYS = 10;
const LANGUAGES = ["el", "en"];
const signedOut = cookie(SESSION, "", 0);
const signInAgain = () => reply(403, { code: "signInAgain" });

/** Everything my own screen shows. */
async function myself(env: Env, me: User) {
  const [passkeys, google] = await env.DB.batch([
    env.DB.prepare("SELECT id, added FROM passkeys WHERE user_id = ? ORDER BY added").bind(me.id),
    env.DB.prepare("SELECT 1 FROM google WHERE user_id = ?").bind(me.id),
  ]);
  return {
    ...cardOf(me),
    language: me.language,
    since: me.since,
    passkeys: passkeys!.results as { id: string; added: number }[],
    google: google!.results.length > 0,
    recovery: me.recovery !== null,
  };
}

export const look = async (env: Env, me: Me | null): Promise<Reply> => reply(200, { google: hasGoogle(env), me: me && (await myself(env, me)) }, me?.cookies);

async function wrongUsername(env: Env, username: unknown): Promise<Reply | null> {
  if (!isUsername(username)) return reply(400, { code: "badUsername" });
  if (isRude(username) || isReserved(username)) return reply(400, { code: "nameNotAllowed" });
  const taken = await env.DB.prepare("SELECT 1 FROM users WHERE key = ?").bind(username.toLowerCase()).first();
  return taken ? reply(409, { code: "usernameTaken" }) : null;
}

/**
 * Something new for a passkey to sign. With a username, also checks that it is
 * free, because a passkey made for a name we refuse would stay on the phone.
 */
export async function challenge(env: Env, me: Me | null, { username }: Input): Promise<Reply> {
  const wrong = username === undefined ? null : await wrongUsername(env, username);
  if (wrong) return wrong;
  const user = me?.id ?? randomToken(16);
  const mine = me ? (await env.DB.prepare("SELECT id FROM passkeys WHERE user_id = ?").bind(me.id).all<{ id: string }>()).results : [];
  return reply(200, { challenge: await newTicket(env, "challenge", { user }), user, passkeys: mine.map((p) => p.id) });
}

const readProfile = ({ name, face }: Input) => {
  const clean = cleanName(name);
  const portrait = parsePortrait(face);
  if (!clean || !portrait) return { refused: reply(400, { code: "badName" }) };
  if (isRude(clean)) return { refused: reply(400, { code: "nameNotAllowed" }) };
  return { name: clean, face: JSON.stringify(portrait) };
};

const addPasskey = (env: Env, user: string, { id, key, alg }: Passkey) =>
  env.DB.prepare("INSERT INTO passkeys (id, user_id, key, alg, added) VALUES (?, ?, ?, ?, ?)").bind(id, user, key, alg, Date.now());

/** A passkey the browser has just made, and the account number it was made for. */
async function readNewPasskey(env: Env, input: unknown, url: URL) {
  const ticket = await useTicket<{ user: string }>(env, "challenge", challengeOf(input, "webauthn.create", url.origin));
  const passkey = ticket && (await newPasskey(input, url.hostname));
  return passkey ? { passkey, user: ticket.user } : null;
}

/** Opens an account, with a passkey or after coming from Google. */
export async function signUp(request: Request, env: Env, input: Input): Promise<Reply> {
  const { username, language, passkey, adult } = input;
  if (adult !== true) return reply(400, { code: "tooYoung" });
  const wrong = await wrongUsername(env, username);
  if (wrong) return wrong;
  const profile = readProfile(input);
  if (profile.refused) return profile.refused;

  const made = passkey ? await readNewPasskey(env, passkey, new URL(request.url)) : null;
  const newcomer = passkey ? null : await useTicket<{ sub: string }>(env, "newcomer", readCookie(request, NEWCOMER));
  if (!made && !newcomer) return reply(400, { code: "signInFailed" });

  const id = made?.user ?? randomToken(16);
  // Google can give the account back. Someone with only a passkey needs another way in.
  const code = made ? newRecoveryCode() : null;
  const user: User = {
    id, username: username as string, name: profile.name, face: JSON.parse(profile.face), language: LANGUAGES.includes(language as string) ? (language as string) : "en",
    since: new Date().toISOString().slice(0, 7), recovery: code && (await digest(readRecoveryCode(code))),
  };
  const session = await newSession(env, id);
  try {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO users (id, username, key, name, face, language, since, seen, recovery) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(
        id, user.username, user.username.toLowerCase(), user.name, profile.face, user.language, user.since, Date.now(), user.recovery,
      ),
      made ? addPasskey(env, id, made.passkey) : env.DB.prepare("INSERT INTO google (sub, user_id) VALUES (?, ?)").bind(newcomer!.sub, id),
      session.insert,
    ]);
  } catch (e) {
    if (/UNIQUE constraint failed: users\.key/.test(String(e))) return reply(409, { code: "usernameTaken" });
    if (/UNIQUE constraint failed/.test(String(e))) return reply(409, { code: "signInFailed" });
    throw e;
  }
  return reply(201, { me: await myself(env, user), code }, [session.cookie, cookie(NEWCOMER, "", 0)]);
}

const findById = async (env: Env, id: string) => {
  const row = await env.DB.prepare("SELECT id, username, name, face, language, since, recovery FROM users WHERE id = ?").bind(id).first<Omit<User, "face"> & { face: string }>();
  return row && ({ ...row, face: JSON.parse(row.face) } as User);
};

/** Starts a new session and ends the one this browser had. */
async function enter(env: Env, me: Me | null, user: User, extra: { code?: string } = {}, more: D1PreparedStatement[] = []): Promise<Reply> {
  const session = await newSession(env, user.id);
  await env.DB.batch([...more, session.insert, ...(me ? [env.DB.prepare("DELETE FROM sessions WHERE hash = ?").bind(me.session)] : [])]);
  return reply(200, { me: await myself(env, user), ...extra }, [session.cookie]);
}

export async function signIn(request: Request, env: Env, me: Me | null, { passkey }: Input): Promise<Reply> {
  const { origin, hostname } = new URL(request.url);
  const failed = reply(401, { code: "signInFailed" });
  if (!(await useTicket(env, "challenge", challengeOf(passkey, "webauthn.get", origin)))) return failed;
  const id = (passkey as Input).id;
  const known = typeof id === "string" ? await env.DB.prepare("SELECT id, user_id, key, alg FROM passkeys WHERE id = ?").bind(id).first<Passkey & { user_id: string }>() : null;
  if (!known) return reply(401, { code: "unknownPasskey" });
  if (!(await isSignedBy(passkey, known, hostname))) return failed;
  const user = await findById(env, known.user_id);
  return user ? enter(env, me, user) : failed;
}

/** Signs in with the recovery code, which works once. A new one takes its place. */
export async function recover(env: Env, me: Me | null, input: Input): Promise<Reply> {
  const given = await digest(readRecoveryCode(input.code));
  const code = newRecoveryCode();
  const next = await digest(readRecoveryCode(code));
  const row = await env.DB.prepare("UPDATE users SET recovery = ? WHERE recovery = ? RETURNING id").bind(next, given).first<{ id: string }>();
  const user = row && (await findById(env, row.id));
  return user ? enter(env, me, user, { code }) : reply(401, { code: "wrongCode" });
}

export async function signOut(env: Env, me: Me | null, everywhere: boolean): Promise<Reply> {
  if (me) await (everywhere ? env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(me.id) : env.DB.prepare("DELETE FROM sessions WHERE hash = ?").bind(me.session)).run();
  return reply(200, {}, [signedOut]);
}

export async function change(env: Env, me: Me, input: Input): Promise<Reply> {
  const profile = readProfile(input);
  if (profile.refused) return profile.refused;
  const language = LANGUAGES.includes(input.language as string) ? (input.language as string) : me.language;
  await env.DB.prepare("UPDATE users SET name = ?, face = ?, language = ? WHERE id = ?").bind(profile.name, profile.face, language, me.id).run();
  return reply(200, { me: await myself(env, { ...me, name: profile.name, face: JSON.parse(profile.face), language }) });
}

export async function morePasskeys(request: Request, env: Env, me: Me, { passkey }: Input): Promise<Reply> {
  if (!me.fresh) return signInAgain();
  const made = await readNewPasskey(env, passkey, new URL(request.url));
  if (!made || made.user !== me.id) return reply(400, { code: "signInFailed" });
  if ((await myself(env, me)).passkeys.length >= MAX_PASSKEYS) return reply(409, { code: "tooManyPasskeys" });
  try {
    await addPasskey(env, me.id, made.passkey).run();
  } catch (e) {
    if (/UNIQUE constraint failed/.test(String(e))) return reply(409, { code: "signInFailed" });
    throw e;
  }
  return reply(200, { me: await myself(env, me) });
}

/** Takes away a passkey, or Google. The last way in stays. */
export async function removeWayIn(env: Env, me: Me, id: unknown): Promise<Reply> {
  if (!me.fresh) return signInAgain();
  const { passkeys, google } = await myself(env, me);
  if (passkeys.length + (google ? 1 : 0) < 2) return reply(409, { code: "lastWayIn" });
  await (id === "google" ? env.DB.prepare("DELETE FROM google WHERE user_id = ?").bind(me.id) : env.DB.prepare("DELETE FROM passkeys WHERE user_id = ? AND id = ?").bind(me.id, String(id))).run();
  return reply(200, { me: await myself(env, me) });
}

export async function newCode(env: Env, me: Me): Promise<Reply> {
  if (!me.fresh) return signInAgain();
  const code = newRecoveryCode();
  const recovery = await digest(readRecoveryCode(code));
  await env.DB.prepare("UPDATE users SET recovery = ? WHERE id = ?").bind(recovery, me.id).run();
  return reply(200, { me: await myself(env, { ...me, recovery }), code });
}

/** One file with everything we store about the person. Others appear only by their public names. */
export async function download(env: Env, me: Me): Promise<Reply> {
  const people = async (sql: string) => (await env.DB.prepare(`SELECT u.username ${sql}`).bind(me.id).all<{ username: string }>()).results.map((r) => r.username);
  const [account, stats, ratings, games, friends, asked, asking] = await Promise.all([
    myself(env, me), statsOf(env, me.id), ratingsOf(env, me.id), historyOf(env, me.id),
    people("FROM friends f JOIN users u ON u.id = f.friend_id WHERE f.user_id = ?"),
    people("FROM requests r JOIN users u ON u.id = r.to_id WHERE r.from_id = ?"),
    people("FROM requests r JOIN users u ON u.id = r.from_id WHERE r.to_id = ?"),
  ]);
  return reply(200, { account, stats, ratings, games, friends, asked, asking });
}

export async function remove(env: Env, me: Me): Promise<Reply> {
  if (!me.fresh) return signInAgain();
  await removeUser(env, me.id);
  return reply(200, {}, [signedOut]);
}
