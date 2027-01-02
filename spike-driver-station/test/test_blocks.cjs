// Block programs: built in the editor, run on a simulated robot (block_sim.py), and sent to a fake Pybricks hub.
const assert = require("node:assert");
const { execFile } = require("node:child_process");
const fs = require("node:fs"), http = require("node:http"), os = require("node:os"), path = require("node:path");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");
const types = { ".html": "text/html", ".js": "text/javascript", ".svg": "image/svg+xml" };
const server = http.createServer((q, r) => {
  const f = path.join(root, decodeURIComponent(q.url.split("?")[0]));
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" }); r.end(fs.readFileSync(f));
});

(async () => {
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true })).newPage();
  page.setDefaultTimeout(8000);
  const errors = [], missing = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error" && !/favicon/.test(m.location().url)) errors.push(m.text()); });
  page.on("request", q => { if (!/^(http:\/\/127|blob:|data:)/.test(q.url())) missing.push(q.url()); });
  await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
  const text = id => page.textContent("#" + id);
  const until = s => page.waitForFunction(v => document.getElementById("state").textContent.startsWith(v), s);

  // Programs as JSON, run through the real generator and compiler, then on the simulated robot.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blocks-"));
  const N = n => ({ block: { type: "math_number", fields: { NUM: n } } });
  const B = (type, fields = {}, inputs = {}) => ({ type, fields, inputs: Object.fromEntries(Object.entries(inputs).map(([k, x]) => [k, typeof x === "number" ? N(x) : Array.isArray(x) ? { block: chain(x) } : { block: x }])) });
  const chain = list => list.reduceRight((next, b) => next ? { ...b, next: { block: next } } : b, null);
  const variable = { id: "v1", name: "count" };
  const program = (...stacks) => ({ blocks: { languageVersion: 0, blocks: stacks.map(s => chain([B("start"), ...s])) }, variables: [variable] });
  let count = 0;
  const run = async (json, flags = [], settings = {}) => {
    const source = await page.evaluate(async ([json, s]) => (await blockTools.compile({ json }, { ...config, ...s })).source, [json, settings]);
    const f = path.join(dir, `p${++count}.py`);
    fs.writeFileSync(f, source);
    const out = await new Promise((resolve, reject) => execFile("python3", [path.join(__dirname, "block_sim.py"), f, ...flags], { timeout: 30000 }, (e, so, se) => e ? reject(new Error(se)) : resolve(so)));
    const lines = out.trim().split(/\r?\n/), [, cm, heading, angles, seconds, log = ""] = lines.pop().match(/^= (\S+) (\S+) (\S+) (\S+) ?(.*)$/);
    return { cm: +cm, heading: +heading, angles: angles.split(",").map(Number), seconds: +seconds, log, said: lines.filter(l => l !== "W" && l !== "R").join("\n") };
  };
  const near = (a, b, by, what) => assert(Math.abs(a - b) <= by, `${what}: ${a}, expected ${b}`);
  const fwd = (n, unit = "cm", dir = "1") => B("move_for", { DIR: dir, UNIT: unit }, { N: n }), turn = (n, dir = "1") => B("turn_for", { DIR: dir }, { N: n });

  const checks = [
    async () => { const r = await run(program([fwd(20), turn(90), turn(45, "-1"), fwd(1, "rot", "-1")])); near(r.cm, 2.5, .6, "distance"); near(r.heading, 45, 4, "heading"); assert.equal(r.said, ""); },
    async () => { const r = await run(program([fwd(20), turn(90)]), ["plain"]); near(r.cm, 20, 3, "distance without sensors"); near(r.heading, 90, 12, "gyro turn without sensors"); },
    async () => { const r = await run(program([turn(90)]), ["side"]); near(r.heading, 90, 3, "hub on its side"); },
    async () => { const r = await run(program([turn(90)]), ["swap"]); assert.match(r.said, /^!The robot turned the wrong way/); },
    async () => { const r = await run(program([fwd(20), B("shoot")]), ["jam"], { comeBack: false }); assert.match(r.said, /stuck/); near(r.angles[4], 315, 25, "goes on after a jam, 315 degrees clockwise"); },
    // R1 twice and back; the motor blocks use the motor's own direction.
    async () => { const r = await run(program([B("shoot"), B("shoot"), B("shooter_reset")]), [], { comeBack: false, around: false }); near(r.angles[4], 0, 12, "shooter home"); },
    async () => { const r = await run(program([B("shoot"), B("shoot")])); near(r.angles[4], 720, 30, "each shot finishes its circle"); },
    async () => { const r = await run(program([B("shoot")]), [], { shooterRev: true }); near(r.angles[4], -360, 30, "the circle in reverse"); },
    async () => { const r = await run(program([B("shoot")]), [], { around: false }); near(r.angles[4], 0, 12, "shoot turns back"); },
    async () => { const r = await run(program([B("shoot")]), [], { windup: 180, comeBack: true, around: false, angle: 150 }); near(r.angles[4], 0, 12, "shooter with wind-up returns"); },
    async () => { const r = await run(program([B("motor_speed", { PORT: "4" }, { N: 50 }), B("motor_for", { PORT: "4", DIR: "1", UNIT: "rot" }, { N: 2 }), B("motor_for", { PORT: "5", DIR: "-1", UNIT: "deg" }, { N: 90 })])); near(r.angles[4], 720, 6, "E clockwise"); near(r.angles[5], -90, 6, "F counterclockwise"); },
    // Several motors in one block, at the same time.
    async () => { const r = await run(program([B("motor_speed", { PORT: "2,4,5" }, { N: 50 }), B("motor_for", { PORT: "4,5", DIR: "1", UNIT: "rot" }, { N: 1 }), B("motor_for", { PORT: "2,4,5", DIR: "-1", UNIT: "s" }, { N: 1 }), B("motor_start", { PORT: "2,4", DIR: "1" }), B("wait_for", {}, { N: 1 }), B("motor_stop", { PORT: "2,4" })]));
      near(r.angles[2], 0, 60, "C"); near(r.angles[4], 360, 60, "E"); near(r.angles[5], -140, 60, "F"); assert(r.seconds < 5.5, "at the same time: " + r.seconds); },
    // Curve, tank start and stop, other wheel size.
    async () => { const r = await run(program([B("move_cm", {}, { N: 35 }), B("tank_for", { UNIT: "cm" }, { L: 40, R: 20, N: 35 }), B("tank_start", {}, { L: -30, R: -30 }), B("wait_for", {}, { N: 1 }), B("move_stop")])); near(r.angles[2], -60, 20, "left wheel"); near(r.angles[5], -120, 20, "right wheel"); },
    // Two stacks at once, loops, variables, decisions, sensors.
    async () => {
      const get = B("variables_get", { VAR: variable });
      const r = await run(program(
        [B("move_start", { DIR: "1, 1" }), B("wait_until", {}, { IF: B("color_is", { PORT: "1", COLOR: "RED" }) }), B("move_stop"), B("write", {}, { TEXT: { type: "text", fields: { TEXT: 'a"b' } } })],
        [B("variables_set", { VAR: variable }, { VALUE: 2 }), B("repeat", {}, { N: 3, DO: [B("math_change", { VAR: variable }, { DELTA: 1 })] }),
          B("if_else", {}, { IF: B("logic", { OP: "and" }, { A: B("compare", { OP: "==" }, { A: get, B: 5 }), B: B("not", {}, { A: B("compare", { OP: ">" }, { A: B("reflection", { PORT: "1" }), B: 90 }) }) }), DO: [B("beep", {}, { NOTE: 69, N: .5 })], ELSE: [B("icon", { ICON: "SAD" })] }),
          B("repeat_until", {}, { IF: B("compare", { OP: "<" }, { A: B("distance", { PORT: "3" }), B: 80 }), DO: [] }), B("button_light", { COLOR: "RED" }), B("yaw_reset"), B("timer_reset"),
          B("write", {}, { TEXT: B("math", { OP: "*" }, { A: B("random", {}, { A: 1, B: 3 }), B: B("round", {}, { A: 1.6 }) }) })]));
      near(r.cm, 31, 2.5, "stops at red");
      for (const s of ["beep 440 500", "light RED", "char a|", "char \"|", "char 6"]) assert((r.log + "|").includes(s), `${s} in ${r.log}`);
      assert(!r.log.includes("icon"));
    },
    async () => { const r = await run(program([B("forever", {}, { DO: [B("icon", { ICON: "HEART" })] })])); near(r.seconds, 31.7, 1, "30 second limit"); assert.match(r.said, /30 seconds/); },
    async () => { const r = await run(program([B("forever")], [B("wait_for", {}, { N: 2 }), B("stop_all")])); assert(r.seconds < 5, "stop the program ends every stack"); },
    async () => { const r = await run(program([B("motor_start", { PORT: "5", DIR: "1" })]), ["lost"]); assert.equal(r.said, "!No motor on port F"); },
    async () => { const r = await run(program([B("write", {}, { TEXT: B("math", { OP: "/" }, { A: 1, B: 0 }) })])); assert.match(r.said, /divides by zero/); },
  ];
  // The program made for the team: 5 s forward at 40 %, 45 degrees right, 30 cm, 180 degrees.
  checks.push(async () => {
    const [name, json] = await page.evaluate(() => { const p = JSON.parse(localStorage.getItem("spike-ds-blocks")); return [p.map(x => x.name).join(), p[0].json]; });
    assert.equal(name, "Forward, 45, 30 cm, 180");
    const r = await run(json); near(r.cm, 400 * 5 / 360 * 17.5 + 30, 3, "distance"); near(r.heading, 225, 4, "heading"); assert.equal(r.said, "");
  });
  await Promise.all(checks.map(c => c()));
  const bad = json => page.evaluate(j => blockTools.compile({ json: j }, { ...config }).then(() => "", e => e.message), json);
  assert.match(await bad(program([])), /empty/);
  assert.match(await bad(program([B("motor_start", { PORT: "5", DIR: "1" }), B("write", {}, { TEXT: B("reflection", { PORT: "5" }) })])), /motor and a sensor/);

  // Deleting the ready-made program is final.
  await page.evaluate(() => localStorage.setItem("spike-ds-blocks", "[]")); await page.reload();
  assert.equal(await page.evaluate(() => localStorage.getItem("spike-ds-blocks")), "[]");

  // The editor: open, drag a block in, save, rename, file round trip.
  await page.click("#editBlocks");
  await page.waitForSelector("#editor:not([hidden]) .blocklyPath");
  const json = () => page.evaluate(() => JSON.parse(localStorage.getItem("spike-ds-blocks"))[0]);
  assert.equal((await json()).name, "My auto");
  await page.click(".blocklyToolboxCategory:has-text('Shooter')");
  const from = await page.locator(".blocklyFlyout .blocklyDraggable").first().boundingBox();
  const last = await page.locator(".blocklyBlockCanvas .blocklyDraggable", { hasText: "turn" }).last().boundingBox();
  await page.mouse.move(from.x + 12, from.y + 14); await page.mouse.down();
  await page.mouse.move(last.x + 60, last.y + 60, { steps: 8 }); await page.mouse.move(last.x + 14, last.y + last.height + 12, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(200);
  assert(JSON.stringify(await json()).includes('"turn_for"') && /"next":\{"block":\{"type":"shoot"/.test(JSON.stringify(await json())), "dragged block is attached and saved");
  if (process.env.SHOT) { await page.click(".blocklyToolboxCategory:has-text('Motors')"); await page.waitForTimeout(300); await page.screenshot({ path: process.env.SHOT }); }
  page.once("dialog", d => d.accept("Left side"));
  await page.click("#editorRename");
  const [saved] = await Promise.all([page.waitForEvent("download"), page.click("#editorSave")]);
  await page.setInputFiles("#editorFile", await saved.path());
  await page.waitForFunction(() => document.querySelectorAll("#editorPick option").length === 2);
  assert.deepEqual(await page.$$eval("#editorPick option", o => o.map(x => x.textContent)), ["Left side", "Left side 2"]);
  page.once("dialog", d => d.accept());
  await page.click("#editorDelete");
  await page.click("#editorDone");
  assert.equal(await text("opname"), "Left side");
  await page.reload();
  assert.equal(await page.$eval("#auto optgroup option", o => o.textContent), "Left side", "still there after a reload");

  // A program saved while a motor was on A uses F now.
  await page.evaluate(() => { const p = JSON.parse(localStorage.getItem("spike-ds-blocks")); p[0].json.blocks.blocks.push({ type: "motor_stop", fields: { PORT: "0" } }, { type: "color_is", fields: { PORT: "0", COLOR: "RED" } }); localStorage.setItem("spike-ds-blocks", JSON.stringify(p)); });
  await page.reload();
  assert.deepEqual(await page.evaluate(() => AUTOS.at(-1).blocks.json.blocks.blocks.slice(-2).map(b => b.fields.PORT)), ["5", "0"], "motors move, sensors stay");

  // The whole way to a hub.
  await page.evaluate(() => {
    const ch = new EventTarget(), device = new EventTarget();
    const h = window.fake = { running: false, ram: new Uint8Array(65536), size: 0, writes: 0, go: 0 };
    const emit = (...b) => { ch.value = new DataView(Uint8Array.from(b).buffer); ch.dispatchEvent(new Event("characteristicvaluechanged")); };
    const status = () => emit(0, h.running ? 64 : 0, 2, 0, 0, 0, 0);
    h.print = s => emit(1, ...new TextEncoder().encode(s + "\r\n"));
    h.end = () => { h.running = false; status(); };
    Object.assign(ch, { startNotifications: async () => status(), async writeValueWithResponse(b) {
      await new Promise(r => setTimeout(r, 1));
      if (h.broken) throw new Error("GATT Error Unknown.");
      const v = new DataView(b.buffer, b.byteOffset);
      if (b[0] === 0 && h.running) setTimeout(h.end, 20);
      if (b[0] === 3) h.size = v.getUint32(1, true);
      if (b[0] === 4) { h.writes++; h.ram.set(b.subarray(5), v.getUint32(1, true)); }
      if (b[0] === 1) { h.running = true; status(); setTimeout(() => { h.print("W"); if (h.problem) { h.print("!" + h.problem); h.end(); } else h.print("R"); }, 100); }
      if (b[0] === 6) { if (b.length !== 2) throw new Error("driver packet sent to a block program"); h.go++; }
    } });
    const caps = new DataView(new ArrayBuffer(11));
    caps.setUint16(0, 158, true); caps.setUint32(2, 6, true); caps.setUint32(6, 60000, true); caps.setUint8(10, 5);
    device.gatt = { connected: false, async connect() { h.broken = false; this.connected = true; return this; }, disconnect() { if (this.connected) { this.connected = false; device.dispatchEvent(new Event("gattserverdisconnected")); } },
      getPrimaryService: async id => id === PYBRICKS ? { getCharacteristic: async c => c === PYBRICKS_COMMAND ? ch : { readValue: async () => caps } } : id === DEVICE_INFO ? { getCharacteristic: async () => ({ readValue: async () => new TextEncoder().encode("3.6.1") }) } : Promise.reject(new DOMException("none", "NotFoundError")) };
    Object.defineProperty(navigator, "bluetooth", { configurable: true, value: { requestDevice: async () => device } });
  });
  const pickAuto = async () => page.selectOption("#auto", await page.$eval("#auto optgroup option", o => o.value));
  await pickAuto();
  await page.click("#connect"); await until("Press INIT");
  await page.click("#init"); await until("Ready");
  assert.equal(await page.evaluate(() => fake.go), 0, "nothing runs before START");
  assert(await page.isDisabled("#editBlocks"));
  const sent = await page.evaluate(() => [...fake.ram.subarray(0, fake.size)]);
  assert.equal(Buffer.from(sent.slice(4, 12)).toString(), "__main__"); assert.equal(sent[13], 77, "MPY data");
  if (process.env.MPY) fs.writeFileSync(process.env.MPY, Buffer.from(sent.slice(13)));
  await page.click("#start"); await until("Running"); await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => fake.go), 1);
  await page.evaluate(() => fake.end()); await until("Press INIT");
  assert.match(await text("log"), /Program finished/);
  // Again without sending the same program twice, then STOP.
  const writes = await page.evaluate(() => fake.writes);
  await page.click("#init"); await until("Ready"); assert.equal(await page.evaluate(() => fake.writes), writes);
  await page.click("#start"); await until("Running"); await page.click("#stop"); await until("Press INIT");
  assert.equal(await page.evaluate(() => fake.running), false);
  // The link drops during the program: it is stopped after reconnecting.
  await page.click("#init"); await until("Ready"); await page.click("#start"); await until("Running");
  await page.evaluate(() => { hub.link.close(); hub && hub.closed(); });
  assert.match(await text("notice"), /hub's button/);
  await until("Press INIT");
  await page.waitForFunction(() => !fake.running);
  // A missing motor shows at INIT, without reconnecting.
  await page.evaluate(() => { fake.problem = "No motor on port E"; });
  await page.click("#init"); await page.waitForFunction(() => /INIT failed: No motor on port E/.test(document.getElementById("notice").textContent)); await until("Press INIT");
  // TeleOp afterwards gets its own program back.
  await page.evaluate(() => { fake.problem = ""; });
  await page.selectOption("#tele", "0"); await page.click("#init");
  await page.waitForFunction(() => atob(document.getElementById("pybricks-program").textContent).length === fake.size);
  await page.click("#stop"); await until("Press INIT");

  assert.deepEqual(errors, []); assert.deepEqual(missing, [], "nothing is loaded from other sites");
  await browser.close(); server.close(); fs.rmSync(dir, { recursive: true });
  console.log("blocks: ok");
})().catch(e => { console.error(e); process.exit(1); });
