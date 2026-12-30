import type { Env, Reply } from "./table.ts";

export { Table } from "./table.ts";

const MAX_BODY = 4096;
const CODE = /^[A-Z2-7]{12}$/;

const send = ({ status, body }: Reply) =>
  new Response(body, { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const error = (status: number, code: string) => send({ status, body: JSON.stringify({ code }) });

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

/**
 * POST /api/tables               open a table      {game, options?, bots?: "easy"|"medium"|"hard", friends?: boolean, seats?: number, clock?: seconds for a move}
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
export default {
  async fetch(request, env): Promise<Response> {
    const [api, tables, code, verb, round, hand, ...rest] = new URL(request.url).pathname.split("/").filter(Boolean);
    if (api !== "api" || tables !== "tables" || rest.length > 0 || (round !== undefined && verb !== "review")) return error(404, "notFound");
    const { method } = request;
    if (method !== "GET" && method !== "POST") return error(405, "badMethod");
    const body = method === "POST" ? await readBody(request) : "";
    if (body === null) return error(413, "tooLarge");

    if (method === "POST" && (code === undefined || verb === "join")) {
      // Cloudflare always sets this header. Only tests and local tools go without.
      const visitor = request.headers.get("cf-connecting-ip");
      if (visitor && !(await env.VISITORS.limit({ key: visitor })).success) return error(429, "tooMany");
    }

    if (code === undefined) {
      if (method !== "POST") return error(405, "badMethod");
      const { game, options, bots, friends, seats, clock } = parse(body);
      if (typeof game !== "string") return error(400, "unknownGame");
      const table = newCode();
      const opened = await env.TABLES.getByName(table).open({ game, options, bots, friends, seats, clock });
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
        return send(await table.join(parse(body).name));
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
  },
} satisfies ExportedHandler<Env>;
