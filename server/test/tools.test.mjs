import { test } from "node:test";
import assert from "node:assert/strict";
import { TOOLS, TOOL_NAMES, LOCAL_ONLY_TOOLS, actionsOf } from "../tools.mjs";
import { translate } from "../lib/actions.mjs";

const byName = (n) => TOOLS.find((t) => t.name === n);

test("v7 exposes 18 discipline tools with unique names", () => {
  assert.deepEqual(
    TOOLS.map((t) => t.name),
    ["studio", "explore", "instance", "build", "terrain", "environment", "script", "ui",
      "animation", "vfx", "audio", "asset", "mesh", "playtest", "view", "design", "monetize", "uikit"],
  );
  assert.equal(TOOL_NAMES.size, TOOLS.length);
});

test("every tool takes a required `action` enum and documents each action", () => {
  for (const t of TOOLS) {
    const actions = t.inputSchema.properties.action?.enum;
    assert.ok(Array.isArray(actions) && actions.length > 0, `${t.name} has no action enum`);
    assert.deepEqual(t.inputSchema.required, ["action"], `${t.name}: only action is required`);
    assert.deepEqual(actionsOf(t.name), actions);
    for (const a of actions) {
      assert.ok(t.description.includes(`${a}:`) || t.description.includes(`${a} `) || t.description.includes(`• ${a}`),
        `${t.name} description doesn't mention action ${a}`);
    }
  }
  assert.deepEqual(actionsOf("nope"), []);
});

test("studio_target is optional on every tool except local-only ones", () => {
  for (const t of TOOLS) {
    const has = Object.prototype.hasOwnProperty.call(t.inputSchema.properties, "studio_target");
    if (LOCAL_ONLY_TOOLS.has(t.name)) {
      assert.equal(has, false, `${t.name} must not take studio_target`);
    } else {
      assert.ok(has, `${t.name} should take studio_target`);
      assert.equal(t.inputSchema.properties.studio_target.type, "string");
    }
    assert.ok(!t.inputSchema.required.includes("studio_target"));
  }
});

test("domain `target` params stay separate from studio_target", () => {
  // build align and view camera/marker use `target` as a domain path.
  for (const n of ["build", "view"]) {
    const t = byName(n);
    assert.equal(t.inputSchema.properties.target.type, "string", `${n}.target`);
    assert.ok(t.inputSchema.properties.studio_target, `${n}.studio_target`);
  }
});

test("mesh declares every argument its translator reads", () => {
  // Clients that only send declared parameters (Gemini) would drop the rest.
  const declared = byName("mesh").inputSchema.properties;
  for (const args of [
    { action: "create", ops: [{ op: "flip" }] },
    { action: "edit", path: "Workspace.M", ops: [{ op: "flip" }] },
    { action: "info" },
    { action: "restore" },
    { action: "publish", path: "Workspace.M" },
  ]) {
    const read = new Set();
    translate("mesh", new Proxy(args, {
      get(t, k) {
        if (typeof k === "string") read.add(k);
        return t[k];
      },
    }));
    for (const k of read) assert.ok(Object.hasOwn(declared, k), `mesh ${args.action} reads undeclared \`${k}\``);
  }
});

test("monetize declares every argument its translator reads", () => {
  const declared = byName("monetize").inputSchema.properties;
  for (const args of [
    { action: "list", universe: 1, kind: "pass" },
    { action: "create", kind: "product", name: "X", price: 5, description: "d", icon: "C:/i.png", for_sale: true },
    { action: "update", kind: "pass", id: 3, name: "X", price: 5, description: "d", icon: "C:/i.png", for_sale: false },
    { action: "check", universe: 1 },
    { action: "settings", universe: 1, place: 2, server_size: 4 },
  ]) {
    const read = new Set();
    translate("monetize", new Proxy(args, {
      get(t, k) {
        if (typeof k === "string") read.add(k);
        return t[k];
      },
    }));
    for (const k of read) assert.ok(Object.hasOwn(declared, k), `monetize ${args.action} reads undeclared \`${k}\``);
  }
});

test("ui convert declares every argument its translator reads, and says that a plan comes first", () => {
  const declared = byName("ui").inputSchema.properties;
  const read = new Set();
  translate("ui", new Proxy({ action: "convert", page: "C:/shop.html" }, {
    get(t, k) {
      if (typeof k === "string") read.add(k);
      return t[k];
    },
  }));
  for (const k of ["page", "desktop", "name", "parent", "apply", "upload", "replace"]) assert.ok(read.has(k), k);
  for (const k of read) assert.ok(Object.hasOwn(declared, k), `ui convert reads undeclared \`${k}\``);
  const line = byName("ui").description.split("\n").find((one) => one.startsWith("• convert"));
  assert.match(line, /local only.*Plans first; `apply` builds\. `upload` once the user approved the page/);
  assert.match(declared.replace.description, /convert: also one edited or made by hand/);
});

test("tool descriptions stay within a sane size budget", () => {
  // 63,000 until 2026-10-04; build lint added about 750 characters, uikit about 2,100.
  // 2026-10-06: descriptions shrunk from 65,964 to ~54,500 so new actions fit (cap kept).
  // 2026-12-12: 67,000 for playtest debug (about 1,000 characters; main stood at 65,929).
  // 2026-12-17: 67,500 for script test (about 480 characters after trimming; main stood at 66,989).
  // 2026-12-21: 68,000 for playtest input's gui, type_text and scroll (about 220 characters after trimming; main stood at 67,491).
  // 2026-12-24: 68,500 for script install (about 300 characters after trimming; main stood at 67,808).
  // 2026-12-28: 69,000 for playtest input's touch steps (about 260 characters after trimming; main stood at 68,498).
  // 2026-12-28: 69,300 for ui convert (about 580 characters, 280 of them trimmed off ui; main stood at 68,764).
  const total = JSON.stringify(TOOLS).length;
  assert.ok(total < 69_300, `tool schemas are ${total} chars`);
  for (const t of TOOLS) assert.ok(t.description.length < 4000, `${t.name} description is ${t.description.length} chars`);
});

test("build lint declares every argument its translator reads", () => {
  const declared = byName("build").inputSchema.properties;
  const read = new Set();
  translate("build", new Proxy({ action: "lint", paths: ["A"], goals: ["B"] }, {
    get(t, k) {
      if (typeof k === "string") read.add(k);
      return t[k];
    },
  }));
  for (const k of read) assert.ok(Object.hasOwn(declared, k), `build lint reads undeclared \`${k}\``);
});

test("deep checkpoints: explore snapshot and instance restore declare every argument they read", () => {
  for (const [tool, args] of [
    ["explore", { action: "snapshot", snapshot: "a", root: "Workspace.T", deep: true }],
    ["explore", { action: "snapshot", list: true }],
    ["explore", { action: "diff", snapshot: "a" }],
    ["instance", { action: "restore", snapshot: "a", paths: ["Workspace.T"], dry_run: true, force: false }],
  ]) {
    const declared = byName(tool).inputSchema.properties;
    const read = new Set();
    translate(tool, new Proxy(args, {
      get(t, k) {
        if (typeof k === "string") read.add(k);
        return t[k];
      },
    }));
    for (const k of read) assert.ok(Object.hasOwn(declared, k), `${tool} ${args.action} reads undeclared \`${k}\``);
  }
  // The skill rules the schema carries: a dry run first, the narrowest paths, force for a whole service.
  const restore = byName("instance").description.split("\n").find((line) => line.startsWith("• restore:"));
  assert.match(restore, /deep:true/);
  assert.match(restore, /`dry_run` first.*narrowest `paths`.*`force`/);
  assert.match(restore, /pre-playtest/);
  assert.match(byName("explore").description, /`deep`:.*kept until plugin reload/);
});

test("playtest walk: the real player character in its own Play test, from Edit mode; the old walk by engine npc", () => {
  const d = byName("playtest").description;
  const walk = d.split("\n").find((line) => line.startsWith("• walk:"));
  assert.match(walk, /Edit mode/);
  assert.match(walk, /own Play test/);
  assert.match(walk, /player's character/);
  assert.match(walk, /rides its moving platforms/);
  assert.match(walk, /engine.*npc/);
  // walk is not one of the actions that need a running play test
  assert.doesNotMatch(d, /player, move, walk,/);
  const p = byName("playtest").inputSchema.properties;
  assert.deepEqual(p.engine.enum, ["npc"]);
  assert.equal("type" in p.goal, false); // a path or [x,y,z]
  assert.ok(p.course);
});

test("explore route declares every argument its translator reads", () => {
  const declared = byName("explore").inputSchema.properties;
  const read = new Set();
  const d = translate("explore", new Proxy({ action: "route", goal: "Workspace.Obby.Finish", start: [0, 5, 0], course: "Workspace.Obby", agent: { walk_speed: 24 } }, {
    get(t, k) {
      if (typeof k === "string") read.add(k);
      return t[k];
    },
  }));
  assert.equal(d.command, "route_plan");
  for (const k of read) assert.ok(Object.hasOwn(declared, k), `explore route reads undeclared \`${k}\``);
});

test("studio declares every argument its translator reads, within its schema budget", () => {
  const studio = byName("studio");
  const declared = studio.inputSchema.properties;
  for (const args of [
    { action: "attach", studio: "a", claim: { mode: "soft" } },
    { action: "join", studio: "a" },
    { action: "name", name: "HUD UI" },
    { action: "lease", paths: ["Workspace.A"], note: "n" },
    { action: "release", paths: ["Workspace.A"], force: true },
    { action: "who" },
  ]) {
    const read = new Set();
    translate("studio", new Proxy(args, {
      get(t, k) {
        if (typeof k === "string") read.add(k);
        return t[k];
      },
    }));
    for (const k of read) assert.ok(Object.hasOwn(declared, k), `studio ${args.action} reads undeclared \`${k}\``);
  }
  // Shared Studio (2026-11-09) added ~1,200 characters to a ~1,200-character tool.
  assert.ok(JSON.stringify(studio).length < 2_400, `studio schema is ${JSON.stringify(studio).length} chars`);
});
