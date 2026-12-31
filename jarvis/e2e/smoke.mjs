// Drives the real Worker and the built web app in Chromium against e2e/fake-claude.mjs and fake-voice.mjs. Run: npm run e2e
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

// A quiet microphone: faint hiss, with something shaped like speech for 1.6 seconds in every 5. Chromium's own test sound is only a beep.
const quietVoice = () => {
  const rate = 48_000, n = rate * 5, wav = Buffer.alloc(44 + n * 2);
  wav.write("RIFF", 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / rate, syllable = t > 1 && t < 2.6 ? 0.012 * Math.max(0, Math.sin(2 * Math.PI * 4 * t)) : 0;
    const voice = [1, 2, 3, 4, 5].reduce((s, h) => s + Math.sin(2 * Math.PI * (130 + 15 * Math.sin(5 * t)) * h * t) / h, 0);
    wav.writeInt16LE(Math.round((syllable * voice + (Math.random() - 0.5) * 0.0006) * 32767), 44 + i * 2);
  }
  return wav;
};

const hasClaudeCode = spawnSync("claude", ["--version"]).status === 0;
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

  writeFileSync(path.join(data, "voice.wav"), quietVoice());
  browser = await chromium.launch({ channel: "chromium", args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${path.join(data, "voice.wav")}`, "--autoplay-policy=user-gesture-required"] });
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
    await page.waitForTimeout(2200);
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
    await page.getByLabel("AI model when typing").locator("option", { hasText: "claude-sonnet-5-6" }).waitFor({ state: "attached" });
    await page.getByRole("radio", { name: /Draco/ }).click();
    await page.getByRole("link", { name: "Home", exact: true }).click(); // where the orb shows that it is speaking
    await page.locator(".state.speaking").waitFor();
    await page.locator(".state.idle").waitFor();
  });
  await step("runs a multi-step task and updates the dashboard live", async () => {
    await ask("Start a robotics project and add ordering servos");
    await page.locator(".side.right").getByText("Order servos").waitFor();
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
    assert.equal(await page.locator(".side.right").getByText("Order servos").count(), 1);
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
  await step("sets up a routine, runs it and links to the result", async () => {
    await page.getByRole("link", { name: "Automation", exact: true }).click();
    await page.getByText("Morning briefing").waitFor(); // comes with a new account
    await page.getByRole("button", { name: "New routine" }).click();
    await page.getByLabel("Name", { exact: true }).fill("Card prices");
    await page.getByLabel("Time", { exact: true }).fill("07:45");
    await page.getByLabel("Instructions").fill("Watch graphics card prices");
    for (const d of ["Sat", "Sun"]) await page.getByRole("button", { name: d, exact: true }).click();
    await shot("routine-form");
    await page.getByRole("button", { name: "Save" }).click();
    await page.getByText("Weekdays at 07:45").waitFor();
    await page.getByRole("button", { name: "Run Card prices now" }).click();
    const row = page.locator("li").filter({ hasText: "Card prices" });
    await row.getByRole("link", { name: "Results" }).click();
    await page.getByText(/^Scheduled: Card prices/).waitFor();
    await page.locator(".thread").getByText("nothing on fire for once").waitFor();
    await shot("routine-result");
  });
  await step("tests the microphone, and says when it is dead", async () => {
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Test", exact: true }).click();
    await page.getByLabel("Loudness").waitFor();
    await page.getByText(/^I heard: "/).waitFor();
    assert.ok(await page.getByLabel("Microphone").locator("option").count() > 1);
    await shot("microphone");
    const muted = await page.context().newPage();
    await muted.addInitScript(() => { navigator.mediaDevices.getUserMedia = async () => new AudioContext().createMediaStreamDestination().stream; });
    await muted.goto(URL_);
    await muted.getByRole("button", { name: "Start talking" }).click();
    await muted.getByRole("alert").getByText("No sound at all").waitFor();
    await muted.close();
  });
  await step("takes a Claude key without ever showing it", async () => {
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await page.getByLabel("Claude key").fill("not a key");
    await page.getByRole("button", { name: "Check and save" }).click();
    await page.getByRole("alert").getByText("starts with sk-ant-").waitFor();
    await page.getByLabel("Claude key").fill(`sk-ant-${"e".repeat(40)}`);
    await page.getByRole("button", { name: "Check and save" }).click();
    await page.getByRole("alert").getByText("Claude is connected").waitFor();
    assert.equal(await page.getByLabel("Claude key").inputValue(), "");
  });
  await step("opens listening when called by voice", async () => {
    for (const strict of [false, true]) {
      const siri = await page.context().newPage(); // nothing has been tapped in it, as when a shortcut opens it
      if (strict) await siri.addInitScript(() => Object.defineProperty(AudioContext.prototype, "state", { get: () => "suspended" }));
      await siri.goto(`${URL_}/?listen`);
      await siri.getByRole("button", { name: "End conversation" }).waitFor();
      const tap = siri.getByRole("button", { name: "Tap to talk to JARVIS" });
      if (strict) await tap.click(); else await siri.getByText("Good evening, JARVIS.", { exact: true }).last().waitFor(); // it hears a sentence and sends it by itself
      assert.equal(await tap.count(), 0);
      assert.equal(new URL(siri.url()).search, "");
      await siri.close();
    }
    // The Home Screen app is opened without an address of ours, and is often only brought back from the background.
    const app = await page.context().newPage();
    await app.goto(`${URL_}/settings`);
    await app.getByLabel("Listen when JARVIS opens").check();
    await app.goto(URL_);
    const listening = app.getByRole("button", { name: "End conversation" });
    await listening.waitFor();
    const turn = (hidden) => app.evaluate((h) => { Object.defineProperty(document, "hidden", { configurable: true, get: () => h }); document.dispatchEvent(new Event("visibilitychange")); }, hidden);
    await turn(true);
    await app.getByRole("button", { name: "Start talking", exact: true }).waitFor();
    await turn(false);
    await listening.waitFor();
    await app.goto(`${URL_}/settings`);
    await app.getByLabel("Listen when JARVIS opens").uncheck();
    await app.close();
    await phone.getByLabel("Menu").click();
    await phone.getByRole("link", { name: "Devices" }).click();
    await phone.getByRole("button", { name: "Make a key" }).click();
    const key = await phone.locator(".copy code").filter({ hasText: "Bearer" }).innerText();
    await phone.locator("h2", { hasText: "Hey Jarvis" }).scrollIntoViewIfNeeded();
    await shot("hey-jarvis", phone);
    const res = await fetch(`${URL_}/api/ask`, { method: "POST", headers: { Authorization: key, "Content-Type": "application/json" }, body: JSON.stringify({ text: "Good evening" }) });
    assert.match(await res.text(), /^Good evening\. All systems/);
    assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "page scrolls sideways");
  });
  await step("saves alert preferences", async () => {
    await page.getByRole("link", { name: "Automation", exact: true }).click();
    await page.getByLabel("Quiet from").fill("21:30");
    await page.getByLabel("Notice before events").selectOption("60");
    await page.waitForTimeout(500);
    await page.reload();
    await page.getByLabel("Quiet from").waitFor();
    assert.equal(await page.getByLabel("Quiet from").inputValue(), "21:30");
    assert.equal(await page.getByLabel("Notice before events").inputValue(), "60");
    await shot("automation");
  });
  await step("shows an alert that arrives while it is in the background", async () => {
    await page.context().grantPermissions(["microphone", "notifications"], { origin: URL_ });
    const cdp = await page.context().newCDPSession(page);
    const registered = new Promise((r) => cdp.on("ServiceWorker.workerRegistrationUpdated", (e) => e.registrations[0] && r(e.registrations[0].registrationId)));
    await cdp.send("ServiceWorker.enable");
    await cdp.send("ServiceWorker.deliverPushMessage", { origin: URL_, registrationId: await registered, data: JSON.stringify({ title: "Reminder", body: "Call Pepper", path: "/tasks" }) });
    const shown = async () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => [n.title, n.body, n.data.path]));
    for (let i = 0; i < 20 && !(await shown()).length; i++) await page.waitForTimeout(100);
    assert.deepEqual(await shown(), [["Reminder", "Call Pepper", "/tasks"]]);
  });
  await step("pairs a computer and works on it, only after approval", async () => {
    // The real agent, built for this machine. Its settings are written first, as if folders had been chosen already.
    const bin = path.join(data, "agent"), files = path.join(data, "Documents"), settings = path.join(data, "agent-home"), projects = path.join(data, "Projects"), cafe = path.join(projects, "Café site");
    mkdirSync(cafe, { recursive: true });
    writeFileSync(path.join(cafe, "draft.txt"), "old idea");
    execFileSync("go", ["build", "-o", bin, "."], { cwd: path.join(root, "apps/desktop") });
    mkdirSync(files); mkdirSync(path.join(settings, "JARVIS"), { recursive: true });
    for (const f of ["March bill.pdf", "April bill.pdf", "notes.txt"]) writeFileSync(path.join(files, f), "x");
    writeFileSync(path.join(settings, "JARVIS/config.json"), JSON.stringify({ folders: [files], apps: [{ name: "Editor", path: "/bin/true" }], workflows: [{ name: "Run tests", command: "echo 12 tests passed", folder: files }], projectsHome: projects }));
    run("node", ["e2e/fake-coder.mjs"], root, { PORT: "9098", PROJECT: cafe });
    mkdirSync(path.join(data, "coder"), { recursive: true });
    // Claude Code as a stranger would have it: no account of ours, and a stand-in for Claude.
    const coder = { ...Object.fromEntries(Object.keys(process.env).filter((k) => /^(CLAUDE|ANTHROPIC)/.test(k)).map((k) => [k, undefined])), HOME: path.join(data, "coder"), ANTHROPIC_BASE_URL: "http://127.0.0.1:9098", ANTHROPIC_API_KEY: "sk-ant-pretend", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" };
    await page.getByRole("link", { name: "Devices", exact: true }).click();
    await page.getByRole("button", { name: "Pair a computer" }).click();
    await page.getByRole("radio", { name: "Mac" }).click();
    await page.getByText(/mac\.sh \| sh -s -- http:\/\/localhost:8799 \S+/).waitFor();
    await shot("pairing-mac");
    await page.getByRole("radio", { name: "Windows" }).click();
    const code = await page.locator(".code").innerText();
    await shot("pairing");
    const agent = run(bin, ["pair", code, URL_], root, { ...coder, JARVIS_HOME: settings }); // as the Mac installer starts it
    agent.stdin.write("Study PC\n");
    await page.getByText("Finish choosing folders").waitFor();
    await page.getByText("Connected", { exact: true }).waitFor();
    await page.getByText("Run tests").waitFor();
    await shot("computer");
    await page.getByRole("link", { name: "Home", exact: true }).click();
    await ask("Put my bills in one folder");
    await page.getByText("Move these 2 files?").waitFor();
    assert.ok(existsSync(path.join(files, "March bill.pdf")), "moved before approval");
    await page.getByText("Ready to move once").waitFor();
    await shot("computer-approval");
    await page.getByRole("button", { name: "Approve" }).click();
    await page.getByText("Done: Move these 2 files").waitFor();
    assert.ok(existsSync(path.join(files, "Bills/March bill.pdf")) && existsSync(path.join(files, "Bills/April bill.pdf")));
    await ask("Run my tests");
    await page.getByText("Ready to run once").waitFor();
    await page.getByRole("button", { name: "Approve" }).click();
    await page.locator(".output").getByText("12 tests passed").waitFor();
    await shot("workflow");
    if (hasClaudeCode) {
      await page.getByRole("link", { name: "Code", exact: true }).click();
      await page.getByLabel("Task").fill("Make a page for my café with the opening hours");
      await shot("code-new");
      await page.getByRole("radio", { name: "Existing project" }).click();
      await page.getByRole("button", { name: "Start" }).click();
      await page.getByText("Let Claude run this command?").waitFor({ timeout: 30_000 });
      assert.ok(existsSync(path.join(cafe, "index.html")) && existsSync(path.join(cafe, "draft.txt")), "writing needs no approval, deleting does");
      await shot("code-asks");
      await page.getByRole("button", { name: "Approve" }).click();
      await page.locator(".log").getByText("Your café page is ready").waitFor();
      await page.locator(".tag.done").waitFor();
      assert.ok(!existsSync(path.join(cafe, "draft.txt")));
      await page.getByRole("button", { name: "Show changes" }).click();
      await page.getByText("+<h1>Café Aphrodite</h1>").waitFor();
      await shot("code-done");
      page.once("dialog", (d) => d.accept());
      await page.getByRole("button", { name: "Undo last changes" }).click();
      await page.getByText("The last changes were undone").waitFor();
      assert.ok(existsSync(path.join(cafe, "draft.txt")) && !existsSync(path.join(cafe, "index.html")));
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(500);
      await shot("code-phone");
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.getByRole("link", { name: "Home", exact: true }).click();
    } else console.log("  not tested here: coding, because Claude Code is not installed");
    agent.stdin.write("4\n"); // Pause
    await page.locator(".side li").filter({ hasText: "Study PC" }).getByText("off").waitFor();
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
