import OpenAI from "openai";
import type { FunctionTool, ResponseInputItem, ResponseOutputItem, WebSearchTool } from "openai/resources/responses/responses";
import { z } from "zod";
import { audit } from "../lib/db";
import { googleStatus, GoogleError } from "../google/oauth";
import type { ApprovalRow } from "../lib/db";
import type { Approval, Citation, ClientAction, MessageMeta, Step, User } from "../shared";
import { systemPrompt } from "./prompt";
import { recall } from "./store";
import { ToolError, type Tool, type ToolContext } from "./tool";
import { findTool, permitted, TOOLS } from "./tools";

const MAX_STEPS = 16;
const HISTORY_CHARS = 48_000;
const APPROVAL_MS = 24 * 3600_000;

/** A failure whose message is written for the user. */
export class RunError extends Error {}

export interface RunHooks {
  delta(text: string): void;
  steps(steps: Step[]): void;
  approval(approval: Omit<Approval, "status" | "result"> & { args: string }): Promise<void>;
  changed(t: Tool): void;
}
export interface RunResult { text: string; meta: MessageMeta; stopped: boolean; inputTokens: number; outputTokens: number }

export function openai(env: Env): OpenAI {
  if (!env.OPENAI_API_KEY) throw new RunError("I have no OpenAI API key, so I can't think just yet. Add OPENAI_API_KEY to the server; docs/SETUP.md shows how.");
  return new OpenAI({ apiKey: env.OPENAI_API_KEY, baseURL: env.OPENAI_BASE_URL, maxRetries: 2 });
}

async function history(env: Env, conversationId: string): Promise<ResponseInputItem[]> {
  const { results } = await env.DB.prepare("SELECT role, kind, content FROM messages WHERE conversation_id = ? AND kind <> 'error' ORDER BY created_at DESC, rowid DESC LIMIT 60")
    .bind(conversationId).all<{ role: "user" | "assistant"; kind: string; content: string }>();
  const items: ResponseInputItem[] = [];
  let size = 0;
  for (const m of results) {
    size += m.content.length;
    if (size > HISTORY_CHARS && items.length) break;
    // Server records are replayed with assistant authority only: they can quote text written by third parties.
    items.unshift({ role: m.role, content: m.kind === "event" ? `[Server record] ${m.content}` : m.content });
  }
  return items;
}

const toolSpec = (t: Tool): FunctionTool => ({ type: "function", name: t.name, description: t.description, parameters: z.toJSONSchema(t.schema, { io: "input" }) as Record<string, unknown>, strict: false });

/** Validates, authorises and runs one tool. The only path by which any tool executes. */
export async function execute(t: Tool, rawArgs: unknown, ctx: ToolContext, approved: boolean): Promise<{ held: Awaited<ReturnType<NonNullable<Tool["confirm"]>>>; args: unknown } | { result: unknown }> {
  const { services } = await googleStatus(ctx.env, ctx.user.id);
  if (!permitted(t, ctx.user.settings, services)) {
    await audit(ctx.env, ctx.user.id, t.name, "denied");
    throw new ToolError("The user's settings do not permit this, or the service is not connected.");
  }
  const parsed = t.schema.safeParse(rawArgs);
  if (!parsed.success) throw new ToolError(`Invalid arguments: ${z.prettifyError(parsed.error)}`);
  if (!approved) {
    const held = await t.confirm?.(parsed.data, ctx);
    if (held) { await audit(ctx.env, ctx.user.id, t.name, "pending"); return { held, args: parsed.data }; }
  }
  try {
    const result = await t.run(parsed.data, ctx);
    await audit(ctx.env, ctx.user.id, t.name, "ok", approved ? "approved by user" : "");
    return { result };
  } catch (error) {
    await audit(ctx.env, ctx.user.id, t.name, "failed", publicMessage(error));
    throw error;
  }
}

export function publicMessage(error: unknown): string {
  if (error instanceof ToolError || error instanceof GoogleError || error instanceof RunError) return error.message;
  if (error instanceof OpenAI.APIError) {
    if (error.status === 401) return "OpenAI rejected the API key. Check OPENAI_API_KEY on the server.";
    if (error.status === 429) return "OpenAI says the account is over its rate limit or out of credit.";
    if (error.status === 404) return "OpenAI does not recognise the selected model. Choose another in Settings.";
    return `OpenAI could not complete the request (${error.status ?? "connection failed"}).`;
  }
  console.error(JSON.stringify({ event: "unexpected_error", error: error instanceof Error ? error.stack : String(error) }));
  return "Something went wrong on the server. The details are in its logs.";
}

export async function runAgent(env: Env, user: User, conversationId: string, runId: string, hooks: RunHooks, signal: AbortSignal): Promise<RunResult> {
  const client = openai(env);
  const input = await history(env, conversationId);
  const lastUser = input.findLast((m) => "role" in m && m.role === "user");
  const [memories, google] = await Promise.all([
    user.settings.permissions.memory ? recall(env, user.id, lastUser && "content" in lastUser ? String(lastUser.content) : "") : [],
    googleStatus(env, user.id),
  ]);
  const researchAllowed = user.settings.permissions.research > 0;
  const tools = TOOLS.filter((t) => permitted(t, user.settings, google.services));
  const model = user.settings.model;
  const instructions = systemPrompt(user, memories, google, researchAllowed);

  const steps: Step[] = [], citations = new Map<string, Citation>(), actions: ClientAction[] = [], approvalIds: string[] = [];
  let text = "", tainted = false, readPrivate = false, inputTokens = 0, outputTokens = 0;
  const step = (s: Step) => { steps.push(s); hooks.steps(steps); return s; };
  const settle = (s: Step, status: Step["status"]) => { s.status = status; hooks.steps(steps); };
  const finish = (stopped: boolean): RunResult => ({
    text: text.trim(), stopped, inputTokens, outputTokens,
    meta: { ...(steps.length ? { steps } : {}), ...(citations.size ? { citations: [...citations.values()] } : {}), ...(approvalIds.length ? { approvalIds } : {}), ...(actions.length ? { actions } : {}), ...(stopped ? { stopped } : {}) },
  });

  for (let turn = 0; turn < MAX_STEPS; turn++) {
    if (signal.aborted) return finish(true);
    // Once private mail, events or contacts are in context, live web access is withdrawn for the rest of the run,
    // so a malicious message cannot use a search to carry that data out.
    const webSearch: WebSearchTool[] = researchAllowed && !readPrivate ? [{ type: "web_search", user_location: { type: "approximate", timezone: user.settings.timezone } }] : [];
    let output: ResponseOutputItem[] | undefined;
    const searches = new Map<string, Step>();
    try {
      const stream = await client.responses.create({
        model, instructions, input, stream: true, store: false, parallel_tool_calls: true,
        tools: [...tools.map(toolSpec), ...webSearch],
        // Reasoning has to be handed back between steps because nothing is stored at OpenAI.
        ...(/^(gpt-[5-9]|o\d)/.test(model) ? { include: ["reasoning.encrypted_content" as const] } : {}),
      }, { signal });
      let started = false;
      for await (const event of stream) {
        if (event.type === "response.output_text.delta") {
          const lead = !started && text ? "\n\n" : "";
          started = true;
          text += lead + event.delta;
          hooks.delta(lead + event.delta);
        } else if (event.type === "response.output_item.added" && event.item.type === "web_search_call") {
          searches.set(event.item.id, step({ tool: "web_search", label: "Searching the web", status: "running" }));
        } else if (event.type === "response.output_item.done" && event.item.type === "web_search_call") {
          tainted = true;
          const s = searches.get(event.item.id);
          if (s) settle(s, event.item.status === "failed" ? "failed" : "done");
        } else if (event.type === "response.completed") {
          output = event.response.output;
          inputTokens += event.response.usage?.input_tokens ?? 0;
          outputTokens += event.response.usage?.output_tokens ?? 0;
        } else if (event.type === "response.failed") {
          throw new RunError(`OpenAI could not finish the reply: ${event.response.error?.message ?? "no reason given"}`);
        } else if (event.type === "response.incomplete") {
          throw new RunError(`The reply was cut short by OpenAI (${event.response.incomplete_details?.reason ?? "unknown reason"}).`);
        } else if (event.type === "error") {
          throw new RunError(`OpenAI reported an error: ${event.message}`);
        }
      }
    } catch (error) {
      if (signal.aborted) return finish(true);
      throw error;
    }
    if (signal.aborted) return finish(true);
    if (!output) throw new RunError("The connection to OpenAI closed before the reply was finished.");

    for (const item of output) {
      if (item.type !== "message") continue;
      for (const part of item.content) {
        if (part.type === "refusal") { text += part.refusal; hooks.delta(part.refusal); continue; }
        for (const a of part.annotations) if (a.type === "url_citation") citations.set(a.url, { url: a.url, title: a.title });
      }
    }
    const calls = output.filter((i) => i.type === "function_call");
    if (!calls.length) return finish(false);
    input.push(...(output as ResponseInputItem[]));

    // Sequential on purpose: an earlier call may taint the run and so change what a later one needs approval for.
    for (const call of calls) {
      const t = findTool(call.name);
      const s = step({ tool: call.name, label: t?.label ?? call.name, status: "running" });
      let reply: unknown;
      try {
        if (signal.aborted) throw new ToolError("Stopped by the user before this ran");
        if (!t) throw new ToolError("There is no such tool");
        let args: unknown;
        try { args = JSON.parse(call.arguments || "{}"); } catch { throw new ToolError("Arguments were not valid JSON"); }
        const ctx: ToolContext = { env, user, conversationId, tainted, citations: [...citations.values()], offer: (a) => actions.push(a) };
        const outcome = await execute(t, args, ctx, false);
        if ("held" in outcome) {
          const now = Date.now(), id = crypto.randomUUID();
          await hooks.approval({ id, conversationId, tool: t.name, title: outcome.held!.title, details: outcome.held!.details, createdAt: now, expiresAt: now + APPROVAL_MS, args: JSON.stringify(outcome.args) });
          approvalIds.push(id);
          settle(s, "awaiting_approval");
          reply = { status: "awaiting_approval", note: "Not done yet. The user has been shown the details and must approve." };
        } else {
          if (t.untrusted) tainted = true;
          if (t.requires && t.level === 1) readPrivate = true;
          if (t.level > 1) hooks.changed(t);
          settle(s, "done");
          reply = t.untrusted ? { untrusted: true, data: outcome.result } : outcome.result;
        }
      } catch (error) {
        settle(s, "failed");
        reply = { error: publicMessage(error) };
      }
      input.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify(reply ?? null).slice(0, 80_000) });
    }
  }
  const note = `${text ? "\n\n" : ""}I've reached the limit of ${MAX_STEPS} steps for one request, so I have stopped here. Ask me to continue if you'd like me to carry on.`;
  text += note;
  hooks.delta(note);
  return finish(false);
}

/** Runs the exact arguments the user approved. */
export async function executeApproved(env: Env, user: User, row: ApprovalRow): Promise<unknown> {
  const t = findTool(row.tool);
  if (!t) throw new ToolError("There is no such tool");
  const outcome = await execute(t, JSON.parse(row.args), { env, user, conversationId: row.conversation_id, tainted: false, citations: [], offer: () => {} }, true);
  return "result" in outcome ? outcome.result : null;
}
