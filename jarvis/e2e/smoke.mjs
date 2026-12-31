// Drives the real Worker and the built web app in Chromium against e2e/fake-claude.mjs and fake-voice.mjs. Run: npm run e2e
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

const { chromium, devices } = createRequire(import.meta.url)("playwright");
const root = path.resolve(import.meta.dirname, ".."), worker = path.join(root, "apps/worker");
const data = mkdtempSync(path.join(tmpdir(), "jarvis-e2e-")), shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const config = path.join(worker, ".wrangler.e2e.jsonc"); // beside the real one, so its relative paths hold
const URL_ = "http://localhost:8799", procs = [];
const run = (cmd, args, cwd, env = {}) => { const p = spawn(cmd, args, { cwd, env: { ...process.env, ...env, CI: "1" }, detached: true }); p.log = ""; for (const s of [p.stdout, p.stderr]) s.on("data", (d) => { p.log += d; }); procs.push(p); return p; };
const step = async (name, fn) => { const t = Date.now(); await fn(); console.log(`✓ ${name} (${Date.now() - t} ms)`); };

let browser, dev;
try {
  await new Promise((r, j) => run("npx", ["wrangler", "d1", "migrations", "apply", "jarvis", "--local", "--persist-to", data], worker).on("exit", (c) => (c ? j(new Error("migrations failed")) : r())));
  run("node", ["e2e/fake-claude.mjs"], root, { PORT: "9099" });
  const vars = { ANTHROPIC_BASE_URL: "http://localhost:9099", ANTHROPIC_API_KEY: "sk-fake", SETUP_CODE: "e2e-code", CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64") };
  // The real configuration, with the voice service swapped for the stand-in: Workers AI needs a Cloudflare login.
  const real = readFileSync(path.join(worker, "wrangler.jsonc"), "utf8");
  const swapped = real.replace(/"ai": \{[^}]*\}/, '"services": [{ "binding": "AI", "service": "fake-voice" }]');
  assert.notEqual(swapped, real);
  writeFileSync(config, swapped);
  writeFileSync(path.join(data, "voice.json"), JSON.stringify({ name: "fake-voice", main: path.join(root, "e2e/fake-voice.mjs"), compatibility_date: "2026-12-15" }));
  dev = run("npx", ["wrangler", "dev", "-c", config, "-c", path.join(data, "voice.json"), "--port", "8799", "--persist-to", data, ...Object.entries(vars).flatMap(([k, v]) => ["--var", `${k}:${v}`])], worker);
  for (let i = 0; ; i++) { if (await fetch(`${URL_}/api/health`).then((r) => r.ok, () => false)) break; if (i > 80) throw new Error("Worker did not start"); await new Promise((r) => setTimeout(r, 500)); }

  browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=user-gesture-required"] });
  const errors = [];
  const open = async (options) => { const ctx = await browser.newContext({ ...options, permissions: ["microphone"] }); const p = await ctx.newPage(); p.setDefaultTimeout(12_000); p.on("pageerror", (e) => errors.push(e.message)); p.on("console", (m) => m.type() === "error" && !/status of 40[013]/.test(m.text()) && errors.push(m.text())); return p; };
  const page = await open({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const shot = (name, p = page) => shots && p.screenshot({ path: path.join(shots, `${name}.png`) });
  const ask = async (t, p = page) => { await p.getByLabel("Message JARVIS").fill(t); await p.keyboard.press("Enter"); };

  await step("creates an account", async () => {
    await page.goto(URL_);
    await page.getByRole("button", { name: /First time/ }).click();
    for (const [l, v] of [["Setup code", "wrong"], ["Your name", "Tony Stark"], ["Email", "tony@example.com"], ["Password", "correct horse battery"]]) await page.getByLabel(l).fill(v);
    await page.getByRole("button", { name: "Create account" }).click();
    await page.getByText("That setup code is not right").waitFor();
    await shot("signin");
    await page.getByLabel("Setup code").fill("e2e-code");
    await page.getByRole("button", { name: "Create account" }).click();
    await page.getByRole("heading", { name: /Good .*, Tony/ }).waitFor();
    await page.waitForTimeout(700);
    await shot("home");
  });
  await step("streams a reply and speaks it", async () => {
    await ask("Good evening, JARVIS");
    await page.locator(".state.speaking").waitFor();
    await page.getByText("nothing on fire for once").waitFor();
    await shot("speaking");
    await page.locator(".state.idle").waitFor();
  });
  await step("speaks faster when asked", async () => {
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await page.getByLabel("Speed").selectOption("1.5");
    await page.waitForTimeout(400);
    await page.getByLabel("AI model").locator("option", { hasText: "claude-sonnet-5-6" }).waitFor({ state: "attached" });
    await page.getByRole("button", { name: "Hear the voice" }).click();
    await page.getByRole("link", { name: "Home", exact: true }).click(); // where the orb shows that it is speaking
    await page.locator(".state.speaking").waitFor();
    await page.locator(".state.idle").waitFor();
  });
  await step("runs a multi-step task and updates the dashboard live", async () => {
    await ask("Start a robotics project and add ordering servos");
    await page.locator(".side").getByText("Order servos").waitFor();
    await page.getByText("Shall I add anything else").waitFor();
    await shot("steps");
  });
  const phone = await open({ ...devices["iPhone 15"] });
  await step("keeps a second device in step", async () => {
    await phone.goto(URL_);
    await phone.getByLabel("Email").fill("tony@example.com");
    await phone.getByLabel("Password").fill("correct horse battery");
    await phone.getByRole("button", { name: "Sign in" }).click();
    await phone.getByRole("heading", { name: /Good/ }).waitFor();
    await phone.waitForTimeout(500);
    await shot("phone-home", phone);
    await phone.getByLabel("Menu").click();
    await phone.getByRole("link", { name: "Conversations" }).click();
    await phone.getByRole("button", { name: /Good evening, JARVIS/ }).first().click();
    await phone.getByText("Shall I add anything else").waitFor();
  });
  await step("holds a deletion for approval on every device, and a typed confirm releases it", async () => {
    await ask("Delete that task");
    await page.getByText("Delete this task?").waitFor();
    await phone.getByRole("button", { name: "Approve" }).waitFor();
    await page.getByText("Approve below").waitFor();
    await shot("approval"); await shot("phone-approval", phone);
    assert.equal(await page.locator(".side").getByText("Order servos").count(), 1);
    await ask("confirm");
    await page.getByText("Done: Delete this task").waitFor();
    await phone.getByText("Approved and done").waitFor();
    await page.locator(".side").getByText("All clear").waitFor();
  });
  await step("cites web sources", async () => {
    await ask("Research ski resorts in Bulgaria");
    await page.getByRole("link", { name: "Bansko ski area guide" }).waitFor();
  });
  await step("stops mid-reply", async () => {
    await ask("Tell me a long story");
    await page.getByText("Once upon a time").first().waitFor();
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await page.getByText("Stopped", { exact: true }).waitFor();
    await page.locator(".state.idle").waitFor();
  });
  await step("listens through the microphone (push to talk)", async () => {
    const mic = await page.getByLabel(/Talk to JARVIS/).boundingBox();
    await page.mouse.move(mic.x + 20, mic.y + 20);
    await page.mouse.down();
    await page.locator(".state.listening").waitFor();
    await page.waitForTimeout(1500);
    await shot("listening");
    await page.mouse.up();
    await page.getByText("Good evening, JARVIS.", { exact: true }).waitFor();
  });
  await step("opens every section without errors", async () => {
    await page.getByRole("link", { name: "Memory", exact: true }).click();
    await page.getByLabel("New memory").fill("my password is hunter22");
    await page.getByRole("button", { name: "Add" }).click();
    await page.getByRole("alert").getByText("does not store credentials").waitFor();
    await page.getByLabel("New memory").fill("Takes coffee black, no sugar");
    await page.getByRole("button", { name: "Add" }).click();
    await page.getByText("Added by you").waitFor();
    for (const s of ["Emails", "Calendar", "Contacts", "Tasks", "Projects", "Research", "Automation", "Memory", "Devices", "Settings", "Conversations"]) {
      await page.getByRole("link", { name: s, exact: true }).first().click();
      await page.locator("main h1").getByText(s).waitFor();
      await page.waitForTimeout(250);
      await shot(`section-${s.toLowerCase()}`);
    }
    await phone.getByLabel("Menu").click();
    await phone.getByRole("link", { name: "Settings" }).click();
    await phone.waitForTimeout(400);
    await shot("phone-settings", phone);
    for (const p of [page, phone]) assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "page scrolls sideways");
  });
  await step("signing a device out disconnects it at once", async () => {
    await page.getByRole("link", { name: "Devices", exact: true }).click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await phone.getByRole("button", { name: "Sign in" }).waitFor();
  });
  assert.deepEqual(errors, [], "browser console errors");
  console.log("All end-to-end checks passed");
} catch (error) {
  console.error(error, "\n--- Worker log ---\n", dev?.log.slice(-3000));
  process.exitCode = 1;
} finally {
  await browser?.close();
  for (const p of procs) try { process.kill(-p.pid); } catch { /* already gone */ }
  rmSync(config, { force: true });
  rmSync(data, { recursive: true, force: true });
}
