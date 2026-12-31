import { exports } from "cloudflare:workers";
import { vi } from "vitest";

export const ORIGIN = "https://jarvis.test";
const PASSWORD = "correct horse battery";

export class Client {
  constructor(public token: string, public email: string) {}
  async raw(path: string, method = "GET", json?: unknown, headers: Record<string, string> = {}) {
    return exports.default.fetch(new Request(`${ORIGIN}/api${path}`, {
      method, redirect: "manual", headers: { ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}), "Content-Type": "application/json", ...headers }, body: json === undefined ? undefined : JSON.stringify(json),
    }));
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async api(path: string, method = "GET", json?: unknown): Promise<any> {
    const res = await this.raw(path, method, json);
    const data = await res.json<{ error?: string }>();
    if (!res.ok) throw new Error(`${res.status} ${data.error}`);
    return data;
  }
  say = (text: string, conversationId?: string): Promise<{ conversationId: string; reply: string }> => this.api("/chat", "POST", { text, conversationId, wait: true });
}

let n = 0;
/** Every test gets its own account, so nothing leaks between tests. */
export async function signUp(): Promise<Client> {
  const email = `user${++n}-${crypto.randomUUID()}@example.com`;
  const c = new Client("", email);
  const res = await c.raw("/auth/register", "POST", { setupCode: "test-setup", email, password: PASSWORD, name: "Tony", timezone: "Europe/London" }, { "CF-Connecting-IP": email });
  c.token = (await res.json<{ token: string }>()).token;
  return c;
}

type Block = Record<string, unknown>;
export const say = (text: string, sources: { url: string; title: string }[] = []): Block => ({ type: "text", text, citations: sources.length ? sources.map((c) => ({ type: "web_search_result_location", cited_text: "x", encrypted_index: "x", ...c })) : null });
export const call = (name: string, args: unknown): Block => ({ type: "tool_use", id: `toolu_${crypto.randomUUID()}`, name, input: args });
export const think = (): Block => ({ type: "thinking", thinking: "", signature: "sig" });
export const webSearch = (id = "srvtoolu_1"): Block[] => [{ type: "server_tool_use", id, name: "web_search", input: { query: "q" } }, { type: "web_search_tool_result", tool_use_id: id, content: [] }];

export interface ModelRequest { system: string; messages: { role: string; content: string | (Block & { type: string })[] }[]; tools: { type?: string; name: string }[]; [key: string]: unknown }

/** The event stream Claude would send for these content blocks. */
export function sse(blocks: Block[], stop?: string): Response {
  const events: Block[] = [{ type: "message_start", message: { id: "msg", type: "message", role: "assistant", model: "m", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } }];
  blocks.forEach((b, index) => {
    const deltas: Block[] = b.type === "text" ? [{ type: "text_delta", text: b.text }, ...((b.citations as Block[] | null) ?? []).map((citation) => ({ type: "citations_delta", citation }))]
      : b.type === "tool_use" || b.type === "server_tool_use" ? [{ type: "input_json_delta", partial_json: JSON.stringify(b.input) }]
      : b.type === "thinking" ? [{ type: "signature_delta", signature: b.signature }] : [];
    const empty = b.type === "text" ? { text: "", citations: null } : "input" in b ? { input: {} } : b.type === "thinking" ? { signature: "" } : {};
    events.push({ type: "content_block_start", index, content_block: { ...b, ...empty } }, ...deltas.map((delta) => ({ type: "content_block_delta", index, delta })), { type: "content_block_stop", index });
  });
  events.push({ type: "message_delta", delta: { stop_reason: stop ?? (blocks.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn"), stop_sequence: null }, usage: { output_tokens: 5 } }, { type: "message_stop" });
  return new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), { headers: { "Content-Type": "text/event-stream" } });
}

type Turn = Block[] | ((r: ModelRequest) => Block[] | Response);
/** Plays Claude: each model request receives the next scripted reply. */
export function script(turns: Turn[], other?: (url: URL, init: Request) => Response | Promise<Response>) {
  const requests: ModelRequest[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.pathname !== "/v1/messages") {
      if (other) return other(url, request);
      throw new Error(`Unexpected request to ${url}`);
    }
    const body = await request.json<ModelRequest>();
    body.system = (body.system as unknown as { text: string }[]).map((b) => b.text).join("\n");
    requests.push(body);
    const turn = turns.shift();
    if (!turn) throw new Error("Model was called more often than scripted");
    const reply = typeof turn === "function" ? turn(body) : turn;
    return reply instanceof Response ? reply : sse(reply);
  });
  return requests;
}

/** Signs a user in to a pretend Google account through the real OAuth routes. */
export async function connectGoogle(c: Client, scopes = "openid email https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/contacts.readonly", expiresIn = 3600) {
  const { url } = await c.api("/google/connect", "POST");
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => String(input instanceof Request ? input.url : input).includes("userinfo")
    ? Response.json({ email: "tony@gmail.com" }) : Response.json({ access_token: "at-1", refresh_token: "rt-secret", expires_in: expiresIn, scope: scopes }));
  const res = await c.raw(`/google/callback?code=abc&state=${new URL(url).searchParams.get("state")}`);
  vi.unstubAllGlobals();
  return res.headers.get("Location");
}
