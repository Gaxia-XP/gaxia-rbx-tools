import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { classify, splitPath, isPrefix, CLASSIFIED } from "../../lib/broker/effects.mjs";
import { translate } from "../../lib/actions.mjs";
import { TOOLS, actionsOf } from "../../tools.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const read = (p) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
const lua = read("plugin/GaxiaRbxTools.lua");

test("every plugin handler has an explicit entry, and every entry is a handler", () => {
  const handlers = [...lua.matchAll(/^\s*handlers\.([A-Za-z_]+)\s*=/gm)].map((m) => m[1]);
  assert.ok(handlers.length > 90, `only found ${handlers.length} handlers`);
  for (const internal of ["__stop_play", "__assign_studio_id"]) assert.ok(handlers.includes(internal), internal);
  assert.deepEqual(handlers.filter((h) => !CLASSIFIED.has(h)), []);
  assert.deepEqual([...CLASSIFIED].filter((h) => !handlers.includes(h)), []);
});

test("every command the server sends has an entry", () => {
  const src = ["server/lib/actions.mjs", "server/server.mjs", "server/lib/assets/monetize.mjs", "server/lib/uikit/index.mjs", "server/lib/htmlui/index.mjs",
    "server/lib/assets/asset-vet.mjs", "server/lib/luau/script-guard.mjs", "server/lib/assets/kit-audit.mjs", "server/lib/broker/broker-core.mjs"].map(read).join("\n");
  const commands = new Set([...src.matchAll(/(?:\bplugin|runPlugin|send|pin\.submit)\("(\w+)"|\bsend3\(send, "(\w+)"|(?:submitControl|enqueueControl)\([^,]+, "(\w+)"/g)]
    .map((m) => m[1] ?? m[2] ?? m[3]));
  for (const c of ["asset_insert", "kit_build", "editable_mesh_build", "__stop_play", "__assign_studio_id"]) assert.ok(commands.has(c), c);
  assert.deepEqual([...commands].filter((c) => !CLASSIFIED.has(c)), []);
});

// One realistic call per tool action.
const SAMPLES = {
  studio: { status: {}, list: {}, attach: { studio: "abc" }, detach: {}, join: { studio: "abc" }, name: { name: "HUD UI" }, lease: { paths: ["Workspace.Map"] }, release: {}, who: {} },
  explore: {
    overview: {}, tree: { path: "Workspace" }, inspect: { paths: ["Workspace.A"] }, find: { name: "Coin" }, selection: {},
    read_script: { path: "ServerScriptService.Main" }, grep: { pattern: "Touched" }, raycast: { from: [0, 10, 0], direction: [0, -1, 0] },
    region: { center: [0, 0, 0], radius: 10 }, pathfind: { start: [0, 0, 0], goal: [10, 0, 0] },
    route: { goal: "Workspace.Obby.Finish" }, snapshot: { deep: true }, diff: {},
  },
  instance: {
    create: { items: [{ class: "Part", name: "Floor" }, { class: "Folder", name: "Props", parent: "Workspace.Map" }] },
    set: { items: [{ path: "Workspace.A", properties: { Anchored: true } }] },
    delete: { paths: ["Workspace.A"] },
    clone: { path: "Workspace.A", pattern: "grid", count_x: 3, count_z: 2 },
    undo: {}, redo: {},
    restore: { snapshot: "before", paths: ["Workspace.Map"] },
  },
  build: {
    align: { source: "Workspace.Lamp", target: "Workspace.Table", side: "+y" },
    drop: { paths: ["Workspace.Crate"] },
    pivot: { paths: ["Workspace.Door"], rotate: [0, 90, 0] },
    group: { paths: ["Workspace.A", "Workspace.B"], name: "House" },
    csg: { paths: ["Workspace.Wall", "Workspace.Hole"], mode: "subtract" },
    weld: { root: "Workspace.Car" },
    collision: { paths: ["Workspace.Ghost"], group: "Ghosts" },
    voxels: { grid: ["RR"], palette: { R: "#ff0000" } },
    scatter: { templates: ["ServerStorage.Tree"], count: 20, min: [-50, 100, -50], max: [50, -10, 50] },
    texture: { paths: ["Workspace.Map"], tile: 4 },
    lint: { paths: ["Workspace.Map"] },
  },
  terrain: {
    fill: { shape: "ball", material: "Grass", center: [0, 0, 0], radius: 10 },
    replace: { min: [0, 0, 0], max: [8, 8, 8], material: "Grass", to_material: "Sand" },
    clear: { min: [0, 0, 0], max: [8, 8, 8] },
    generate: { min: [-256, 0, -256], max: [256, 0, 256] },
  },
  environment: { apply: { preset: "sunset" }, inspect: {} },
  script: {
    write: { items: [{ path: "ServerScriptService.Main", source: "print(1)" }, { parent: "StarterPlayer.StarterPlayerScripts", name: "Client", type: "LocalScript", source: "" }] },
    edit: { path: "ServerScriptService.Main", edits: [{ old: "a", new: "b" }] },
    revert: { path: "ServerScriptService.Main", to_hash: "0123abcd" },
    check: { path: "ServerScriptService.Main" },
    lint: {},
    typecheck: {},
    install_gaxia: {},
    sync: { project: "C:/dev/game" },
    sync_pull: { project: "C:/dev/game-studio" },
    sync_status: {},
    sync_release: { project: "C:/dev/game" },
    run: { code: "print(1)" },
    test: { code: "assert(true)" },
    install: { kit: "admin-panel" },
  },
  ui: {
    build: { tree: { class: "ScreenGui", name: "HUD", children: [] } },
    style: { sheet: "Main", tokens: { Accent: "#ff0000" } },
    theme: { theme: { Accent: "#ff0000" } },
    lint: { path: "StarterGui.HUD" },
    inspect: { path: "StarterGui.HUD" },
    export: { path: "StarterGui.HUD", apply: true },
    convert: { page: "C:/mockups/shop.html", apply: true },
  },
  animation: {
    rig: { kind: "R15", name: "Hero" },
    joints: { rig: "Workspace.Hero" },
    create: { rig: "Workspace.Hero", name: "Wave", keyframes: [{ time: 0, poses: {} }] },
    preview: { rig: "Workspace.Hero", animation: "ServerStorage.RBX_ANIMSAVES.Hero.Wave" },
    stop: { rig: "Workspace.Hero" },
    info: { animation: "ServerStorage.RBX_ANIMSAVES.Hero.Wave" },
    publish: { animation: "ServerStorage.RBX_ANIMSAVES.Hero.Wave" },
  },
  vfx: { create: { preset: "fire", parent: "Workspace.Torch" }, emit: { paths: ["Workspace.Torch.Fire"] }, presets: {} },
  audio: {
    preview: { sound_id: 123 },
    create: { items: [{ sound_id: 123, name: "Music", parent: "SoundService" }], groups: [{ name: "SFX" }] },
    inspect: {}, stop: {},
  },
  asset: {
    search: { query: "tree" }, info: { asset_id: 1 }, insert: { asset_id: 1 }, scan: { path: "Workspace.Kit" },
    kit_audit: { path: "Workspace.Kit" }, upload: { file: "C:/a.png" }, import: { file: "C:/a.glb" },
  },
  mesh: {
    create: { shape: "box", name: "Rock" },
    edit: { path: "Workspace.Rock", ops: [{ op: "noise" }] },
    info: { path: "Workspace.Rock" },
    restore: { paths: ["Workspace.Rock"] },
    publish: { path: "Workspace.Rock" },
  },
  playtest: {
    start: {}, stop: {}, run: { code: "return 1" }, console: {}, input: { actions: [{ type: "key", key: "W" }] }, player: {},
    move: { direction: [1, 0, 0] }, walk: { start: [0, 0, 0], goal: [10, 0, 0] }, npc: { name: "Bob" },
    give_tool: { tool: "ServerStorage.Sword" }, fire_remote: { remote: "ReplicatedStorage.Buy" }, profile: {},
    debug: { breakpoints: [{ path: "ServerScriptService.Shop", line: 3 }] },
  },
  view: {
    screenshot: {}, diff: {}, camera: { preset: "top" }, select: { paths: ["Workspace.A"] },
    highlight: { paths: ["Workspace.A"] }, marker: { label: "here", position: [0, 0, 0] }, clear: {},
  },
  design: { fetch: { url: "https://x" }, generate: { prompt: "x" }, sketch: { shapes: [{}] }, list: {}, show: { name: "x" } },
  monetize: { list: {}, create: { kind: "pass", name: "VIP", for_sale: false }, update: { kind: "pass", id: 1, name: "VIP" }, check: {}, settings: {} },
  uikit: { catalog: {}, build: { spec: [] }, check: { path: "StarterGui.HUD" }, retheme: { path: "StarterGui.HUD", theme: "dark" } },
};

test("the samples cover every tool action", () => {
  for (const t of TOOLS) {
    for (const action of actionsOf(t.name)) assert.ok(SAMPLES[t.name]?.[action], `no sample for ${t.name} ${action}`);
  }
});

test("every plugin write a tool action sends names the paths it writes", () => {
  let writes = 0;
  for (const t of TOOLS) {
    for (const action of actionsOf(t.name)) {
      const out = translate(t.name, { action, ...SAMPLES[t.name][action] });
      assert.notEqual(out.kind, "error", `${t.name} ${action}: ${out.error}`);
      if (out.kind !== "plugin") continue;
      const c = classify(out.command, out.payload);
      if (c.effect !== "write" || c.code) continue;
      writes++;
      assert.ok(c.paths.length > 0, `${t.name} ${action} (${out.command}) has no paths`);
    }
  }
  assert.ok(writes > 35, `only ${writes} path writes`);
});

const pluginCall = (tool, args) => {
  const out = translate(tool, args);
  assert.equal(out.kind, "plugin", JSON.stringify(out));
  return classify(out.command, out.payload);
};

test("paths come from the payload keys the plugin uses", () => {
  const cases = [
    ["instance", SAMPLES.instance.create, ["Workspace.Floor", "Workspace.Map.Props"]],
    ["instance", { action: "create", parent: "ReplicatedStorage", items: [{ class: "Folder" }] }, ["ReplicatedStorage"]],
    ["instance", SAMPLES.instance.clone, ["Workspace.A"]],
    ["instance", { action: "clone", path: "Workspace.A", parent: "Workspace.Copies", name: "B" }, ["Workspace.Copies.B"]],
    ["build", SAMPLES.build.align, ["Workspace.Lamp"]],
    ["build", SAMPLES.build.group, ["Workspace.A", "Workspace.B", "Workspace.House"]],
    ["build", SAMPLES.build.voxels, ["Workspace.VoxelModel"]],
    ["build", SAMPLES.build.scatter, ["Workspace.Scatter"]],
    ["terrain", SAMPLES.terrain.fill, ["Workspace.Terrain"]],
    ["environment", SAMPLES.environment.apply, ["Lighting"]],
    ["script", SAMPLES.script.write, ["ServerScriptService.Main", "StarterPlayer.StarterPlayerScripts.Client"]],
    ["ui", SAMPLES.ui.build, ["StarterGui.HUD"]],
    ["ui", { action: "build", parent: "Workspace.Board.SurfaceGui", tree: [{ class: "Frame", name: "A" }, { class: "Frame", name: "B" }] },
      ["Workspace.Board.SurfaceGui.A", "Workspace.Board.SurfaceGui.B"]],
    ["ui", SAMPLES.ui.style, ["ReplicatedStorage.Design.Main"]],
    ["animation", SAMPLES.animation.rig, ["Workspace.Hero"]],
    ["animation", SAMPLES.animation.create, ["ServerStorage.RBX_ANIMSAVES.Hero.Wave"]],
    ["vfx", SAMPLES.vfx.create, ["Workspace.Torch"]],
    ["vfx", { action: "create", preset: "beam", from: "Workspace.A", to: "Workspace.B" }, ["Workspace.A", "Workspace.B"]],
    ["audio", SAMPLES.audio.create, ["SoundService.SFX", "SoundService.Music"]],
    ["mesh", SAMPLES.mesh.create, ["Workspace.Rock"]],
    ["mesh", { action: "create", from: "Workspace.Model.Rock", shape: "box" }, ["Workspace.Model.Rock", "Workspace.Model"]],
    ["playtest", SAMPLES.playtest.npc, ["Workspace.Bob"]],
  ];
  for (const [tool, args, paths] of cases) {
    const action = args.action ?? Object.keys(SAMPLES[tool]).find((a) => SAMPLES[tool][a] === args);
    assert.deepEqual(pluginCall(tool, { action, ...args }).paths, paths, `${tool} ${action}`);
  }
});

test("payloads local ops send name their paths", () => {
  assert.deepEqual(classify("asset_insert", { assetId: 1, parent: "Workspace" }).paths, ["Workspace"]);
  assert.deepEqual(classify("asset_insert", { assetId: 1, parent: "Workspace", name: "Tree", retry: true }).paths, ["Workspace.Tree"]);
  assert.deepEqual(classify("asset_release", { container: "ServerStorage.Quarantine_1", token: "t", verdict: "clean", parent: "Workspace" }).paths,
    ["ServerStorage.Quarantine_1", "Workspace"]);
  assert.deepEqual(classify("editable_mesh_build", { sessionId: "s", name: "Boat", parent: "Workspace", vertices: [] }).paths, ["Workspace.Boat"]);
  const kit = classify("kit_build", { theme: "dark", roots: [{ container: "StarterGui", name: "HUD", replace: false, nodes: [] }] });
  assert.deepEqual(kit, { effect: "write", paths: ["StarterGui.HUD"], destructive: false, code: false });
  assert.deepEqual(classify("kit_retheme", { theme: "dark", root: { container: "StarterGui", name: "HUD", nodes: [] } }).paths, ["StarterGui.HUD"]);
  for (const r of ["asset_collect", "resolve_image_id", "anim_serialize", "anim_publish_dialog", "kit_probe", "kit_check", "plugin_info", "get_asset_info"]) {
    assert.equal(classify(r, {}).effect, "read", r);
  }
});

test("reads are reads, with no paths", () => {
  for (const [tool, action] of [["explore", "tree"], ["explore", "read_script"], ["explore", "grep"], ["explore", "find"], ["explore", "raycast"], ["explore", "route"],
    ["explore", "snapshot"], ["build", "lint"], ["ui", "lint"], ["ui", "inspect"], ["script", "check"], ["playtest", "console"],
    ["view", "camera"], ["view", "select"], ["view", "clear"], ["environment", "inspect"], ["mesh", "info"]]) {
    assert.deepEqual(pluginCall(tool, { action, ...SAMPLES[tool][action] }), { effect: "read", paths: [], destructive: false, code: false }, `${tool} ${action}`);
  }
  assert.equal(classify("script_edit_preview", { path: "ServerScriptService.Main" }).effect, "read");
  // read-only forms of commands that can write
  assert.equal(pluginCall("ui", { action: "export", path: "StarterGui.HUD" }).effect, "read");
  assert.equal(pluginCall("ui", { action: "style" }).effect, "read");
  assert.equal(pluginCall("ui", { action: "style", sheet: "Main" }).effect, "read");
  assert.equal(pluginCall("ui", { action: "theme" }).effect, "read");
  assert.equal(pluginCall("instance", { action: "restore", snapshot: "s", paths: ["Workspace.A"], dry_run: true }).effect, "read");
});

test("playtest, undo and redo", () => {
  const c = (tool, args) => pluginCall(tool, args).effect;
  assert.equal(c("playtest", { action: "start" }), "play_start");
  assert.equal(c("playtest", { action: "start", mode: "run_server" }), "play_start");
  assert.equal(c("playtest", { action: "stop" }), "play_stop");
  assert.equal(c("playtest", { action: "run", code: "return 1" }), "play_run");
  assert.equal(c("playtest", { action: "walk", start: [0, 0, 0], goal: [1, 0, 0] }), "play_run");
  assert.equal(c("instance", { action: "undo" }), "undo");
  assert.equal(c("instance", { action: "redo", count: 3 }), "undo");
  assert.deepEqual(classify("__stop_play", {}), { effect: "play_stop", paths: [], destructive: false, code: false });
  assert.deepEqual(classify("npc_walk_path", { start: [0, 0, 0], goal: [1, 0, 0] }).effect, "play_run");
  assert.deepEqual(classify("route_walk", { goal: "Workspace.A" }).effect, "play_run");
  assert.deepEqual(classify("undo", { count: 1 }), { effect: "undo", paths: [], destructive: false, code: false });
  assert.equal(classify("__assign_studio_id", { studio_id: "x" }).effect, "read");
});

test("arbitrary code is a write with no paths", () => {
  assert.deepEqual(pluginCall("script", { action: "run", code: "workspace.A:Destroy()" }), { effect: "write", paths: [], destructive: false, code: true });
});

test("destructive writes", () => {
  const d = (tool, args) => pluginCall(tool, args);
  assert.deepEqual(d("instance", { action: "set", items: [{ path: "Workspace.A", properties: { Name: "B" } }] }),
    { effect: "write", paths: ["Workspace.A", "Workspace.B"], destructive: true, code: false });
  assert.deepEqual(d("instance", { action: "set", items: [{ path: "Workspace.A", properties: { Parent: "ServerStorage" } }] }),
    { effect: "write", paths: ["Workspace.A", "ServerStorage.A"], destructive: true, code: false });
  assert.deepEqual(d("instance", { action: "set", items: [{ paths: ["Workspace.A"], parent: "Workspace.Map", name: "Door" }] }).paths,
    ["Workspace.A", "Workspace.Map.Door"]);
  assert.equal(d("instance", { action: "set", items: [{ path: "Workspace.A", properties: { Color: "#fff" } }] }).destructive, false);
  assert.deepEqual(d("instance", { action: "delete", ...SAMPLES.instance.delete }),
    { effect: "write", paths: ["Workspace.A"], destructive: true, code: false });
  assert.deepEqual(d("instance", { action: "restore", snapshot: "s", paths: ["Workspace.Map"] }),
    { effect: "write", paths: ["Workspace.Map"], destructive: true, code: false });
  assert.deepEqual(d("instance", { action: "restore", snapshot: "s", force: true }),
    { effect: "write", paths: ["game"], destructive: true, code: false });
  assert.deepEqual(d("ui", { action: "build", tree: { class: "ScreenGui", name: "HUD" }, replace: true }),
    { effect: "write", paths: ["StarterGui.HUD"], destructive: true, code: false });
  assert.equal(d("ui", { action: "build", tree: { class: "ScreenGui", name: "HUD" } }).destructive, false);
  assert.equal(d("ui", { action: "build", mode: "structure", merge: true, prune: true, tree: { class: "ScreenGui", name: "HUD" } }).destructive, true);
  assert.deepEqual(d("terrain", { action: "clear", all: true }), { effect: "write", paths: ["Workspace.Terrain"], destructive: true, code: false });
  assert.equal(d("terrain", { action: "fill", ...SAMPLES.terrain.fill }).destructive, false);
  assert.equal(d("build", { action: "csg", ...SAMPLES.build.csg }).destructive, true);
  assert.equal(d("build", { action: "csg", paths: ["Workspace.A", "Workspace.B"], mode: "union", keep: ["originals"] }).destructive, false);
  // texture adds and replaces Textures on every part below its paths
  assert.deepEqual(d("build", { action: "texture", ...SAMPLES.build.texture }), { effect: "write", paths: ["Workspace.Map"], destructive: true, code: false });
  assert.equal(d("build", { action: "group", ...SAMPLES.build.group }).destructive, true);
  assert.equal(d("mesh", { action: "create", from: "Workspace.Rock", replace: true, shape: "box" }).destructive, true);
  assert.equal(d("environment", { action: "apply", remove: ["Bloom"] }).destructive, true);
  assert.equal(classify("kit_build", { roots: [{ container: "StarterGui", name: "HUD", replace: true }] }).destructive, true);
  // a destructive command with no path is the whole place
  assert.deepEqual(classify("instance_delete", {}).paths, ["game"]);
  // B7: writes that change what is below their paths count as destructive (a lease below blocks them)
  assert.deepEqual(d("mesh", { action: "restore" }), { effect: "write", paths: ["game"], destructive: true, code: false });
  assert.equal(d("mesh", { action: "restore", paths: ["Workspace.Rock"], force: true }).destructive, true);
  assert.equal(d("mesh", { action: "restore", ...SAMPLES.mesh.restore }).destructive, false);
  assert.deepEqual(d("ui", { action: "theme", ...SAMPLES.ui.theme }),
    { effect: "write", paths: ["ReplicatedStorage", "StarterGui"], destructive: true, code: false });
  assert.equal(d("ui", { action: "export", ...SAMPLES.ui.export }).destructive, true);
  assert.equal(d("build", { action: "weld", ...SAMPLES.build.weld }).destructive, true);
  assert.equal(d("build", { action: "collision", ...SAMPLES.build.collision }).destructive, true);
});

test("unknown commands are writes to what the generic extractor finds", () => {
  assert.deepEqual(classify("future_op", { items: [{ path: "Workspace.A" }, { parent: "Workspace", name: "B" }], root: "ServerStorage.X" }),
    { effect: "write", paths: ["Workspace.A", "Workspace.B", "ServerStorage.X"], destructive: false, code: false });
  assert.deepEqual(classify("future_op", { parent: "StarterGui", tree: { name: "Menu" } }).paths, ["StarterGui.Menu"]);
  assert.deepEqual(classify("future_op", undefined), { effect: "write", paths: [], destructive: false, code: false });
  assert.deepEqual(classify("constructor", {}).effect, "write");
});

test("splitPath", () => {
  assert.deepEqual(splitPath("Workspace.A.B"), ["Workspace", "A", "B"]);
  assert.deepEqual(splitPath("game.Workspace.A"), ["Workspace", "A"]);
  assert.deepEqual(splitPath("Game.Workspace"), ["Workspace"]);
  assert.deepEqual(splitPath("GAME.Workspace"), ["Workspace"]);
  assert.deepEqual(splitPath("game"), []);
  assert.deepEqual(splitPath("Game"), []);
  assert.deepEqual(splitPath(""), []);
  assert.deepEqual(splitPath("  "), []);
  assert.deepEqual(splitPath(undefined), []);
  assert.deepEqual(splitPath("gameplay.A"), ["gameplay", "A"]);
  assert.deepEqual(splitPath('Workspace["a.b"].C'), ["Workspace", "a.b", "C"]);
  assert.deepEqual(splitPath("Workspace['a.b']"), ["Workspace", "a.b"]);
  assert.deepEqual(splitPath('game["Workspace"]["x.y"]'), ["Workspace", "x.y"]);
  assert.deepEqual(splitPath('Workspace["a"]B'), ["Workspace", "a", "B"]);
  assert.deepEqual(splitPath("Workspace..A."), ["Workspace", "A"]);
  assert.deepEqual(splitPath('Workspace["open.end'), ['Workspace["open.end']); // unclosed: kept as text, like the plugin
  assert.deepEqual(splitPath("Workspace.a b"), ["Workspace", "a b"]);
});

test("isPrefix", () => {
  assert.equal(isPrefix([], ["Workspace"]), true);
  assert.equal(isPrefix([], []), true);
  assert.equal(isPrefix(["Workspace"], ["Workspace", "A"]), true);
  assert.equal(isPrefix(["Workspace", "A"], ["Workspace", "A"]), true);
  assert.equal(isPrefix(["Workspace", "A"], ["Workspace"]), false);
  assert.equal(isPrefix(["Workspace", "A"], ["Workspace", "AB"]), false);
  assert.equal(isPrefix(["workspace"], ["Workspace"]), false);
});

test("paths round-trip through splitPath, dotted names included", () => {
  const c = classify("instance_create", { parent: 'Workspace["Map.v2"]', items: [{ class: "Part", name: "a.b" }] });
  assert.deepEqual(c.paths, ['Workspace["Map.v2"]["a.b"]']);
  assert.deepEqual(splitPath(c.paths[0]), ["Workspace", "Map.v2", "a.b"]);
  assert.deepEqual(classify("instance_delete", { paths: ["game.Workspace.A", "Workspace.A"] }).paths, ["Workspace.A"]);
});

test("G12/K3: commands that act on a running test are play_act; console clear too, a plain console read stays a read", () => {
  const act = { effect: "play_act", paths: [], destructive: false, code: false };
  assert.deepEqual(pluginCall("playtest", { action: "give_tool", ...SAMPLES.playtest.give_tool }), act);
  assert.deepEqual(pluginCall("playtest", { action: "fire_remote", ...SAMPLES.playtest.fire_remote }), act);
  assert.deepEqual(pluginCall("playtest", { action: "move", ...SAMPLES.playtest.move }), act);
  assert.deepEqual(pluginCall("playtest", { action: "console", clear: true }), act);
  assert.equal(pluginCall("playtest", { action: "console" }).effect, "read");
  assert.equal(pluginCall("playtest", { action: "player" }).effect, "read");
  assert.equal(classify("humanoid_move", { direction: [1, 0, 0] }).effect, "play_act");
});
