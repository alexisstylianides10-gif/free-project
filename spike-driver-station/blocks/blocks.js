/* Block programs for autonomous. The editor is Blockly. INIT turns the blocks into MicroPython, compiles it
   here in the browser and puts it on the hub together with runtime.py. index.html calls window.blockTools. */
(() => {
const C = { move: "#d6359f", motor: "#0a7cc4", shooter: "#d43a3a", light: "#7d4cdb", sound: "#b04bcb", event: "#c79300", control: "#dd7f00", sensor: "#1b8fa8", math: "#2f9e44", data: "#e0601a" };
const PORTS = [..."ABCDEF"].map((p, i) => [p, String(i)]);
const motorPort = () => pick("PORT", MOTOR_PORTS.map(i => PORTS[i]));
// Blocks that run motors can take several at once: every combination of the ports.
const motorPorts = () => {
  const sets = MOTOR_PORTS.reduce((all, p) => [...all, ...all.map(s => [...s, p])], [[]]).slice(1).sort((a, b) => a.length - b.length);
  return pick("PORT", sets.map(s => [s.map(p => PORTS[p][0]).join(" + "), s.join()]));
};
const WAYS = [["↻ clockwise", "1"], ["↺ counterclockwise", "-1"]];
const COLOR_NAMES = ["Red", "Yellow", "Green", "Blue", "White", "None"].map(c => [c.toLowerCase(), c.toUpperCase()]);
// Arguments: pick = dropdown, num/bool/any = a hole for another block, body = blocks inside.
const pick = (name, options) => ({ type: "field_dropdown", name, options });
const port = (name = "PORT") => pick(name, PORTS);
const num = (name, value) => ({ type: "input_value", name, check: ["Number"], value });
const bool = name => ({ type: "input_value", name, check: "Boolean" });
const body = name => ({ type: "input_statement", name });

/* One entry per block: type, colour, text, arguments, code(block helpers), options. */
const v = (x, n) => x.val(n), f = (x, n) => x.field(n);
const BLOCKS = {
  Events: [
    ["start", C.event, "▶ when autonomous starts", [], null, { hat: true }],
  ],
  Movement: [
    ["move_for", C.move, "move %1 for %2 %3", [pick("DIR", [["↑ forward", "1"], ["↓ backward", "-1"]]), num("N", 20), pick("UNIT", [["cm", "cm"], ["rotations", "rot"], ["degrees", "deg"], ["seconds", "s"]])],
      x => `await move(${f(x, "DIR")} * speed, ${f(x, "DIR")} * speed, ${v(x, "N")}, "${x.drive("UNIT")}")`],
    ["turn_for", C.move, "turn %1 %2 degrees", [pick("DIR", [["↱ right", "1"], ["↰ left", "-1"]]), num("N", 90)], x => `await turn(${x.drive("DIR")} * ${v(x, "N")})`],
    ["tank_for", C.move, "move with left %1 right %2 %% speed for %3 %4", [num("L", 50), num("R", 30), num("N", 1), pick("UNIT", [["rotations", "rot"], ["cm", "cm"], ["degrees", "deg"], ["seconds", "s"]])],
      x => `await move(${v(x, "L")}, ${v(x, "R")}, ${v(x, "N")}, "${x.drive("UNIT")}")`],
    ["move_start", C.move, "start moving %1", [pick("DIR", [["↑ forward", "1, 1"], ["↓ backward", "-1, -1"], ["↱ right", "1, -1"], ["↰ left", "-1, 1"]])],
      x => `drive(${x.drive("DIR").split(", ").map(d => d + " * speed").join(", ")})`],
    ["tank_start", C.move, "start moving with left %1 right %2 %% speed", [num("L", 50), num("R", 50)], x => (x.drive(), `drive(${v(x, "L")}, ${v(x, "R")})`)],
    ["move_stop", C.move, "stop moving", [], x => (x.drive(), "drive_stop()")],
    ["move_speed", C.move, "set movement speed to %1 %%", [num("N", 50)], x => `set_drive_speed(${v(x, "N")})`],
    ["move_cm", C.move, "set 1 wheel rotation to %1 cm", [num("N", 17.5)], x => `set_rotation(${v(x, "N")})`],
  ],
  Shooter: [
    ["shoot", C.shooter, "shoot", [], x => (x.shooter(), "await shoot()")],
    ["shooter_reset", C.shooter, "reset shooter to its start position", [], x => (x.shooter(), "await reset_shooter()")],
  ],
  Motors: [
    ["motor_for", C.motor, "run motors %1 %2 for %3 %4", [motorPorts(), pick("DIR", WAYS), num("N", 1), pick("UNIT", [["rotations", "rot"], ["degrees", "deg"], ["seconds", "s"]])],
      x => `await motor_run((${x.motor()},), ${f(x, "DIR")}, ${v(x, "N")}, "${f(x, "UNIT")}")`],
    ["motor_start", C.motor, "start motors %1 %2", [motorPorts(), pick("DIR", WAYS)], x => `motor_start((${x.motor()},), ${f(x, "DIR")})`],
    ["motor_stop", C.motor, "stop motors %1", [motorPorts()], x => `motor_stop((${x.motor()},))`],
    ["motor_speed", C.motor, "set motors %1 speed to %2 %%", [motorPorts(), num("N", 75)], x => `set_speed((${x.motor()},), ${v(x, "N")})`],
    ["motor_angle", C.motor, "motor %1 degrees counted", [motorPort()], x => `motor_angle(${x.motor()[0]})`, { out: "Number" }],
  ],
  Light: [
    ["write", C.light, "write %1", [{ type: "input_value", name: "TEXT", text: "Hello" }], x => `await write(${v(x, "TEXT")})`],
    ["icon", C.light, "show picture %1", [pick("ICON", ["Heart", "Happy", "Sad", "True", "False", "Arrow up", "Arrow down", "Arrow left", "Arrow right", "Circle", "Square", "Full"].map(n => [n.replace("True", "Check mark").replace("False", "Cross").toLowerCase(), n.toUpperCase().replace(" ", "_")]))], x => `hub.display.icon(Icon.${f(x, "ICON")})`],
    ["screen_off", C.light, "turn off the screen", [], () => "hub.display.off()"],
    ["button_light", C.light, "set center button light to %1", [pick("COLOR", ["Red", "Orange", "Yellow", "Green", "Cyan", "Blue", "Violet", "Magenta", "White", "None"].map(c => [c === "None" ? "off" : c.toLowerCase(), c.toUpperCase()]))], x => `hub.light.on(Color.${f(x, "COLOR")})`],
  ],
  Sound: [
    ["beep", C.sound, "play beep %1 for %2 seconds", [num("NOTE", 60), num("N", .2)], x => `await beep(${v(x, "NOTE")}, ${v(x, "N")})`],
  ],
  Control: [
    ["wait_for", C.control, "wait %1 seconds", [num("N", 1)], x => `await pause(${v(x, "N")})`],
    ["repeat", C.control, "repeat %1 times %2", [num("N", 4), body("DO")], x => `for _ in range(max(0, round(${v(x, "N")}))):\n${x.loop("DO")}`],
    ["forever", C.control, "forever %1", [body("DO")], x => `while True:\n${x.loop("DO")}`, { end: true }],
    ["if_then", C.control, "if %1 then %2", [bool("IF"), body("DO")], x => `if ${v(x, "IF")}:\n${x.inside("DO")}`],
    ["if_else", C.control, "if %1 then %2 else %3", [bool("IF"), body("DO"), body("ELSE")], x => `if ${v(x, "IF")}:\n${x.inside("DO")}\nelse:\n${x.inside("ELSE")}`],
    ["wait_until", C.control, "wait until %1", [bool("IF")], x => `while not ${v(x, "IF")}:\n    await wait(10)`],
    ["repeat_until", C.control, "repeat until %1 %2", [bool("IF"), body("DO")], x => `while not ${v(x, "IF")}:\n${x.loop("DO")}`],
    ["stop_all", C.control, "stop the program", [], () => "raise StopAll()", { end: true }],
  ],
  Sensors: [
    ["color_is", C.sensor, "color sensor %1 sees %2", [port(), pick("COLOR", COLOR_NAMES)], x => `(await color_is(${x.sensor("color")}, Color.${f(x, "COLOR")}))`, { out: "Boolean" }],
    ["reflection", C.sensor, "color sensor %1 reflected light %%", [port()], x => `(await reflection(${x.sensor("color")}))`, { out: "Number" }],
    ["distance", C.sensor, "distance sensor %1 in cm", [port()], x => `(await distance(${x.sensor("distance")}))`, { out: "Number" }],
    ["pressed", C.sensor, "force sensor %1 is pressed", [port()], x => `(await pressed(${x.sensor("force")}))`, { out: "Boolean" }],
    ["yaw", C.sensor, "gyro angle", [], () => "yaw()", { out: "Number" }],
    ["yaw_reset", C.sensor, "set gyro angle to 0", [], () => "reset_yaw()"],
    ["timer", C.sensor, "timer", [], () => "timer()", { out: "Number" }],
    ["timer_reset", C.sensor, "reset timer", [], () => "reset_timer()"],
  ],
  Operators: [
    ["math", C.math, "%1 %2 %3", [num("A", 1), pick("OP", [["+", "+"], ["−", "-"], ["×", "*"], ["÷", "/"]]), num("B", 1)], x => `(${v(x, "A")} ${f(x, "OP")} ${v(x, "B")})`, { out: "Number" }],
    ["random", C.math, "pick random %1 to %2", [num("A", 1), num("B", 10)], x => `random(${v(x, "A")}, ${v(x, "B")})`, { out: "Number" }],
    ["compare", C.math, "%1 %2 %3", [num("A", 10), pick("OP", [["<", "<"], ["=", "=="], [">", ">"]]), num("B", 50)], x => `(${v(x, "A")} ${f(x, "OP")} ${v(x, "B")})`, { out: "Boolean" }],
    ["logic", C.math, "%1 %2 %3", [bool("A"), pick("OP", [["and", "and"], ["or", "or"]]), bool("B")], x => `(${v(x, "A")} ${f(x, "OP")} ${v(x, "B")})`, { out: "Boolean" }],
    ["not", C.math, "not %1", [bool("A")], x => `(not ${v(x, "A")})`, { out: "Boolean" }],
    ["round", C.math, "round %1", [num("A", 1.5)], x => `round(${v(x, "A")})`, { out: "Number" }],
  ],
};
const CODE = {
  math_number: x => String(Number(x.field("NUM")) || 0),
  text: x => JSON.stringify(x.field("TEXT")),
  variables_get: x => x.variable(),
  variables_set: x => `${x.variable()} = ${x.val("VALUE")}`,
  math_change: x => `${x.variable()} += ${x.val("DELTA")}`,
};

/* ---------- Loading ---------- */
const here = new URL(".", document.currentScript.src).href;
const script = name => new Promise((resolve, reject) => {
  const s = document.createElement("script");
  s.src = here + "vendor/" + name; s.onload = resolve;
  s.onerror = () => reject(new Error("The block editor could not be loaded. Check the internet connection and reload the page."));
  document.head.append(s);
});
const file = async (name, as) => { const r = await fetch(here + name); if (!r.ok) throw new Error(`${name} could not be loaded.`); return r[as](); };
let loading = null;
const load = () => loading || (loading = (async () => {
  const [runtime, wasm] = await Promise.all([file("runtime.py", "text"), file("vendor/mpy-cross-v6.wasm", "arrayBuffer"), script("blockly.min.js"), script("mpy-cross-v6.js")]);
  define();
  return { runtime, wasm };
})().catch(e => { loading = null; throw e; }));

const contents = {}; // toolbox entries
function define() {
  for (const [category, list] of Object.entries(BLOCKS)) {
    contents[category] = [];
    for (const [type, colour, message, args, code, o = {}] of list) {
      const json = { type, colour, message0: message, args0: args.map(({ value, text, ...a }) => a), inputsInline: true };
      if (o.out) json.output = o.out;
      else { if (!o.hat) json.previousStatement = null; if (!o.end) json.nextStatement = null; }
      if (o.hat) json.hat = "cap";
      Blockly.common.defineBlocksWithJsonArray([json]);
      CODE[type] = code;
      const inputs = {};
      for (const a of args) {
        if (a.value !== undefined) inputs[a.name] = { shadow: { type: "math_number", fields: { NUM: a.value } } };
        if (a.text !== undefined) inputs[a.name] = { shadow: { type: "text", fields: { TEXT: a.text } } };
      }
      contents[category].push({ kind: "block", type, inputs });
    }
  }
}

/* ---------- Blocks to MicroPython ---------- */
const indent = s => s.replace(/^/gm, "    ");
function generate(json, settings) {
  const ws = new Blockly.Workspace();
  try {
    Blockly.serialization.workspaces.load(json, ws);
    const ports = new Set(), sensors = new Map(), variables = new Map();
    const need = role => {
      if (settings[role] < 0) throw new Error(`Choose the port of "${MOTORS[role]}" in Robot configuration.`);
      ports.add(settings[role]);
    };
    const helpers = b => ({
      field: n => b.getFieldValue(n),
      val: n => {
        const t = b.getInputTargetBlock(n);
        return t ? CODE[t.type](helpers(t)) : b.getInput(n).connection.getCheck()?.includes("Boolean") ? "False" : "0";
      },
      inside: n => indent(stack(b.getInputTargetBlock(n)) || "pass"),
      loop: n => indent([stack(b.getInputTargetBlock(n)), "await wait(1)"].filter(Boolean).join("\n")), // lets other stacks run
      variable: () => { const id = b.getFieldValue("VAR"); if (!variables.has(id)) variables.set(id, variables.size); return `V[${variables.get(id)}]`; },
      motor: () => { const list = b.getFieldValue("PORT").split(",").map(Number); list.forEach(p => ports.add(p)); return list; },
      sensor: kind => {
        const p = +b.getFieldValue("PORT");
        if (sensors.has(p) && sensors.get(p) !== kind) throw new Error(`Port ${"ABCDEF"[p]} is used for two different sensors.`);
        sensors.set(p, kind);
        return p;
      },
      drive: n => { need("left"); need("right"); return n && b.getFieldValue(n); },
      shooter: () => need("shooter"),
    });
    const stack = b => {
      const out = [];
      for (; b; b = b.getNextBlock()) out.push(CODE[b.type](helpers(b)));
      return out.join("\n");
    };
    const stacks = ws.getTopBlocks(true).filter(b => b.type === "start").map(b => stack(b.getNextBlock())).filter(Boolean);
    if (!stacks.length) throw new Error('The program is empty. Put blocks under "when autonomous starts".');
    for (const p of ports) if (sensors.has(p)) throw new Error(`Port ${"ABCDEF"[p]} is used for a motor and a sensor.`);
    const side = m => `(${settings[m]}, ${settings[m + "Rev"] ? -1 : 1})`;
    const before = `LEFT = ${side("left")}\nRIGHT = ${side("right")}\nSHOOTER = (${settings.shooter}, ${settings.shooterRev ? -1 : 1}, ${settings.angle}, ${settings.windup}, ${settings.comeBack ? "True" : "False"}, ${settings.around ? "True" : "False"})\n`;
    const after = [...variables.values()].map(i => `V[${i}] = 0\n`).join("")
      + stacks.map((s, i) => `\n\nasync def stack${i}():\n${indent(s)}\n`).join("")
      + `\n\nbegin([${[...ports]}], [${[...sensors].map(([p, kind]) => `("${kind}", ${p})`)}], [${stacks.map((_, i) => "stack" + i)}], ${settings.timer ? 30000 : 0})\n`;
    return { before, after };
  } finally { ws.dispose(); }
}
async function compile(program, settings) {
  const { runtime, wasm } = await load();
  const { before, after } = generate(program.json, settings);
  const source = before + runtime + after;
  const mpy = await new Promise((resolve, reject) => {
    MpyCross({
      arguments: ["main.py"], inputFileContents: source, wasmBinary: wasm.slice(0),
      callback: (status, data, out, err) => status === 0 ? resolve(data) : reject(new Error("The blocks could not be compiled: " + err.join(" "))),
    }).catch(reject);
  });
  const size = mpy.length, name = [...new TextEncoder().encode("__main__\0")];
  return { source, data: Uint8Array.from([...Protocol.u32(size), ...name, ...mpy]) };
}

/* ---------- Saved programs ---------- */
const KEY = "spike-ds-blocks";
// Steps: [block type, value of its N hole, fields]
const program = steps => {
  const build = ([[type, value, fields], ...rest]) => ({ type, fields, inputs: { N: { shadow: { type: "math_number", fields: { NUM: value } } } }, ...(rest.length && { next: { block: build(rest) } }) });
  return { blocks: { languageVersion: 0, blocks: [{ type: "start", x: 40, y: 40, next: { block: build(steps) } }] } };
};
const starter = () => program([["move_speed", 40, {}], ["move_for", 20, { DIR: "1", UNIT: "cm" }], ["turn_for", 90, { DIR: "1" }]]);
// Programs made for the team. Each is added once, so deleting it is final.
const READY_MADE = {
  "Forward, 45, 30 cm, 180": program([["move_speed", 40, {}], ["move_for", 5, { DIR: "1", UNIT: "s" }], ["turn_for", 45, { DIR: "1" }], ["move_for", 30, { DIR: "1", UNIT: "cm" }], ["turn_for", 180, { DIR: "1" }]]),
};
let programs = [];
// The motor on port A moved to F after version 18 of the page.
const update = json => JSON.parse(JSON.stringify(json), (k, b) => { if (b && /^motor_/.test(b.type) && b.fields && b.fields.PORT === "0") b.fields.PORT = "5"; return b; });
try { programs = JSON.parse(localStorage.getItem(KEY) || "[]").filter(p => p && p.name && p.json).map(p => ({ ...p, json: update(p.json) })); } catch { /* start empty */ }
const store = () => {
  try { localStorage.setItem(KEY, JSON.stringify(programs)); }
  catch { notice("The block program could not be saved in this browser. Use Save file in the editor."); }
};
const ops = new Map(); // program -> OpMode, so that a selection survives changes
function publish() {
  const list = programs.map(p => { if (!ops.has(p)) ops.set(p, { blocks: p }); const op = ops.get(p); op.name = p.name; return op; });
  setBlockPrograms(list);
}
const freeName = name => { let n = name, i = 2; while (programs.some(p => p.name === n)) n = `${name} ${i++}`; return n; };
function add(name, json) { const p = { name: freeName(name), json }; programs.push(p); store(); publish(); return p; }

/* ---------- Editor ---------- */
let ws = null, current = null, box = null;
function build() {
  const style = document.createElement("style");
  style.textContent = `
#editor { position: fixed; inset: 0; z-index: 10; display: flex; flex-direction: column; background: var(--panel); }
#editorBar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 8px 12px; border-bottom: 1px solid var(--line); }
#editorBar select { min-width: 150px; max-width: 46vw; }
#editorBar button { min-height: 40px; }
#editorDone { background: var(--go); color: #08130c; border: 0; font-weight: 700; margin-left: auto; }
#editorMsg { padding: 6px 12px; color: #ffb3ae; }
#blocklyArea { flex: 1; min-height: 0; position: relative; }
.blocklyToolboxCategoryLabel { color: #1d2125 !important; font: 600 15px system-ui, sans-serif !important; }
.blocklyToolboxSelected .blocklyToolboxCategoryLabel { color: #fff !important; }
.blocklyToolboxCategory { height: 38px !important; line-height: 38px !important; }
.blocklyWidgetDiv, .blocklyDropDownDiv, .blocklyTooltipDiv { z-index: 20 !important; }`;
  document.head.append(style);
  box = document.createElement("div");
  box.id = "editor"; box.hidden = true; box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Block programs");
  box.innerHTML = `<div id="editorBar"><select id="editorPick" aria-label="Program"></select>
    <button id="editorNew">New</button><button id="editorRename">Rename</button><button id="editorDelete">Delete</button>
    <button id="editorSave">Save file</button><button id="editorOpen">Open file</button><input id="editorFile" type="file" accept=".json" hidden>
    <button id="editorDone">Done</button></div><div id="editorMsg" role="alert" hidden></div><div id="blocklyArea"></div>`;
  document.body.append(box);
  $("editorPick").onchange = e => show(programs[e.target.value]);
  $("editorNew").onclick = () => { const n = prompt("Name of the new program", freeName("My auto")); if (n && n.trim()) show(add(n.trim(), starter())); };
  $("editorRename").onclick = () => { const n = prompt("New name", current.name); if (n && n.trim() && n.trim() !== current.name) { current.name = freeName(n.trim()); store(); publish(); list(); } };
  $("editorDelete").onclick = () => {
    if (!confirm(`Delete "${current.name}"? This cannot be undone.`)) return;
    programs.splice(programs.indexOf(current), 1); current = null;
    show(programs[0] || add("My auto", starter()));
    store(); publish();
  };
  $("editorSave").onclick = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ spikeBlocks: 1, name: current.name, json: current.json }, null, 1)], { type: "application/json" }));
    a.download = current.name.replace(/[^\w -]/g, "") + ".json"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $("editorOpen").onclick = () => $("editorFile").click();
  $("editorFile").onchange = async e => {
    const picked = e.target.files[0]; e.target.value = "";
    if (!picked) return;
    try {
      const p = JSON.parse(await picked.text());
      if (p.spikeBlocks !== 1 || typeof p.name !== "string") throw new Error();
      p.json = update(p.json || {});
      const test = new Blockly.Workspace();
      try { Blockly.serialization.workspaces.load(p.json, test); } finally { test.dispose(); }
      show(add(p.name, p.json));
    } catch { message("This file is not a block program from this driver station."); }
  };
  $("editorDone").onclick = () => { box.hidden = true; Blockly.hideChaff(); selectAuto(ops.get(current)); };
}
const message = s => { $("editorMsg").textContent = s || ""; $("editorMsg").hidden = !s; };
const list = () => { $("editorPick").replaceChildren(...programs.map((p, i) => new Option(p.name, i))); $("editorPick").value = programs.indexOf(current); };
function inject() {
  const theme = Blockly.Theme.defineTheme("station", {
    base: Blockly.Themes.Zelos,
    blockStyles: { math_blocks: { colourPrimary: C.math }, variable_blocks: { colourPrimary: C.data }, text_blocks: { colourPrimary: C.light } },
  });
  ws = Blockly.inject("blocklyArea", {
    renderer: "zelos", theme, media: here + "vendor/media/", sounds: false, trashcan: true,
    zoom: { controls: true, wheel: true, startScale: innerWidth < 700 ? .6 : .8 }, grid: { spacing: 40, length: 2, colour: "#ccc" },
    toolbox: { kind: "categoryToolbox", contents: [
      ...Object.keys(BLOCKS).map(name => ({ kind: "category", name, colour: BLOCKS[name][0][1], contents: contents[name] })),
      { kind: "category", name: "Variables", colour: C.data, custom: "VARIABLE" }] },
  });
  ws.addChangeListener(e => {
    if (e.isUiEvent || e.type === Blockly.Events.FINISHED_LOADING || !current || ws.loadingProgram) return;
    current.json = Blockly.serialization.workspaces.save(ws);
    store();
    let problem = "";
    try { generate(current.json, config); } catch (err) { problem = err.message; }
    message(problem);
  });
}
function show(p) {
  message();
  current = null; // keep the change events of loading away from the old program
  Blockly.Events.disable();
  try { Blockly.serialization.workspaces.load(p.json, ws); } finally { Blockly.Events.enable(); }
  ws.clearUndo();
  ws.scrollCenter();
  current = p;
  list();
}
async function open(op) {
  if (!box) build();
  await load();
  if (active()) return;
  box.hidden = false;
  if (!ws) inject();
  Blockly.svgResize(ws);
  show(op && op.blocks || current || programs[0] || add("My auto", starter()));
}

try {
  const given = JSON.parse(localStorage.getItem(KEY + "-given") || "[]");
  for (const [name, json] of Object.entries(READY_MADE)) if (!given.includes(name)) { programs.unshift({ name: freeName(name), json }); given.push(name); }
  localStorage.setItem(KEY + "-given", JSON.stringify(given));
  store();
} catch { /* private mode */ }
publish();
window.blockTools = { open, compile, load };
// Fetch the editor early so that it still opens if the internet goes away later.
addEventListener("load", () => { if (location.protocol !== "file:") load().catch(e => log(e.message, true)); });
})();
