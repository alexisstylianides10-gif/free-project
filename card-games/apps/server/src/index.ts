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
  const text = await request.text();
  return text.length > MAX_BODY ? null : text;
}

/**
 * POST /api/tables               open a table      {game, options?, bots?: "easy"|"medium"|"hard"}
 * POST /api/tables/:code/join    take a free seat
 * GET  /api/tables/:code         what I can see    (Authorization: Bearer token)
 * POST /api/tables/:code/actions make a move       {version, action}
 * GET  /api/tables/:code/live    WebSocket: my view after every move
 * GET  /api/tables/:code/hint    a suggested move and why, only when playing against bots
 * GET  /api/tables/:code/review/:hand    my mistakes in a finished hand, counting from 0
 */
export default {
  async fetch(request, env): Promise<Response> {
    const [api, tables, code, verb, hand, ...rest] = new URL(request.url).pathname.split("/").filter(Boolean);
    if (api !== "api" || tables !== "tables" || rest.length > 0 || (hand !== undefined && verb !== "review")) return error(404, "notFound");
    const body = request.method === "POST" ? await readBody(request) : "";
    if (body === null) return error(413, "tooLarge");

    if (code === undefined) {
      if (request.method !== "POST") return error(405, "badMethod");
      let input: { game?: unknown; options?: unknown; bots?: unknown } | null;
      try {
        input = JSON.parse(body);
      } catch {
        return error(400, "badRequest");
      }
      if (typeof input?.game !== "string") return error(400, "unknownGame");
      const table = newCode();
      const opened = await env.TABLES.getByName(table).open(input.game, input.options, input.bots);
      return opened.status === 201 ? send({ status: 201, body: JSON.stringify({ table }) }) : send(opened);
    }

    if (!CODE.test(code)) return error(404, "noTable");
    const table = env.TABLES.getByName(code);
    const token = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
    if (verb === "join" && request.method === "POST") return send(await table.join());
    if (verb === "actions" && request.method === "POST") return send(await table.act(token, body));
    if (verb === "live" && request.method === "GET") return table.fetch(request);
    if (verb === "hint" && request.method === "GET") return send(await table.hint(token));
    if (verb === "review" && request.method === "GET" && /^\d{1,3}$/.test(hand ?? "")) return send(await table.review(token, Number(hand)));
    if (verb === undefined && request.method === "GET") return send(await table.look(token));
    return error(404, "notFound");
  },
} satisfies ExportedHandler<Env>;
