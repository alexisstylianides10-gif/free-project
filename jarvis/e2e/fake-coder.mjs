// Plays Claude's side for the real Claude Code: it writes a page, checks it, asks to delete a file, and sums up.
import { createServer } from "node:http";

const turns = [
  [{ type: "text", text: "I'll make the page first." }, { type: "tool_use", name: "Write", input: { file_path: `${process.env.PROJECT}/index.html`, content: "<h1>Café Aphrodite</h1>\n<p>Open 8 to 6</p>\n" } }],
  [{ type: "tool_use", name: "Bash", input: { command: "ls -la", description: "Look at the result" } }],
  [{ type: "text", text: "The old draft isn't needed any more." }, { type: "tool_use", name: "Bash", input: { command: "rm draft.txt", description: "Remove the draft" } }],
  [{ type: "text", text: "Your café page is ready. Open **index.html** in the project folder to see it." }],
];
createServer((req, res) => {
  let body = "";
  req.on("data", (d) => { body += d; }).on("end", () => {
    if (!req.url.includes("/v1/messages") || req.url.includes("count_tokens")) return void res.writeHead(404, { "Content-Type": "application/json" }).end("{}");
    const q = JSON.parse(body), n = q.messages.filter((m) => m.role === "assistant").length;
    const content = (q.tools?.length ?? 0) > 3 ? turns[n] ?? [{ type: "text", text: "Done." }] : [{ type: "text", text: "ok" }];
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    send("message_start", { message: { id: `msg_${Date.now()}`, type: "message", role: "assistant", model: q.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 2000, output_tokens: 1 } } });
    content.forEach((c, index) => {
      const text = c.type === "text";
      send("content_block_start", { index, content_block: text ? { type: "text", text: "" } : { type: "tool_use", id: `toolu_${Date.now()}${index}`, name: c.name, input: {} } });
      send("content_block_delta", { index, delta: text ? { type: "text_delta", text: c.text } : { type: "input_json_delta", partial_json: JSON.stringify(c.input) } });
      send("content_block_stop", { index });
    });
    send("message_delta", { delta: { stop_reason: content.some((c) => c.type === "tool_use") ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 200 } });
    send("message_stop", {});
    res.end();
  });
}).listen(Number(process.env.PORT));
