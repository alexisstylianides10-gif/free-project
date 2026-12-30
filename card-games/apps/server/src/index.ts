import * as accounts from "./accounts.ts";
import { type Env, type Reply, reply } from "./env.ts";
import { fromGoogle, hasGoogle, toGoogle } from "./google.ts";
import { keeper } from "./keeper.ts";
import { isUsername } from "./names.ts";
import * as players from "./players.ts";
import { type Me, whoIs } from "./sessions.ts";

export { Keeper } from "./keeper.ts";
export { Table } from "./table.ts";

const MAX_BODY = 4096;
const CODE = /^[A-Z2-7]{12}$/;

function send({ status, body, cookies = [] }: Reply) {
  const headers = new Headers({ "content-type": "application/json", "cache-control": "no-store" });
  for (const c of cookies) headers.append("set-cookie", c);
  return new Response(body, { status, headers });
}
const error = (status: number, code: string) => send(reply(status, { code }));

/** 60 random bits, so tables cannot be found by guessing. */
function newCode() {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  return [...crypto.getRandomValues(new Uint8Array(12))].map((b) => alphabet[b % 32]).join("");
}

async function readBody(request: Request): Promise<string | null> {
  if (Number(request.headers.get("content-length")) > MAX_BODY) return null;
  const bytes = await request.arrayBuffer();
  return bytes.byteLength > MAX_BODY ? null : new TextDecoder().decode(bytes);
}

/** The JSON object in a request body. Anything else counts as an empty one. */
function parse(body: string): Record<string, unknown> {
  try {
    const input: unknown = JSON.parse(body);
    return typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Cloudflare always sets this header. Only tests and local tools go without. */
const addressOf = (request: Request) => request.headers.get("cf-connecting-ip");

async function isRushing(request: Request, env: Env): Promise<boolean> {
  const visitor = addressOf(request);
  return visitor !== null && !(await env.VISITORS.limit({ key: visitor })).success;
}

/**
 * Accounts use a cookie, so requests that change something must come from our own page.
 *
 * GET  /api/account                  who I am, and whether Google can be used
 * GET  /api/account/data             everything stored about me
 * GET  /api/account/google           goes to Google and comes back to /api/account/google/callback
 * POST /api/account/challenge        for a passkey to sign   {username?: checked if given}
 * POST /api/account/signup           {username, name, face, language, adult, passkey?}
 * POST /api/account/signin           {passkey}
 * POST /api/account/recover          {code}
 * POST /api/account/signout          {everywhere?}
 * POST /api/account/profile          {name, face, language}
 * POST /api/account/passkeys         {passkey}               needs a fresh sign-in, like the next three
 * POST /api/account/remove-way-in    {id: a passkey, or "google"}
 * POST /api/account/recovery-code    a new one
 * POST /api/account/delete
 */
async function accountApi(request: Request, env: Env, path: string[]): Promise<Response> {
  const [verb = "", more] = path;
  if (path.length > (verb === "google" ? 2 : 1)) return error(404, "notFound");
  const url = new URL(request.url);

  if (request.method === "GET") {
    const me = await whoIs(request, env);
    if (verb === "") return send(await accounts.look(env, me));
    if (verb === "data") return me ? send(await accounts.download(env, me)) : error(401, "signedOut");
    if (verb === "google" && hasGoogle(env)) {
      if (await isRushing(request, env)) return error(429, "tooMany");
      if (more === undefined) return toGoogle(url.origin, env, me);
      if (more === "callback") return fromGoogle(request, env, me);
    }
    return error(404, "notFound");
  }

  if (request.method !== "POST") return error(405, "badMethod");
  if (request.headers.get("origin") !== url.origin) return error(403, "badOrigin");
  const body = await readBody(request);
  if (body === null) return error(413, "tooLarge");
  const input = parse(body);
  if (["challenge", "signup", "signin", "recover"].includes(verb) && (await isRushing(request, env))) return error(429, "tooMany");
  const me = await whoIs(request, env);
  switch (verb) {
    case "challenge":
      return send(await accounts.challenge(env, me, input));
    case "signup":
      // Whatever happens to the clean-up, the person gets their account. The next one tries again.
      await keeper(env).wake().catch((e) => console.error(e));
      return send(await accounts.signUp(request, env, input));
    case "signin":
      return send(await accounts.signIn(request, env, me, input));
    case "recover":
      return send(await accounts.recover(env, me, input));
    case "signout":
      return send(await accounts.signOut(env, me, input.everywhere === true));
  }
  if (!me) return error(401, "signedOut");
  switch (verb) {
    case "profile":
      return send(await accounts.change(env, me, input));
    case "passkeys":
      return send(await accounts.morePasskeys(request, env, me, input));
    case "remove-way-in":
      return send(await accounts.removeWayIn(env, me, input.id));
    case "recovery-code":
      return send(await accounts.newCode(env, me));
    case "delete":
      return send(await accounts.remove(env, me));
  }
  return error(404, "notFound");
}

/**
 * GET  /api/players/:username           a profile with its stats, for anyone
 * GET  /api/players/:username/history   finished games, for them and their friends
 * GET  /api/friends                     friends, requests and invitations
 * POST /api/friends/ask | accept | decline | remove | dismiss   {username}
 * POST /api/friends/invite              {username, table}
 */
async function peopleApi(request: Request, env: Env, [what, who, more, ...rest]: string[]): Promise<Response> {
  if (rest.length > 0) return error(404, "notFound");
  const me = await whoIs(request, env);
  if (what === "friends" && who === undefined && request.method === "GET") return me ? send(await players.friends(env, me)) : error(401, "signedOut");

  const post = request.method === "POST";
  if (post && request.headers.get("origin") !== new URL(request.url).origin) return error(403, "badOrigin");
  const looker = me?.id ?? addressOf(request);
  if (looker && !(await env.LOOKUPS.limit({ key: looker })).success) return error(429, "tooMany");

  if (what === "players") {
    if (post || !isUsername(who)) return error(404, "noPlayer");
    const them = await players.findUser(env, who);
    if (!them) return error(404, "noPlayer");
    if (more === undefined) return send(await players.profile(env, me, them));
    return more === "history" ? send(await players.history(env, me, them)) : error(404, "notFound");
  }

  if (!post || more !== undefined) return error(404, "notFound");
  if (!me) return error(401, "signedOut");
  const body = await readBody(request);
  if (body === null) return error(413, "tooLarge");
  const { username, table } = parse(body);
  const them = isUsername(username) ? await players.findUser(env, username) : null;
  if (!them) return error(404, "noPlayer");
  switch (who) {
    case "ask":
      return send(await players.ask(env, me, them));
    case "accept":
      return send(await players.accept(env, me, them));
    case "decline":
      return send(await players.decline(env, me, them));
    case "remove":
      return send(await players.unfriend(env, me, them));
    case "dismiss":
      return send(await players.dismiss(env, me, them));
    case "invite":
      return typeof table === "string" && CODE.test(table) ? send(await players.invite(env, me, them, table)) : error(404, "noTable");
  }
  return error(404, "notFound");
}

/** Without the database, for example when the day's free share is used up, people still play as guests. */
async function memberOf(request: Request, env: Env) {
  const me: Me | null = await whoIs(request, env).catch(() => null);
  return me && { id: me.id, card: players.cardOf(me) };
}

/**
 * POST /api/tables               open a table      {game, options?, bots?: "easy"|"medium"|"hard", friends?: boolean, seats?: number, clock?: seconds for a move, ranked?: boolean}
 * GET  /api/tables/:code/invite  who is there, for someone with the link
 * POST /api/tables/:code/join    take a seat       {name} at a table for friends
 *
 * The rest needs the token that join returned (Authorization: Bearer token):
 * GET  /api/tables/:code         what I can see
 * POST /api/tables/:code/sit     change seats before the game    {seat}
 * POST /api/tables/:code/start   start the first game (host), or another one when it is over (anyone)
 * POST /api/tables/:code/remove  take someone out (host)         {seat}
 * POST /api/tables/:code/back    move for myself again, after bots did it for me
 * POST /api/tables/:code/react   show everyone a reaction       {reaction}
 * POST /api/tables/:code/leave   give up my seat
 * POST /api/tables/:code/actions make a move       {version, action}
 * GET  /api/tables/:code/live    WebSocket: my view after every change
 * GET  /api/tables/:code/hint    a suggested move and why, only when playing against bots
 * GET  /api/tables/:code/review/:round/:hand    my mistakes in a finished hand. Rounds count from 1, hands from 0
 */
async function tablesApi(request: Request, env: Env): Promise<Response> {
  const [api, tables, code, verb, round, hand, ...rest] = new URL(request.url).pathname.split("/").filter(Boolean);
  if (api !== "api" || tables !== "tables" || rest.length > 0 || (round !== undefined && verb !== "review")) return error(404, "notFound");
  const { method } = request;
  if (method !== "GET" && method !== "POST") return error(405, "badMethod");
  const body = method === "POST" ? await readBody(request) : "";
  if (body === null) return error(413, "tooLarge");

  if (method === "POST" && (code === undefined || verb === "join")) {
    if (await isRushing(request, env)) return error(429, "tooMany");
  }

  if (code === undefined) {
    if (method !== "POST") return error(405, "badMethod");
    const { game, options, bots, friends, seats, clock, ranked } = parse(body);
    if (typeof game !== "string") return error(400, "unknownGame");
    const table = newCode();
    const opened = await env.TABLES.getByName(table).open({ game, options, bots, friends, seats, clock, ranked });
    return opened.status === 201 ? send({ status: 201, body: JSON.stringify({ table }) }) : send(opened);
  }

  if (!CODE.test(code)) return error(404, "noTable");
  const table = env.TABLES.getByName(code);
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  switch (`${method} ${verb ?? ""}`) {
    case "GET ":
      return send(await table.look(token));
    case "GET invite":
      return send(await table.invite());
    case "POST join":
      return send(await table.join(parse(body).name, await memberOf(request, env)));
    case "POST sit":
      return send(await table.sit(token, parse(body).seat));
    case "POST start":
      return send(await table.start(token));
    case "POST remove":
      return send(await table.remove(token, parse(body).seat));
    case "POST back":
      return send(await table.back(token));
    case "POST react":
      return send(await table.react(token, parse(body).reaction));
    case "POST leave":
      return send(await table.leave(token));
    case "POST actions":
      return send(await table.act(token, body));
    case "GET live":
      return table.fetch(request);
    case "GET hint":
      return send(await table.hint(token));
    case "GET review":
      if (/^\d{1,4}$/.test(round ?? "") && /^\d{1,3}$/.test(hand ?? "")) return send(await table.review(token, Number(round), Number(hand)));
  }
  return error(404, "notFound");
}

export default {
  async fetch(request, env): Promise<Response> {
    const [api, area, ...path] = new URL(request.url).pathname.split("/").filter(Boolean);
    if (api !== "api") return error(404, "notFound");
    if (area !== "account" && area !== "players" && area !== "friends") return tablesApi(request, env);
    try {
      return area === "account" ? await accountApi(request, env, path) : await peopleApi(request, env, [area, ...path]);
    } catch (e) {
      console.error(e);
      return error(503, "accountsDown");
    }
  },
} satisfies ExportedHandler<Env>;
