// End-to-end test in Chromium. navigator.bluetooth is replaced by the page's own demo hub.
// The COBS vectors come from the LEGO Group's spike-prime-docs test suite.
const assert = require("node:assert");
const path = require("node:path");
const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 860 } });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto("file://" + path.resolve(__dirname, "../index.html"));
  const text = id => page.textContent("#" + id);
  const until = (s, timeout = 8000) => page.waitForFunction(v => document.getElementById("state").textContent.startsWith(v), s, { timeout });
  const powers = () => page.evaluate(() => [...lastPowers]);

  const proto = await page.evaluate(() => {
    const trip = data => { let got; const d = new Protocol.Deframer(m => { got = [...m]; }); for (const b of Protocol.pack(data)) d.push([b]); return JSON.stringify(got) === JSON.stringify([...data]); };
    const mixed = [];
    const d = new Protocol.Deframer(m => mixed.push([...m]));
    const low = [...Protocol.pack([33, 65])], high = [1, ...Protocol.pack([32, 1])];
    d.push([...low.slice(0, 2), ...high, ...low.slice(2)]);
    return {
      a: [...Protocol.pack([0, 1, 2, 3, 4, 5, 6, 0, 1, 2, 3, 4, 5, 84, 234, 54, 0, 45, 23, 12])],
      b: [...Protocol.pack([255, 254, 223, 213, 125, 175, 100, 97, 54, 21, 65, 45])],
      trips: [83, 84, 85, 168, 169, 500].every(n => trip(Array(n).fill(9)) && trip([...Array(n).fill(9), 0]) && trip(Array.from({ length: n }, (_, i) => i & 255))),
      crc: Protocol.crc(new TextEncoder().encode("12345678")),
      padded: Protocol.crc([1, 2, 3]) === Protocol.crc([1, 2, 3, 0]),
      mixed,
    };
  });
  assert.deepEqual(proto.a, [0, 84, 168, 4, 0, 7, 6, 5, 84, 168, 10, 0, 7, 6, 87, 233, 53, 5, 46, 20, 15, 2]);
  assert.deepEqual(proto.b, [12, 252, 253, 220, 214, 126, 172, 103, 98, 53, 22, 66, 46, 2]);
  assert(proto.trips);
  assert.equal(proto.crc, 0x9ae0daaf);
  assert(proto.padded);
  assert.deepEqual(proto.mixed, [[32, 1], [33, 65]]);

  // Fake Web Bluetooth, split into 20-byte notifications, failing on overlapping writes like Chrome does.
  await page.evaluate(() => {
    const tx = new EventTarget(); tx.startNotifications = async () => {};
    const device = new EventTarget(); device.name = "BLE hub";
    let sim, busy = false;
    window.dropLink = () => { device.gatt.connected = false; device.dispatchEvent(new Event("gattserverdisconnected")); };
    device.gatt = {
      connected: false,
      async connect() {
        sim = await openDemo(b => { for (let i = 0; i < b.length; i += 20) { tx.value = new DataView(b.slice(i, i + 20).buffer); tx.dispatchEvent(new Event("characteristicvaluechanged")); } }, () => {});
        this.connected = true; return this;
      },
      disconnect() { if (this.connected) window.dropLink(); },
      getPrimaryService: async () => ({ getCharacteristic: async id => id === TX ? tx : {
        async writeValueWithoutResponse(b) {
          if (busy) throw new Error("GATT operation already in progress");
          busy = true; await new Promise(r => setTimeout(r, 3)); busy = false;
          if (!window.mute) await sim.write(b);
        } } }),
    };
    Object.defineProperty(navigator, "bluetooth", { configurable: true, value: { requestDevice: async () => device } });
    window.pads = [];
    navigator.getGamepads = () => window.pads;
  });

  await page.click("#connect"); await until("Press INIT");
  await page.click("#init"); await until("Ready");
  await page.waitForTimeout(150);
  assert.match(await text("ping"), /ms/);
  await page.keyboard.down("w"); await page.waitForTimeout(120);
  assert.deepEqual(await powers(), [0, 0, 0, 0, 0, 0], "must not drive before START");
  await page.keyboard.up("w");

  await page.waitForTimeout(250);
  const seen = await text("telemetry");
  for (const size of ["Large motor", "Medium motor", "Small motor"]) assert(seen.includes(size), size);
  await page.click("#start"); await until("Running");
  await page.keyboard.down("w"); await page.waitForTimeout(150);
  assert.deepEqual(await powers(), [0, 0, -70, 0, 0, 70]);
  await page.keyboard.press("f"); await page.waitForTimeout(150);
  assert.equal((await text("log")).split("Shooter fired on port E").length, 2, "F fires once");
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.keyboard.press("Space"); await until("Press INIT");
  assert.deepEqual(await powers(), [0, 0, 0, 0, 0, 0]);
  await page.keyboard.up("w");

  // The collector is off until it gets ports.
  assert(!await page.isVisible("#collectBtn"));
  await page.click("summary:has-text('Robot configuration')");
  assert.deepEqual(await page.$$eval("[data-motor=right] option", o => o.map(x => x.textContent)), ["Not used", "Port C", "Port E", "Port F"]);
  assert.equal(await page.$eval("[data-motor=right]", s => s.value), "5");
  await page.evaluate(() => { config.att1 = 1; config.att2 = 3; render(); });
  assert(await page.isVisible("#collectBtn"));

  // Gamepad: Start + A assigns it, then the left stick drives.
  await page.evaluate(() => {
    const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
    window.pads = [{ index: 0, id: "Test pad", connected: true, axes: [0, 0, 0, 0], buttons }];
  });
  await page.waitForSelector("#padhint:not([hidden])");
  await page.evaluate(() => { const b = window.pads[0].buttons; b[9].pressed = b[0].pressed = true; });
  await page.waitForSelector("#pad1.on");
  await page.click("#init"); await until("Ready"); await page.click("#start"); await until("Running");
  await page.evaluate(() => { const p = window.pads[0]; p.axes[1] = -1; p.axes[3] = -.5; p.buttons[9].value = 0; p.buttons[0].value = 1; p.buttons[5].value = 1; });
  await page.waitForTimeout(150);
  assert.deepEqual(await powers(), [0, 70, -70, -70, 0, 35]);
  await page.waitForTimeout(300);
  assert.equal((await text("log")).split("Shooter fired on port E").length, 3, "a held trigger fires once");
  await page.evaluate(() => { window.pads[0].buttons[4].value = 1; }); await page.waitForTimeout(300);
  assert.equal((await text("log")).split("Shooter reset on port E").length, 2, "L1 resets once");
  await page.evaluate(() => { window.pads = []; });
  await page.waitForTimeout(150);
  assert.deepEqual(await powers(), [0, 0, 0, 0, 0, 0], "unplugged gamepad must stop driving");

  // Hub goes silent, so the station stops by itself.
  await page.evaluate(() => { window.mute = true; });
  await page.waitForFunction(() => /stopped answering/.test(document.getElementById("notice").textContent));
  await page.evaluate(() => { window.mute = false; });
  await until("Press INIT");

  // STOP in the middle of INIT, then INIT again.
  await page.evaluate(() => { hub.uploaded = null; init(); stop(); });
  await until("Press INIT"); await page.waitForTimeout(200);
  assert.equal(await text("state"), "Press INIT");

  // Autonomous finishes by itself.
  await page.selectOption("#auto", "0");
  await page.click("#init"); await until("Ready"); await page.click("#start"); await until("Running");
  await until("Press INIT", 4000);
  assert.match(await text("log"), /Autonomous finished/);

  // The team's own program in a slot, then an empty slot.
  await page.selectOption("#auto", "2");
  await page.click("#init"); await until("Ready"); await page.click("#start"); await until("Running");
  await page.waitForTimeout(100); await page.click("#stop"); await until("Press INIT");
  await page.selectOption("#auto", "7");
  await page.click("#init"); await until("Ready"); await page.click("#start"); await until("Press INIT");
  assert.match(await text("notice"), /could not start slot 5/);

  // Link drop while running.
  await page.selectOption("#tele", "1");
  await page.click("#init"); await until("Ready"); await page.click("#start"); await until("Running");
  await page.evaluate(() => window.dropLink());
  await until("Reconnecting");
  assert.match(await text("notice"), /Lost the connection/);
  await until("Press INIT");
  assert.match(await text("hubname"), /Bluetooth/);
  await page.click("#connect"); await until("Connect a hub");
  await page.waitForTimeout(1500);
  assert.equal(await text("state"), "Connect a hub to begin", "Disconnect must not reconnect");

  // USB cable: leftover bytes first, then drive, unplug and plug back in.
  await page.evaluate(() => {
    bluetoothDevice = null;
    window.plugged = true;
    const port = {
      getInfo: () => ({ usbVendorId: 0x0694 }), readable: null, writable: null,
      async open(o) {
        if (o.baudRate !== 115200) throw new Error("baud");
        if (this.readable) throw new Error("already open");
        let ctl;
        this.readable = new ReadableStream({ start(c) { ctl = c; } });
        ctl.enqueue(Uint8Array.of(62, 62, 62, 32));
        const sim = await openDemo(b => { try { ctl.enqueue(b); } catch { /* closed */ } }, () => {});
        this.writable = new WritableStream({ write: b => sim.write(b) });
        window.unplug = () => { window.plugged = false; this.readable = null; ctl.error(new Error("device lost")); };
      },
      async close() { if (this.writable && this.writable.locked) throw new Error("locked"); this.readable = this.writable = null; },
    };
    window.serial = new EventTarget();
    serial.requestPort = async () => port;
    serial.getPorts = async () => window.plugged ? [port] : [];
    Object.defineProperty(navigator, "serial", { configurable: true, value: serial });
    serial.addEventListener("connect", () => setTimeout(autoUsb, 500));
    render();
  });
  await page.click("#usb"); await until("Press INIT");
  assert.match(await text("hubname"), /USB/);
  await page.click("#init"); await until("Ready"); await page.click("#start"); await until("Running");
  await page.evaluate(() => window.unplug());
  await until("Reconnecting"); await page.waitForTimeout(1300);
  await page.evaluate(() => { window.plugged = true; });
  await until("Press INIT");
  await page.waitForTimeout(200);
  assert.equal(await text("state"), "Press INIT", "must not drive after reconnecting");
  await page.click("#connect"); await until("Connect a hub"); await page.waitForTimeout(200);
  await page.evaluate(() => { serial.dispatchEvent(new Event("connect")); });
  await until("Press INIT");
  await page.evaluate(() => window.unplug()); await until("Reconnecting");
  await page.click("#connect"); await until("Connect a hub");

  // Demo hub, phone layout.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click("#demo"); await until("Press INIT"); await page.waitForTimeout(500);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll");
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace(".png", "-phone.png") });
  await page.click("#connect"); await until("Connect a hub");

  assert.deepEqual(errors, []);
  await browser.close();
  console.log("station: ok");
})().catch(e => { console.error(e); process.exit(1); });
