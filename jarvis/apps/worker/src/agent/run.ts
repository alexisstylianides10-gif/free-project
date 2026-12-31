import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { audit } from "../lib/db";
import { googleStatus, GoogleError } from "../google/oauth";
import type { ApprovalRow } from "../lib/db";
import type { Approval, Citation, ClientAction, Memory, MessageMeta, Status, Step, User } from "../shared";
import { claudeKey } from "./key";
import { clockPrompt, systemPrompt } from "./prompt";
import { recall } from "./store";
import { ToolError, type Tool, type ToolContext } from "./tool";
import { ReadFile } from "../lib/files";
import { findTool, permitted, TOOLS } from "./tools";

const MAX_STEPS = 16;
const MAX_TOKENS = 64_000;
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
export interface RunResult { text: string; meta: MessageMeta; stopped: boolean; tainted: boolean; inputTokens: number; outputTokens: number }

export async function claude(env: Env, apiKey?: string): Promise<Anthropic> {
  apiKey ??= await claudeKey(env);
  if (!apiKey) throw new RunError("I have no Claude key, so I can't think just yet. Add one in Settings, under Connections.");
  return new Anthropic({ apiKey, baseURL: env.ANTHROPIC_BASE_URL, maxRetries: 2 });
}

async function history(env: Env, userId: string, conversationId: string): Promise<Anthropic.MessageParam[]> {
  const { results } = await env.DB.prepare("SELECT role, kind, content FROM messages WHERE conversation_id = ? AND user_id = ? AND kind <> 'error' AND trim(content) <> '' ORDER BY created_at DESC, rowid DESC LIMIT 60")
    .bind(conversationId, userId).all<{ role: "user" | "assistant"; kind: string; content: string }>();
  const messages: Anthropic.MessageParam[] = [];
  let size = 0;
  for (const m of results) {
    size += m.content.length;
    if (size > HISTORY_CHARS && messages.length) break;
    // Server records are replayed with assistant authority only: they can quote text written by third parties.
    messages.unshift({ role: m.role, content: m.kind === "event" ? `[Server record] ${m.content}` : m.content });
  }
  // Claude requires the first message to be the user's; trimming can leave a reply at the front.
  while (messages[0]?.role === "assistant") messages.shift();
  return messages;
}

/** Everything Claude needs to know before it answers. */
export interface RunContext { client: Anthropic; messages: Anthropic.MessageParam[]; memories: Memory[]; google: Status["google"] }
/** Fetched side by side, because every trip to the database delays the reply. `said` is the user's message, when it is known already. */
export async function loadContext(env: Env, user: User, conversationId: string, said?: string): Promise<RunContext> {
  const past = history(env, user.id, conversationId);
  const about = async () => {
    if (!user.settings.permissions.memory) return [];
    const last = said ?? (await past).findLast((m) => m.role === "user")?.content;
    return recall(env, user.id, typeof last === "string" ? last : "");
  };
  const [client, messages, memories, google] = await Promise.all([claude(env), past, about(), googleStatus(env, user.id)]);
  return { client, messages, memories, google };
}
/** Live conversation trades depth for speed. Haiku answers fastest without reasoning first; the others always reason, so they are asked to be brief about it. */
const manner = (model: string, voice: boolean): Pick<Anthropic.MessageStreamParams, "thinking" | "output_config" | "max_tokens"> => !voice
  ? { thinking: { type: "adaptive" }, output_config: { effort: "medium" }, max_tokens: MAX_TOKENS }
  : { thinking: { type: model.includes("haiku") ? "disabled" : "adaptive" }, output_config: { effort: "low" }, max_tokens: 16_000 };

const toolSpec = (t: Tool): Anthropic.Tool => ({ name: t.name, description: t.description, input_schema: z.toJSONSchema(t.schema, { io: "input" }) as Anthropic.Tool.InputSchema });

/**
 * Prepares the conversation for web search being taken away. Claude ties its reasoning to the exact tool list it was
 * produced under and rejects it once that list changes, so reasoning so far is dropped (all of it, which is allowed).
 * A search that was requested but has not run is dropped too: there is no longer a tool to run it.
 */
export function withoutWebSearch(messages: Anthropic.MessageParam[]): Anthropic.MessageParam[] {
  const answered = new Set(messages.flatMap((m) => typeof m.content === "string" ? [] : m.content.flatMap((b) => b.type === "web_search_tool_result" || b.type === "web_fetch_tool_result" ? [b.tool_use_id] : [])));
  return messages.flatMap((m) => {
    if (m.role !== "assistant" || typeof m.content === "string") return [m];
    const content = m.content.filter((b) => b.type !== "thinking" && b.type !== "redacted_thinking" && !(b.type === "server_tool_use" && !answered.has(b.id)));
    return content.length ? [{ ...m, content }] : [];
  });
}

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

/** A tool's result as Claude receives it. Files it can look at directly go as they are. */
function toolContent(result: unknown, untrusted: boolean | undefined): Anthropic.ToolResultBlockParam["content"] {
  const wrap = (data: unknown) => JSON.stringify((untrusted ? { untrusted: true, data } : data) ?? null).slice(0, 80_000);
  if (!(result instanceof ReadFile)) return wrap(result);
  const { name, content } = result;
  if ("text" in content) return wrap({ name, ...content });
  const { data, mediaType } = content, note = { type: "text", text: wrap({ name, note: "The file follows." }) } as const;
  return [note, mediaType === "application/pdf"
    ? { type: "document", source: { type: "base64", media_type: mediaType, data } }
    : { type: "image", source: { type: "base64", media_type: mediaType, data } }];
}

export function publicMessage(error: unknown): string {
  if (error instanceof ToolError || error instanceof GoogleError || error instanceof RunError) return error.message;
  if (error instanceof Anthropic.APIError) {
    console.error(JSON.stringify({ event: "claude.error", status: error.status, type: error.type, error: error.message }));
    if (error instanceof Anthropic.AuthenticationError) return "Claude rejected the API key. Put a new one in Settings.";
    if (error.type === "billing_error" || /credit balance/i.test(error.message)) return "The Claude account is out of credit. Top it up in the Claude Console.";
    if (error instanceof Anthropic.RateLimitError) return "Claude says the account is over its rate limit. Try again shortly.";
    if (error instanceof Anthropic.NotFoundError) return "Claude does not recognise the selected model. Choose another in Settings.";
    if (error.type === "overloaded_error") return "Claude is overloaded at the moment. Try again shortly.";
    return `Claude could not complete the request (${error.status ?? error.type ?? "connection failed"}).`;
  }
  console.error(JSON.stringify({ event: "unexpected_error", error: error instanceof Error ? error.stack : String(error) }));
  return "Something went wrong on the server. The details are in its logs.";
}

/** What Claude is sent at the start of a run. */
function opening(user: User, { memories, google, messages }: RunContext, voice: boolean) {
  const researchAllowed = user.settings.permissions.research > 0;
  const model = voice ? user.settings.voiceModel : user.settings.model;
  // The clock comes last and alone, so that what precedes it can be reused from one message to the next.
  const system: Anthropic.TextBlockParam[] = [{ type: "text", text: systemPrompt(user, memories, google, researchAllowed, voice), cache_control: { type: "ephemeral" } }, { type: "text", text: clockPrompt(user) }];
  // The tool definitions never vary between messages, so they are cached across them.
  const specs: Anthropic.ToolUnion[] = TOOLS.filter((t) => permitted(t, user.settings, google.services)).map(toolSpec);
  if (specs.length) specs[specs.length - 1] = { ...specs.at(-1)!, cache_control: { type: "ephemeral" } } as Anthropic.Tool;
  // "direct" keeps Claude from filtering results with code execution: JARVIS runs no arbitrary code, even remotely.
  const webSearch: Anthropic.WebSearchTool20260318 = { type: "web_search_20260318", name: "web_search", allowed_callers: ["direct"], max_uses: 8, user_location: { type: "approximate", timezone: user.settings.timezone } };
  // Claude can only open addresses that already appear in the conversation, which is what stops it from composing one.
  const webFetch: Anthropic.WebFetchTool20260318 = { type: "web_fetch_20260318", name: "web_fetch", allowed_callers: ["direct"], max_uses: 8, max_content_tokens: 30_000, citations: { enabled: true } };
  return { specs, researchAllowed, request: { model, system, messages, ...manner(model, voice), cache_control: { type: "ephemeral" }, tools: researchAllowed ? [...specs, webSearch, webFetch] : specs } satisfies Anthropic.MessageStreamParams };
}

/** Claude's reply to words the user has probably finished saying. It only writes: no tool runs until a run takes it over. */
export interface HeadStart { events: AsyncIterator<Anthropic.MessageStreamEvent>; message(): Promise<Anthropic.Message>; drop(): void }
export function headStart(user: User, context: RunContext): HeadStart {
  const stream = context.client.messages.stream(opening(user, context, true).request);
  stream.done().catch(() => {}); // reported by whoever takes it over
  return { events: stream[Symbol.asyncIterator](), message: () => stream.finalMessage(), drop: () => stream.abort() };
}

export async function runAgent(env: Env, user: User, conversationId: string, runId: string, hooks: RunHooks, signal: AbortSignal, { voice = false, context, opensItself, early }: { voice?: boolean; context?: RunContext; opensItself?: boolean; early?: HeadStart } = {}): Promise<RunResult> {
  context ??= await loadContext(env, user, conversationId);
  const { client } = context, { specs, researchAllowed, request } = opening(user, context, voice);
  let messages = [...context.messages];
  const steps: Step[] = [], citations = new Map<string, Citation>(), actions: ClientAction[] = [], approvalIds: string[] = [];
  let text = "", tainted = false, readPrivate = false, inputTokens = 0, outputTokens = 0;
  const step = (s: Step) => { steps.push(s); hooks.steps(steps); return s; };
  const settle = (s: Step, status: Step["status"]) => { s.status = status; hooks.steps(steps); };
  const finish = (stopped: boolean): RunResult => ({
    text: text.trim(), stopped, tainted, inputTokens, outputTokens,
    meta: { ...(steps.length ? { steps } : {}), ...(citations.size ? { citations: [...citations.values()] } : {}), ...(approvalIds.length ? { approvalIds } : {}), ...(actions.length ? { actions } : {}), ...(stopped ? { stopped } : {}) },
  });

  let webAllowed = researchAllowed;
  const pages: Citation[] = []; // opened with web_fetch
  const searches = new Map<string, Step>(); // a search can start in one response and finish in the next

  for (let turn = 0; turn < MAX_STEPS; turn++) {
    if (signal.aborted) return finish(true);
    // Once private mail, events or contacts are in context, live web access is withdrawn for the rest of the run,
    // so a malicious message cannot use a search to carry that data out.
    if (webAllowed && readPrivate) {
      webAllowed = false;
      messages = withoutWebSearch(messages);
      for (const s of searches.values()) if (s.status === "running") settle(s, "failed");
    }
    let response: Anthropic.Message;
    try {
      const begun = turn === 0 ? early : undefined;
      if (begun) signal.addEventListener("abort", () => begun.drop());
      const stream = begun ? null : client.messages.stream({ ...request, messages, tools: webAllowed ? request.tools : specs }, { signal });
      const events = begun ? { [Symbol.asyncIterator]: () => begun.events } : stream!;
      let apart = true; // whether something other than text came between the last words and the next
      for await (const event of events) {
        if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
          const lead = apart && text ? "\n\n" : "";
          apart = false;
          text += lead + event.delta.text;
          hooks.delta(lead + event.delta.text);
        } else if (event.type === "content_block_start") {
          const block = event.content_block;
          if (block.type !== "text") apart = true;
          if (block.type === "server_tool_use") searches.set(block.id, step({ tool: block.name, label: block.name === "web_fetch" ? "Reading a web page" : "Searching the web", status: "running" }));
          else if (block.type === "web_search_tool_result" || block.type === "web_fetch_tool_result") {
            if (block.type === "web_fetch_tool_result" && block.content.type === "web_fetch_result") pages.push({ url: block.content.url, title: block.content.content.title ?? block.content.url });
            tainted = true;
            const s = searches.get(block.tool_use_id);
            if (s) settle(s, Array.isArray(block.content) || block.content.type === "web_fetch_result" ? "done" : "failed");
          }
        }
      }
      response = await (begun ? begun.message() : stream!.finalMessage());
    } catch (error) {
      if (signal.aborted) return finish(true);
      throw error;
    }
    if (signal.aborted) return finish(true);

    const { usage } = response;
    inputTokens += usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
    outputTokens += usage.output_tokens;
    for (const block of response.content) {
      if (block.type !== "text") continue;
      for (const c of block.citations ?? []) if (c.type === "web_search_result_location") citations.set(c.url, { url: c.url, title: c.title ?? c.url });
        else if (c.type === "char_location" || c.type === "page_location") {
          // Citations of an opened page name its title, not its address.
          const page = pages.find((p) => p.title === c.document_title);
          if (page) citations.set(page.url, page);
        }
    }
    // Tools run only on "tool_use": any other ending can leave a call half-written.
    switch (response.stop_reason) {
      case "end_turn": case "stop_sequence": return finish(false);
      case "tool_use": case "pause_turn": break;
      case "refusal": throw new RunError("Claude declined that request under its safety rules. Rephrasing it may help.");
      case "max_tokens": case "model_context_window_exceeded": throw new RunError("The reply was cut short because it grew too long.");
      default: throw new RunError(`Claude stopped unexpectedly (${response.stop_reason ?? "no reason given"}).`);
    }
    // Everything goes back unchanged, including reasoning, which Claude needs between steps.
    messages.push({ role: "assistant", content: response.content });
    if (response.stop_reason === "pause_turn") continue;
    const calls = response.content.filter((b) => b.type === "tool_use");
    const results: Anthropic.ToolResultBlockParam[] = [];

    // Sequential on purpose: an earlier call may taint the run and so change what a later one needs approval for.
    for (const call of calls) {
      const t = findTool(call.name);
      const s = step({ tool: call.name, label: t?.label ?? call.name, status: "running" });
      let reply: Anthropic.ToolResultBlockParam["content"], failed = false;
      try {
        if (signal.aborted) throw new ToolError("Stopped by the user before this ran");
        if (!t) throw new ToolError("There is no such tool");
        const ctx: ToolContext = { env, user, conversationId, tainted, citations: [...citations.values()], offer: (a) => actions.push(a), opensItself: opensItself && !tainted };
        const outcome = await execute(t, call.input, ctx, false);
        if ("held" in outcome) {
          const now = Date.now(), id = crypto.randomUUID();
          await hooks.approval({ id, conversationId, tool: t.name, title: outcome.held!.title, details: outcome.held!.details, createdAt: now, expiresAt: now + APPROVAL_MS, args: JSON.stringify(outcome.args) });
          approvalIds.push(id);
          settle(s, "awaiting_approval");
          reply = JSON.stringify({ status: "awaiting_approval", note: "Not done yet. The user has been shown the details and must approve." });
        } else {
          if (t.untrusted) tainted = true;
          if (t.private || (t.requires && t.level === 1)) readPrivate = true;
          if (t.level > 1) hooks.changed(t);
          settle(s, "done");
          reply = toolContent(outcome.result, t.untrusted);
        }
      } catch (error) {
        settle(s, "failed");
        failed = true;
        reply = JSON.stringify({ error: publicMessage(error) });
      }
      results.push({ type: "tool_result", tool_use_id: call.id, content: reply, ...(failed ? { is_error: true } : {}) });
    }
    messages.push({ role: "user", content: results });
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
