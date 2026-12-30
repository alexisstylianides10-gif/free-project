import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { plainSignature } from "../src/passkey.ts";
import { toBase64Url } from "../src/crypto.ts";
import type { Env } from "../src/env.ts";
import { isReserved, isRude } from "../src/names.ts";
import { keeper } from "../src/keeper.ts";
import { tidy } from "../src/players.ts";
import { ORIGIN, Visitor, face, member } from "./phone.ts";

const { DB } = env as unknown as Env;
/** As if the last sign-in was longer ago. */
const grow = (minutes: number) => DB.prepare("UPDATE sessions SET proved = proved - ?1, seen = seen - ?1").bind(minutes * 60_000).run();
afterEach(() => void vi.restoreAllMocks());

describe("signing up", () => {
  it("opens an account with a passkey and gives a recovery code once", async () => {
    const maria = new Visitor();
    expect(await maria.call("GET", "/account")).toMatchObject({ status: 200, me: null, google: true });
    const made = await maria.signUp("Maria_1", { name: "  Μαρία  " });
    expect(made).toMatchObject({ status: 201, me: { username: "Maria_1", name: "Μαρία", face, language: "el", google: false, recovery: true } });
    expect(made.code).toMatch(/^([A-Z2-9]{5}-){3}[A-Z2-9]{5}$/);
    const cookie = made.headers.getSetCookie()[0];
    expect(cookie).toMatch(/^__Host-session=.{43}; Path=\/; .*HttpOnly; Secure; SameSite=Lax$/);
    const seen = await maria.call("GET", "/account");
    expect(seen.me.username).toBe("Maria_1");
    expect(seen.text).not.toContain(made.code);
  });

  it("stores no code and no session that could be used to sign in", async () => {
    const someone = await member();
    const all = JSON.stringify(await Promise.all(["users", "sessions", "passkeys", "tickets"].map((t) => DB.prepare(`SELECT * FROM ${t}`).all())));
    expect(all).not.toContain(someone.code);
    expect(all).not.toContain(someone.code.replaceAll("-", ""));
    expect(all).not.toContain(someone.cookies.get("__Host-session"));
  });

  it("refuses a name that is taken, also in other letters, before a passkey is made", async () => {
    await member("Giorgos");
    const late = new Visitor();
    expect(await late.challenge("gIORGOS")).toMatchObject({ status: 409, code: "usernameTaken" });
    expect(await late.signUp("GIORGOS")).toMatchObject({ status: 409, code: "usernameTaken" });
    for (const bad of ["ab", "Μαρία", "a b c", "x".repeat(17), 5, null]) expect(await late.challenge(bad as string)).toMatchObject({ status: 400, code: "badUsername" });
    for (const bad of ["Admin", "support_1", "MaLaKa99", "sh1tty"]) expect(await late.challenge(bad)).toMatchObject({ status: 400, code: "nameNotAllowed" });
    const both = await Promise.all([new Visitor().signUp("twins"), new Visitor().signUp("TWINS")]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it("wants the age, a name and a face made of our parts", async () => {
    const v = new Visitor();
    expect(await v.signUp("young", { adult: false })).toMatchObject({ status: 400, code: "tooYoung" });
    expect(await v.signUp("noname", { name: "\u200b " })).toMatchObject({ status: 400, code: "badName" });
    expect(await v.signUp("rude", { name: "Μαλάκας" })).toMatchObject({ status: 400, code: "nameNotAllowed" });
    expect(await v.signUp("noface", { face: { ...face, hair: "url(https://evil)" } })).toMatchObject({ status: 400, code: "badName" });
    expect(await v.signUp("nokey", { passkey: undefined })).toMatchObject({ status: 400, code: "signInFailed" });
  });

  it("knows rude and reserved names from harmless ones", () => {
    for (const name of ["ΓΑΜΏ", "m4lakas", "f.u.c.k", "Πούστης"]) expect(isRude(name)).toBe(true);
    for (const name of ["Μαρία", "Kyriakos", "Skatzos", "Ανδρέας"]) expect(isRude(name)).toBe(false);
    expect(isReserved("Admin1")).toBe(true);
    expect(isReserved("Bottas")).toBe(false);
  });
});

describe("passkeys", () => {
  it("signs in on a new browser and out again", async () => {
    const eleni = await member();
    const home = new Visitor();
    home.held = eleni.held;
    expect(await home.signIn()).toMatchObject({ status: 200, me: { username: eleni.username } });
    expect((await home.call("GET", "/account")).me.username).toBe(eleni.username);
    const old = new Map(home.cookies);
    expect((await home.call("POST", "/account/signout")).status).toBe(200);
    expect((await home.call("GET", "/account")).me).toBeNull();
    // The old cookie is worth nothing, even if someone kept it.
    home.cookies = old;
    expect((await home.call("GET", "/account")).me).toBeNull();
    expect((await eleni.call("GET", "/account")).me).not.toBeNull();
  });

  it("refuses a sign-in that is not exactly right", async () => {
    const nikos = await member();
    const thief = new Visitor();
    thief.held = nikos.held;
    for (const twist of [{ origin: "https://evil.example" }, { host: "evil.example" }, { flags: 0x01 }, { type: "webauthn.create" }, { challenge: "made-up" }]) {
      expect(await thief.signIn(twist)).toMatchObject({ status: 401, code: "signInFailed" });
    }
    const other = (await member()).held[0]!;
    expect(await thief.signIn({}, { id: nikos.held[0]!.id, pair: other.pair })).toMatchObject({ status: 401, code: "signInFailed" });
    expect(await thief.signIn({}, { id: "bm9ib2R5", pair: other.pair })).toMatchObject({ status: 401, code: "unknownPasskey" });
    expect((await thief.call("GET", "/account")).me).toBeNull();
    for (const junk of [{}, { passkey: null }, { passkey: { clientData: "%%%" } }, { passkey: { clientData: "bnVsbA" } }]) expect((await thief.call("POST", "/account/signin", junk)).status).toBe(401);
  });

  it("refuses the same answer twice, and an old question", async () => {
    const v = await member();
    const { challenge } = await v.challenge();
    const passkey = await v.sign(challenge, v.held[0]!);
    expect((await v.call("POST", "/account/signin", { passkey })).status).toBe(200);
    expect((await v.call("POST", "/account/signin", { passkey })).status).toBe(401);
    const late = await v.challenge();
    await DB.prepare("UPDATE tickets SET expires = expires - 600000").run();
    expect((await v.call("POST", "/account/signin", { passkey: await v.sign(late.challenge, v.held[0]!) })).status).toBe(401);
  });

  it("refuses a new passkey from another site or without its owner", async () => {
    for (const [i, twist] of [{ origin: "https://evil.example" }, { host: "evil.example" }, { flags: 0x41 }, { flags: 0x05 }, { type: "webauthn.get" }].entries()) {
      expect(await new Visitor().signUp(`broken${i}`, {}, twist)).toMatchObject({ status: 400, code: "signInFailed" });
    }
  });

  it("reads signatures of every length", async () => {
    const v = new Visitor();
    const { challenge } = await v.challenge();
    await v.create(challenge);
    for (let i = 0; i < 300; i++) {
      const { signature } = await v.sign(challenge, v.held[0]!);
      const der = Uint8Array.from(atob(signature.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
      expect(plainSignature(der)).toHaveLength(64);
      expect(plainSignature(der.subarray(0, der.length - 1))).toBeNull();
    }
  });

  it("adds and removes ways in, after a fresh sign-in only, and keeps the last one", async () => {
    const v = await member();
    const [first] = v.held;
    expect(await v.call("POST", "/account/remove-way-in", { id: first!.id })).toMatchObject({ status: 409, code: "lastWayIn" });
    const { challenge, passkeys, user } = await v.challenge();
    expect(passkeys).toEqual([first!.id]);
    expect(user).toBeTruthy();
    expect((await v.call("POST", "/account/passkeys", { passkey: await v.create(challenge) })).me.passkeys).toHaveLength(2);
    await grow(11);
    for (const [path, body] of [["passkeys", {}], ["remove-way-in", { id: first!.id }], ["recovery-code", {}], ["delete", {}]] as const) {
      expect(await v.call("POST", `/account/${path}`, body)).toMatchObject({ status: 403, code: "signInAgain" });
    }
    await v.signIn({}, v.held[1]);
    expect((await v.call("POST", "/account/remove-way-in", { id: first!.id })).me.passkeys).toHaveLength(1);
    expect(await v.signIn({}, first)).toMatchObject({ status: 401, code: "unknownPasskey" });
  });

  it("does not add a passkey made for someone else's account", async () => {
    const [a, b] = [await member(), await member()];
    const { challenge } = await a.challenge();
    expect((await b.call("POST", "/account/passkeys", { passkey: await b.create(challenge) })).status).toBe(400);
  });
});

describe("recovery and sessions", () => {
  it("lets the code in once, in any spelling, and gives a new one", async () => {
    const lost = await member();
    const found = new Visitor();
    expect(await found.call("POST", "/account/recover", { code: "AAAAA-BBBBB-CCCCC-DDDDD" })).toMatchObject({ status: 401, code: "wrongCode" });
    for (const junk of [undefined, "", {}, 7]) expect((await found.call("POST", "/account/recover", { code: junk })).status).toBe(401);
    const back = await found.call("POST", "/account/recover", { code: ` ${lost.code.toLowerCase().replaceAll("-", " ")} ` });
    expect(back).toMatchObject({ status: 200, me: { username: lost.username } });
    expect((await new Visitor().call("POST", "/account/recover", { code: lost.code })).status).toBe(401);
    expect((await new Visitor().call("POST", "/account/recover", { code: back.code })).status).toBe(200);
    // Back in, they can make a passkey on the new phone.
    const { challenge } = await found.challenge();
    expect((await found.call("POST", "/account/passkeys", { passkey: await found.create(challenge) })).status).toBe(200);
  });

  it("signs out everywhere", async () => {
    const v = await member();
    const other = new Visitor();
    other.held = v.held;
    await other.signIn();
    await v.call("POST", "/account/signout", { everywhere: true });
    expect((await other.call("GET", "/account")).me).toBeNull();
  });

  it("ends a session after 90 days, and keeps one that is used", async () => {
    const v = await member();
    await grow(2 * 24 * 60);
    expect((await v.call("GET", "/account")).headers.getSetCookie()).toHaveLength(1);
    expect((await v.call("GET", "/account")).headers.getSetCookie()).toHaveLength(0);
    await grow(91 * 24 * 60);
    expect((await v.call("GET", "/account")).me).toBeNull();
  });

  it("takes changes only from our own page", async () => {
    const v = await member();
    for (const origin of ["https://evil.example", "null", ""]) {
      expect(await v.call("POST", "/account/delete", {}, { origin })).toMatchObject({ status: 403, code: "badOrigin" });
      expect((await v.call("POST", "/friends/ask", { username: "maria_1" }, { origin })).status).toBe(403);
    }
    expect((await new Visitor().call("POST", "/account/delete")).status).toBe(401);
    expect((await v.call("PUT", "/account/profile")).status).toBe(405);
  });
});

describe("my data", () => {
  it("changes the profile, and nothing that was not offered", async () => {
    const v = await member();
    expect(await v.call("POST", "/account/profile", { name: "Νέο", face: { ...face, style: "bun" }, language: "en", username: "hacker", recovery: null })).toMatchObject({ me: { username: v.username, name: "Νέο", language: "en", recovery: true } });
    expect((await v.call("GET", "/account")).me.face.style).toBe("bun");
  });

  it("deletes everything, in every table", async () => {
    const [gone, friend] = [await member("leaving"), await member("staying")];
    await gone.call("POST", "/friends/ask", { username: "staying" });
    await friend.call("POST", "/friends/accept", { username: "leaving" });
    const { id } = (await DB.prepare("SELECT id FROM users WHERE key = 'leaving'").first<{ id: string }>())!;
    await DB.batch([
      DB.prepare("INSERT INTO stats VALUES (?, 'xeri', 'bots', 1, 1, 1, 1)").bind(id),
      DB.prepare("INSERT INTO games VALUES ('T.1', 'xeri', 1, 'easy', '[]', '[]', '[]', '[]', 1)"),
      DB.prepare("INSERT INTO plays VALUES (?, 1, 'T.1', 0, 1500, 1600)").bind(id),
      DB.prepare("INSERT INTO ratings VALUES (?, 'xeri', 1600, 90, 0.06, 5, 1, 1)").bind(id),
      DB.prepare("INSERT INTO leaves VALUES (?, 1)").bind(id),
      DB.prepare("INSERT INTO busy VALUES (?, 'T.2', 1)").bind(id),
      DB.prepare("INSERT INTO google VALUES ('g-leaving', ?)").bind(id),
      DB.prepare("INSERT INTO invitations VALUES (?1, 'x', 'T', 'xeri', 1), ('x', ?1, 'T', 'xeri', 1)").bind(id),
      DB.prepare("INSERT INTO requests VALUES (?1, 'x', 1, 0), ('x', ?1, 1, 0)").bind(id),
    ]);
    const data = await gone.call("GET", "/account/data");
    expect(data).toMatchObject({ status: 200, account: { username: "leaving" }, friends: ["staying"] });
    expect(data.text).not.toContain(id);
    expect((await gone.call("POST", "/account/delete")).status).toBe(200);
    const { results: tables } = await DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '%migrations' AND name NOT LIKE '\\_%' ESCAPE '\\'").all<{ name: string }>();
    expect(tables.length).toBeGreaterThanOrEqual(14);
    for (const { name } of tables) expect(JSON.stringify((await DB.prepare(`SELECT * FROM ${name}`).all()).results), name).not.toContain(id);
    expect(await DB.prepare("SELECT 1 FROM games WHERE id = 'T.1'").first()).toBeNull();
    expect((await gone.call("GET", "/account")).me).toBeNull();
    expect((await friend.call("GET", "/friends")).friends).toEqual([]);
    expect(await gone.signIn()).toMatchObject({ status: 401 });
  });

  it("cleans up what is old, and only that", async () => {
    const [old, active] = [await member("dusty"), await member("active")];
    await DB.prepare("UPDATE users SET seen = 0 WHERE key = 'dusty'").run();
    await old.challenge();
    await tidy(env as unknown as Env, Date.now() + 20 * 60_000);
    expect(await DB.prepare("SELECT 1 FROM tickets").first()).toBeNull();
    expect((await old.call("GET", "/players/dusty")).status).toBe(404);
    expect((await active.call("GET", "/account")).me).not.toBeNull();
  });
});

it("cleans up every week by itself, from the first account on", async () => {
  await member("first_one");
  const one = keeper(env as unknown as Env);
  const next = () => runInDurableObject(one, (_, ctx) => ctx.storage.getAlarm());
  const planned = (await next())!;
  expect(planned - Date.now()).toBeGreaterThan(6 * 86_400_000);
  await member("second_one");
  expect(await next()).toBe(planned);
  await DB.prepare("INSERT INTO tickets VALUES ('old', 'x', '{}', 1)").run();
  expect(await runDurableObjectAlarm(one)).toBe(true);
  expect(await DB.prepare("SELECT 1 FROM tickets WHERE id = 'old'").first()).toBeNull();
  expect(await next()).toBeGreaterThan(Date.now());
});

describe("Google", () => {
  /** Goes to Google and back. `sub` is who they are there. */
  async function trip(v: Visitor, sub: string, twist: Record<string, unknown> = {}, back = v) {
    const start = await v.call("GET", "/account/google");
    const url = new URL(start.headers.get("location"));
    expect(start.status).toBe(302);
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("scope")).toBe("openid");
    const claims = { iss: "https://accounts.google.com", aud: "our-app", exp: Date.now() / 1000 + 60, nonce: url.searchParams.get("nonce"), sub, ...twist };
    const token = `x.${toBase64Url(new TextEncoder().encode(JSON.stringify(claims)))}.x`;
    const google = vi.spyOn(globalThis, "fetch").mockImplementation(async (to, init) => {
      expect(String(to)).toBe("https://oauth2.googleapis.com/token");
      const sent = init!.body as URLSearchParams;
      const verifier = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sent.get("code_verifier")!));
      expect(toBase64Url(verifier)).toBe(url.searchParams.get("code_challenge"));
      return Response.json({ id_token: token });
    });
    const path = `/account/google/callback?code=abc&state=${twist.state ?? url.searchParams.get("state")}`;
    const end = await back.call("GET", path);
    google.mockRestore();
    return { to: end.headers.get("location") as string, path };
  }

  it("opens an account and signs in to it later", async () => {
    const v = new Visitor();
    expect((await trip(v, "g1")).to).toBe("/?account=newcomer");
    expect((await v.call("GET", "/account")).me).toBeNull();
    const made = await v.call("POST", "/account/signup", { username: "googler", name: "G", face, language: "en", adult: true });
    expect(made).toMatchObject({ status: 201, code: null, me: { google: true, passkeys: [], recovery: false } });
    const later = new Visitor();
    expect((await trip(later, "g1")).to).toBe("/?account=signedIn");
    expect((await later.call("GET", "/account")).me.username).toBe("googler");
  });

  it("refuses answers that are not for us, not now, or not for this browser", async () => {
    for (const twist of [{ aud: "other-app" }, { iss: "https://evil.example" }, { exp: 1 }, { nonce: "old" }, { sub: "" }, { state: "made-up" }]) {
      expect((await trip(new Visitor(), "g2", twist)).to).toBe("/?account=googleFailed");
    }
    // A link with someone else's trip must not sign this browser in to their account.
    expect((await trip(new Visitor(), "g1", {}, new Visitor())).to).toBe("/?account=googleFailed");
    const v = new Visitor();
    const { path } = await trip(v, "g3");
    expect((await v.call("GET", path)).headers.get("location")).toBe("/?account=googleFailed");
  });

  it("adds Google to an account, unless it belongs to another", async () => {
    const v = await member();
    expect((await trip(v, "g1")).to).toBe("/?account=googleTaken");
    expect((await trip(v, "g4")).to).toBe("/?account=googleAdded");
    expect((await v.call("GET", "/account")).me).toMatchObject({ google: true });
    // Now the passkey may go.
    expect((await v.call("POST", "/account/remove-way-in", { id: v.held[0]!.id })).me.passkeys).toEqual([]);
    await grow(11);
    expect((await v.call("POST", "/account/delete")).code).toBe("signInAgain");
    expect((await trip(v, "g4")).to).toBe("/?account=signedInAgain");
    expect((await v.call("POST", "/account/delete")).status).toBe(200);
  });

  it("needs a fresh sign-in to add Google", async () => {
    const v = await member();
    await grow(11);
    expect((await trip(v, "g5")).to).toBe("/?account=signInAgain");
    expect((await v.call("GET", "/account")).me.google).toBe(false);
  });
});

it("keeps every reply out of caches", async () => {
  expect((await new Visitor().call("GET", "/account")).headers.get("cache-control")).toBe("no-store");
  expect(ORIGIN).toBe("https://x");
});
