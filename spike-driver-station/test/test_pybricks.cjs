// The page against a fake hub that speaks the Pybricks Bluetooth protocol.
const assert = require("node:assert");
const path = require("node:path");
const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 860 } })).newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto("file://" + path.resolve(__dirname, "../index.html"));
  const text = id => page.textContent("#" + id);
  const until = s => page.waitForFunction(v => document.getElementById("state").textContent.startsWith(v), s, { timeout: 12000 });

  await page.evaluate(() => {
    const ch = new EventTarget(), device = new EventTarget();
    const h = window.fake = { running: false, ram: new Uint8Array(20000), size: 0, packets: [], fast: 0, channel: ch, programs: new Set([1]), selected: 2, started: [] };
    const emit = (...b) => { ch.value = new DataView(Uint8Array.from(b).buffer); ch.dispatchEvent(new Event("characteristicvaluechanged")); };
    const status = () => emit(0, h.running ? 64 : 0, 2, 0, 0, 0, h.selected);
    const print = s => { const b = [...new TextEncoder().encode(s + "\r\n")]; for (let i = 0; i < b.length; i += 9) emit(1, ...b.slice(i, i + 9)); };
    h.end = () => { emit(1, ...new TextEncoder().encode("E 5 0 79")); h.running = false; status(); };
    let busy = false;
    Object.assign(ch, {
      startNotifications: async () => status(),
      async writeValueWithoutResponse(b) { h.fast++; if (h.dropFast && b[0] === 6) return; return this.writeValueWithResponse(b); },
      async writeValueWithResponse(b) {
        if (h.broken) throw new Error("GATT Error Unknown.");
        if (busy) throw new Error("GATT operation already in progress");
        busy = true; await new Promise(r => setTimeout(r, 8)); busy = false;
        if (b.length > 158) throw new Error("too long");
        const v = new DataView(b.buffer, b.byteOffset);
        if (b[0] === 0 && h.running) setTimeout(h.end, 60);
        if ((b[0] === 3 || b[0] === 4 || b[0] === 1) && h.running) throw new Error("busy");
        if (b[0] === 3) { h.size = v.getUint32(1, true); if (h.size) h.programs.add(h.selected); }
        if (b[0] === 4) h.ram.set(b.subarray(5), v.getUint32(1, true));
        if (b[0] === 1) { h.listening = false; h.waiting = 0; h.count = 0; setTimeout(() => { h.listening = true; print("R"); }, 900); if (h.crash) setTimeout(() => { print("OSError: test"); h.end(); }, 300); if (b.length !== 2 || !h.programs.has(b[1])) throw new Error("bad slot"); h.started.push(b[1]); h.running = true; status(); }
        if (b[0] === 6 && h.running) {
          if (!h.listening && (h.waiting += b.length) > 60) { h.overflow = true; throw new Error("GATT operation failed for unknown reason."); }
          if (h.jam || ++h.count % 7 === 0) throw new Error("GATT operation failed for unknown reason.");
          const line = new TextDecoder().decode(b.subarray(1));
          if (!/^D[0-9a-f]{26}\n$/.test(line)) throw new Error("bad line " + line);
          const p = line.slice(1, 27).match(/../g).map(x => parseInt(x, 16));
          h.packets.push(p);
          if (!h.silent) print(`E ${p[0]} 0 ${h.mv || 7900}`);
          if (h.packets.length % 5 === 0) print("T 7912 0:65:M:10:-3 1:2:D:0:0 2:48:M:5:0 3:0:X:19:0 4:49:M:0:0 5:99:M:1:1");
        }
      },
    });
    const caps = new DataView(new ArrayBuffer(11));
    caps.setUint16(0, 158, true); caps.setUint32(2, 0b110, true); caps.setUint32(6, 20000, true); caps.setUint8(10, 5);
    device.name = "AliHub";
    device.gatt = {
      connected: false,
      async connect() { h.broken = false; this.connected = true; return this; },
      disconnect() { if (this.connected) { this.connected = false; device.dispatchEvent(new Event("gattserverdisconnected")); } },
      async getPrimaryService(id) {
        if (id === PYBRICKS) return { getCharacteristic: async c => c === PYBRICKS_COMMAND ? ch : { readValue: async () => caps } };
        if (id === DEVICE_INFO) return { getCharacteristic: async () => ({ readValue: async () => new TextEncoder().encode("3.6.1") }) };
        throw new DOMException("none", "NotFoundError");
      },
    };
    Object.defineProperty(navigator, "bluetooth", { configurable: true, value: { requestDevice: async () => device } });
  });

  // Settings saved by the previous version keep everything but get the new shooter direction.
  await page.evaluate(() => localStorage.setItem("spike-ds-2", JSON.stringify({ att1: 0, att2: 1, power: 45, shooterRev: false })));
  const moved = await page.context().newPage();
  await moved.goto(page.url());
  assert.deepEqual(await moved.evaluate(() => [config.power, config.shooterRev, config.att1, config.att2, config.windup, config.angle, config.comeBack, config.left, config.right, config.shooter]), [45, false, -1, -1, 0, 315, true, 2, 5, 4]);
  await moved.close();

  await page.click("#connect"); await until("Press INIT");
  assert.match(await text("log"), /AliHub over Bluetooth, firmware Pybricks 3\.6\.1/);
  await page.click("#init"); await until("Ready");
  assert(await page.evaluate(() => btoa(String.fromCharCode(...fake.ram.subarray(0, fake.size))) === document.getElementById("pybricks-program").textContent), "program arrives intact");
  assert.deepEqual(await page.evaluate(() => fake.started), [2], "uses the selected slot");
  assert.equal(await page.evaluate(() => fake.packets.at(-1)[1]), 0, "disabled before START");

  await page.click("#start"); await until("Running");
  await page.keyboard.down("w"); await page.keyboard.press("f"); await page.waitForTimeout(500);
  const p = await page.evaluate(() => fake.packets.at(-1));
  assert.deepEqual(p.slice(1), [1, 0, 0, 256 - 70, 0, 0, 70, 4, 1, 59, 1, 129]);
  await page.keyboard.press("r"); await page.waitForTimeout(300);
  assert.deepEqual((await page.evaluate(() => fake.packets.at(-1))).slice(8), [4, 2, 0, 0, 129], "R resets the shooter");
  const seen = await text("telemetry");
  for (const s of ["Small motor", "no rotation sensor", "Medium motor", "Large motor", "Motor (type 99)"]) assert(seen.includes(s), s);
  assert(!seen.includes("NOT WORKING"), "an unused empty port is not an error");
  await page.evaluate(() => events.devices([{ type: "missing", port: 4, size: 0, error: 19 }]));
  assert.match(await text("telemetry"), /ShooterNOT WORKING: hub sees no motor \(error 19\)/);
  assert.equal(await text("battery"), "7.9 V");
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.click("#stop"); await until("Press INIT");
  await page.keyboard.up("w");
  assert.equal(await page.evaluate(() => fake.running), false);

  assert(!await page.evaluate(() => fake.overflow), "nothing is sent before the hub listens");
  assert(!/rejecting/.test(await text("log")), "single rejected packets are not reported");

  // STOP works even when the hub rejects every drive packet.
  await page.click("#init"); await until("Ready"); await page.click("#start"); await until("Running");
  await page.evaluate(() => { fake.jam = true; }); await page.waitForTimeout(300);
  await page.click("#stop"); await until("Press INIT");
  assert.equal(await page.evaluate(() => fake.running), false);
  assert(await page.isHidden("#notice"));
  await page.evaluate(() => { fake.jam = false; });

  // The hub's own button ends the program.
  await page.click("#init"); await until("Ready"); await page.click("#start"); await until("Running");
  await page.evaluate(() => fake.end()); await until("Press INIT");
  assert.match(await text("notice"), /stopped on the hub/);

  // The team's own program in Pybricks slot 2, then slots that cannot work.
  const slot = async n => { await page.selectOption("#auto", String(n + 2)); await page.click("#init"); await until("Ready"); await page.click("#start"); };
  await slot(2); await until("Running"); await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => fake.started.at(-1)), 1);
  await page.click("#stop"); await until("Press INIT");
  await slot(5); await until("Press INIT"); assert.match(await text("notice"), /Is there a program/);
  await slot(9); await until("Press INIT"); assert.match(await text("notice"), /slots 1 to 5/);

  // A dropout of two seconds does not end a TeleOp, and a weak battery shows in the log.
  await page.selectOption("#tele", "0");
  await page.click("#init"); await until("Ready"); await page.click("#start"); await until("Running");
  await page.evaluate(() => { fake.mv = 6100; }); await page.keyboard.press("f"); await page.waitForTimeout(1300);
  assert.match(await text("log"), /Battery during the shot: down to 6\.1 V/);
  await page.evaluate(() => { fake.silent = true; }); await page.waitForTimeout(2000);
  assert.equal(await text("ping"), "no answer");
  await page.evaluate(() => { fake.silent = false; }); await page.waitForTimeout(400);
  assert.equal(await text("state"), "Running");
  assert.match(await text("log"), /Short dropout: no answer for 2/);
  await page.click("#stop"); await until("Press INIT");

  // The link dies while driving: STOP fails, the station reconnects and stops the program then.
  await page.evaluate(() => { fake.channel.properties = { writeWithoutResponse: true }; });
  await page.selectOption("#tele", "0");
  await page.click("#init"); await until("Ready"); await page.click("#start"); await until("Running");
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => fake.fast), 0, "drive packets are confirmed");
  await page.evaluate(() => { fake.broken = true; });
  await page.click("#stop"); await until("Reconnecting");
  assert.match(await text("notice"), /STOP was not confirmed/);
  await until("Press INIT");
  assert.equal(await page.evaluate(() => fake.running), false, "stopped after reconnecting");
  assert.match(await text("log"), /STOP confirmed after reconnecting/);
  await page.click("#init"); await until("Ready"); await page.click("#stop"); await until("Press INIT");

  // INIT on a broken link reconnects and gets to Ready with no more clicks, but does not start.
  await page.evaluate(() => { fake.broken = true; });
  await page.click("#init"); await until("Reconnecting"); await until("Ready");
  assert.match(await text("log"), /Trying again \(1 of 2\)/);
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => fake.packets.at(-1)[1]), 0);
  await page.click("#stop"); await until("Press INIT");
  // Cancel while reconnecting also cancels the retry.
  await page.evaluate(() => { fake.broken = true; });
  await page.click("#init"); await until("Reconnecting"); await page.click("#connect"); await until("Connect a hub");
  await page.click("#connect"); await until("Press INIT"); await page.waitForTimeout(300);
  assert.equal(await text("state"), "Press INIT");
  // A crash during INIT is reported at once.
  await page.evaluate(() => { fake.crash = true; });
  await page.click("#init");
  await page.waitForFunction(() => /stopped by itself/.test(document.getElementById("notice").textContent), null, { timeout: 2000 });
  assert.match(await text("log"), /OSError: test/);
  await until("Press INIT");

  // Copy log.
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async t => { window.copied = t; } } }));
  await page.click("#copyLog");
  const copied = await page.evaluate(() => window.copied);
  for (const s of ["Driver station version", "AliHub", "GATT Error Unknown", "START"]) assert(copied.includes(s), s);

  assert.deepEqual(errors, []);
  await browser.close();
  console.log("pybricks station: ok");
})().catch(async e => { console.error(e.stack.split("\n").filter(l => /^\w|test_/.test(l)).join("\n")); process.exit(1); });
