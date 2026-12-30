// Stand-in for the parts of OpenAI's API that JARVIS uses, so the whole app can be exercised without a key.
// It is scripted, not intelligent. Used only by e2e/smoke.mjs.
import { createServer } from "node:http";
import { WebSocketServer } from "ws";

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (t, annotations = []) => ({ type: "message", id: "m", role: "assistant", status: "completed", content: [{ type: "output_text", text: t, annotations }] });
const call = (name, args) => ({ type: "function_call", id: `fc_${name}`, call_id: `c_${Math.random()}`, name, arguments: JSON.stringify(args), status: "completed" });
const ran = (input, name) => input.some((i) => i.type === "function_call" && i.name === name);

function reply(input) {
  const said = input.findLast((i) => i.role === "user").content.toLowerCase();
  if (said.includes("servo")) return ran(input, "create_project") ? ran(input, "create_task") ? [text("Done. I've opened a **Robotics** project and added *Order servos* for Friday morning. Shall I add anything else to it?")]
    : [call("create_task", { title: "Order servos", priority: "high", due: "2030-01-04T09:00", projectId: JSON.parse(input.findLast((i) => i.type === "function_call_output").output).id })] : [call("create_project", { name: "Robotics", description: "Six-axis arm" })];
  if (said.includes("delete")) return ran(input, "delete_task") ? [text("It's ready to go. Approve below, or simply say \"confirm\".")]
    : ran(input, "list_tasks") ? [call("delete_task", { id: JSON.parse(input.findLast((i) => i.type === "function_call_output").output)[0].id })] : [call("list_tasks", {})];
  if (said.includes("ski")) return [{ type: "web_search_call", id: "ws", status: "completed", action: { type: "search", query: "x" } }, text("Bansko has the most varied terrain; Borovets is closest to Sofia. The snow record is my inference from two seasons, not a published figure.", [{ type: "url_citation", start_index: 0, end_index: 5, url: "https://example.com/bansko", title: "Bansko ski area guide" }])];
  if (said.includes("story")) return [text("Once upon a time. ".repeat(200))];
  return [text("Good evening. All systems are running smoothly, and nothing on fire for once.")];
}

const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  if (req.url.endsWith("/models")) return res.end(JSON.stringify({ data: [{ id: "gpt-5.6-terra" }, { id: "gpt-5.6-sol" }, { id: "gpt-realtime-2.1" }] }));
  if (req.url.endsWith("/audio/transcriptions")) { res.setHeader("Content-Type", "application/json"); return res.end(JSON.stringify({ text: "Good evening, JARVIS." })); }
  const { input } = JSON.parse(Buffer.concat(chunks));
  res.setHeader("Content-Type", "text/event-stream");
  const send = (e) => res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
  const output = reply(input);
  await pause(500);
  for (const item of output) {
    if (item.type === "web_search_call") { send({ type: "response.output_item.added", item }); await pause(700); send({ type: "response.output_item.done", item }); }
    if (item.type === "message") for (const w of item.content[0].text.match(/\S+\s*/g)) { if (res.destroyed) return; send({ type: "response.output_text.delta", delta: w }); await pause(25); }
  }
  send({ type: "response.completed", response: { output, usage: { input_tokens: 100, output_tokens: 20 } } });
  res.end();
});

// Realtime speech: a wavering tone, delivered in chunks like the real service.
new WebSocketServer({ server }).on("connection", (ws) => {
  const send = (e) => ws.send(JSON.stringify(e));
  send({ type: "session.created" });
  ws.on("message", async (raw) => {
    const e = JSON.parse(raw);
    if (e.type === "session.update") send({ type: "session.updated" });
    if (e.type !== "response.create") return;
    for (let c = 0; c < 8; c++) {
      const pcm = Buffer.alloc(9600);
      for (let i = 0; i < 4800; i++) pcm.writeInt16LE(Math.round(Math.sin((c * 4800 + i) * 0.045) * 9000 * (0.5 + 0.5 * Math.sin((c * 4800 + i) / 900))), i * 2);
      send({ type: "response.output_audio.delta", delta: pcm.toString("base64") });
      await pause(40);
    }
    send({ type: "response.done", response: { status: "completed" } });
  });
});
server.listen(Number(process.env.PORT ?? 9099));
