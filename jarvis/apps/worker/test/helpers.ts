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

type Item = Record<string, unknown>;
export const say = (text: string, citations: { url: string; title: string }[] = []): Item => ({ type: "message", id: "m", role: "assistant", status: "completed", content: [{ type: "output_text", text, annotations: citations.map((c) => ({ type: "url_citation", start_index: 0, end_index: 1, ...c })) }] });
export const call = (name: string, args: unknown): Item => ({ type: "function_call", id: `fc_${name}`, call_id: `call_${crypto.randomUUID()}`, name, arguments: JSON.stringify(args), status: "completed" });
export const webSearch = (): Item => ({ type: "web_search_call", id: "ws_1", status: "completed", action: { type: "search", query: "q" } });

export interface ModelRequest { instructions: string; input: { type?: string; role?: string; content?: string; output?: string }[]; tools: { type: string; name?: string }[] }

/** Plays OpenAI: each model request receives the next scripted list of output items. */
export function script(turns: (Item[] | ((r: ModelRequest) => Item[]))[], other?: (url: URL, init: Request) => Response | Promise<Response>) {
  const requests: ModelRequest[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.pathname !== "/v1/responses") {
      if (other) return other(url, request);
      throw new Error(`Unexpected request to ${url}`);
    }
    const body = await request.json<ModelRequest>();
    requests.push(body);
    const turn = turns.shift();
    if (!turn) throw new Error("Model was called more often than scripted");
    const output = typeof turn === "function" ? turn(body) : turn;
    const events: Item[] = output.flatMap((item): Item[] =>
      item.type === "message" ? [{ type: "response.output_text.delta", delta: (item.content as { text: string }[])[0]!.text }]
      : item.type === "web_search_call" ? [{ type: "response.output_item.added", item }, { type: "response.output_item.done", item }] : []);
    events.push({ type: "response.completed", response: { output, usage: { input_tokens: 10, output_tokens: 5 } } });
    return new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), { headers: { "Content-Type": "text/event-stream" } });
  });
  return requests;
}

/** Signs a user in to a pretend Google account through the real OAuth routes. */
export async function connectGoogle(c: Client, scopes = "openid email https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.compose https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/contacts.readonly", expiresIn = 3600) {
  const { url } = await c.api("/google/connect", "POST");
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => String(input instanceof Request ? input.url : input).includes("userinfo")
    ? Response.json({ email: "tony@gmail.com" }) : Response.json({ access_token: "at-1", refresh_token: "rt-secret", expires_in: expiresIn, scope: scopes }));
  const res = await c.raw(`/google/callback?code=abc&state=${new URL(url).searchParams.get("state")}`);
  vi.unstubAllGlobals();
  return res.headers.get("Location");
}
