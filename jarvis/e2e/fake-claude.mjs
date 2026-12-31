// Stand-in for the parts of Claude's API that JARVIS uses, so the whole app can be exercised without a key.
// It is scripted, not intelligent. Used only by e2e/smoke.mjs.
import { createServer } from "node:http";

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (t, citations = null) => ({ type: "text", text: t, citations });
const call = (name, input) => ({ type: "tool_use", id: `toolu_${Math.random()}`, name, input });

function reply(messages) {
  const said = messages.findLast((m) => m.role === "user" && typeof m.content === "string").content.toLowerCase();
  const blocks = messages.flatMap((m) => (typeof m.content === "string" ? [] : m.content));
  const ran = (name) => blocks.some((b) => b.type === "tool_use" && b.name === name);
  const last = () => JSON.parse(blocks.findLast((b) => b.type === "tool_result").content);
  if (said.includes("servo")) return ran("create_task") ? [text("Done. I've opened a **Robotics** project and added *Order servos* for Friday morning. Shall I add anything else to it?")]
    : ran("create_project") ? [call("create_task", { title: "Order servos", priority: "high", due: "2030-01-04T09:00", projectId: last().id })]
    : [call("create_project", { name: "Robotics", description: "Six-axis arm" })];
  if (said.includes("delete")) return ran("delete_task") ? [text("It's ready to go. Approve below, or simply say \"confirm\".")]
    : ran("list_tasks") ? [call("delete_task", { id: last()[0].id })] : [call("list_tasks", {})];
  if (said.includes("ski")) return [
    { type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: { query: "x" } }, { type: "web_search_tool_result", tool_use_id: "srvtoolu_1", content: [] },
    text("Bansko has the most varied terrain; Borovets is closest to Sofia. The snow record is my inference from two seasons, not a published figure.", [{ type: "web_search_result_location", url: "https://example.com/bansko", title: "Bansko ski area guide", cited_text: "", encrypted_index: "" }]),
  ];
  const files = () => [...new Set(JSON.stringify(blocks.findLast((b) => b.type === "tool_result").content).match(/\/[^"\\]*\.pdf/g))];
  if (said.includes("bills")) return ran("organise_computer_files") ? [text("Ready to move once you approve.")]
    : ran("search_computer_files") ? [call("organise_computer_files", { moves: files().map((from) => ({ from, to: from.replace(/([^/]+)$/, "Bills/$1") })) })]
    : [call("search_computer_files", { words: "bill" })];
  if (said.includes("run my tests")) return ran("run_computer_workflow") ? [text("Ready to run once you approve.")] : [call("run_computer_workflow", { workflow: "Run tests" })];
  if (said.includes("story")) return [text("Once upon a time. ".repeat(200))];
  return [text("Good evening. All systems are running smoothly, and nothing on fire for once.")];
}

createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  if (req.url.startsWith("/v1/models")) {
    res.setHeader("Content-Type", "application/json");
    const model = (id) => ({ id, type: "model", lifecycle: "active", capabilities: { thinking: { types: { adaptive: { supported: true } } } } });
    return res.end(JSON.stringify({ data: ["claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5"].map(model), has_more: false }));
  }
  const { messages } = JSON.parse(Buffer.concat(chunks));
  res.setHeader("Content-Type", "text/event-stream");
  const send = (e) => res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
  const blocks = reply(messages);
  send({ type: "message_start", message: { id: "msg", type: "message", role: "assistant", model: "m", content: [], stop_reason: null, usage: { input_tokens: 100, output_tokens: 0 } } });
  await pause(500);
  for (const [index, b] of blocks.entries()) {
    const delta = (d) => send({ type: "content_block_delta", index, delta: d });
    send({ type: "content_block_start", index, content_block: { ...b, ...(b.type === "text" ? { text: "", citations: null } : b.input ? { input: {} } : {}) } });
    if (b.type === "server_tool_use") await pause(700);
    if (b.input) delta({ type: "input_json_delta", partial_json: JSON.stringify(b.input) });
    if (b.type === "text") {
      for (const w of b.text.match(/\S+\s*/g)) { if (res.destroyed) return; delta({ type: "text_delta", text: w }); await pause(25); }
      for (const citation of b.citations ?? []) delta({ type: "citations_delta", citation });
    }
    send({ type: "content_block_stop", index });
  }
  send({ type: "message_delta", delta: { stop_reason: blocks.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn" }, usage: { output_tokens: 20 } });
  send({ type: "message_stop" });
  res.end();
}).listen(Number(process.env.PORT ?? 9099));
