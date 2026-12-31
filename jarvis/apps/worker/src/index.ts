import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { ToolError } from "./agent/tool";
import { askRoutes } from "./ask";
import { authRoutes } from "./auth";
import { codeRoutes } from "./code";
import { computerRoutes } from "./computers";
import { GoogleError, googleRoutes } from "./google/oauth";
import { dataRoutes } from "./routes/data";
import { sameOrigin, type App } from "./session";
import { voiceRoutes } from "./voice";

export { UserHub } from "./hub";

const app = new Hono<App>().basePath("/api");

app.use("*", async (c, next) => {
  await next();
  if (c.res.status === 101) return;
  c.res.headers.set("X-Content-Type-Options", "nosniff");
  if (!c.res.headers.has("Cache-Control")) c.res.headers.set("Cache-Control", "no-store");
});
app.use("*", sameOrigin);
app.get("/health", async (c) => {
  await c.env.DB.prepare("SELECT 1 FROM users LIMIT 1").first();
  return c.json({ ok: true });
});
app.route("/auth", authRoutes);
app.route("/ask", askRoutes);
app.route("/computers", computerRoutes);
app.route("/code", codeRoutes);
app.route("/google", googleRoutes);
app.route("/voice", voiceRoutes);
app.route("/", dataRoutes);

app.notFound((c) => c.json({ error: "Not found" }, 404));
app.onError((error, c) => {
  if (error instanceof HTTPException) return c.json({ error: error.message }, error.status);
  if (error instanceof ToolError) return c.json({ error: error.message }, 400);
  if (error instanceof GoogleError) return c.json({ error: error.message }, 502);
  console.error(JSON.stringify({ event: "request.failed", path: c.req.path, error: error.stack }));
  return c.json({ error: "Something went wrong on the server" }, 500);
});

export default app;
