// The server and the two in-app halves (Studio plugin, Blender add-on) ship
// together. These checks keep their command names and versions in step.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { BLENDER_TOOLS } from "../../../blender/tools.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
// CRLF -> LF: a Windows checkout (core.autocrlf=true) must pass too.
const read = (p) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");

const lua = read("plugin/GaxiaRbxTools.lua");
// Claude Code names plugin tools mcp__plugin_<plugin name>_<server key>__<tool>. Derived, not hard-coded,
// so a half-done rename (manifest on one name, agents on another) fails here instead of silently
// leaving the subagents without their MCP tools.
const PLUGIN = JSON.parse(read(".claude-plugin/plugin.json")).name;
const toolPrefix = (server) => `mcp__plugin_${PLUGIN}_${server}__`;
/** The MCP tool name after the prefix, or undefined when `tool` belongs to another server or plugin. */
const toolOf = (server, tool) => (tool.startsWith(toolPrefix(server)) ? tool.slice(toolPrefix(server).length) : undefined);
const handlers = new Set([...lua.matchAll(/^handlers\.(\w+)\s*=/gm)].map((m) => m[1]));

test("every plugin command the server sends has a handler in the Studio plugin", () => {
  const src = read("server/lib/actions.mjs") + read("server/server.mjs") + read("server/lib/assets/monetize.mjs") + read("server/lib/uikit/index.mjs") + read("server/lib/htmlui/index.mjs") + read("server/lib/htmlui/compare.mjs")
    + read("server/lib/assets/asset-vet.mjs") + read("server/lib/luau/script-guard.mjs");
  const commands = new Set([...src.matchAll(/(?:\bplugin|runPlugin|send|pin\.submit)\("(\w+)"|\bsend3\(send, "(\w+)"|\bcommand: "(\w+)"/g)].map((m) => m[1] ?? m[2] ?? m[3]));
  for (const c of ["asset_insert", "asset_release", "asset_collect", "ui_picture"]) assert.ok(commands.has(c), `${c} is not found in the server sources`);
  assert.ok(commands.size > 60, `only found ${commands.size} commands`);
  const missing = [...commands].filter((c) => !handlers.has(c));
  assert.deepEqual(missing, []);
});

test("what a tool takes out of the place is detached, not destroyed, so undo can put it back", () => {
  // Undo restores `Parent = nil`, never Destroy(). What these parts may still destroy: things they made
  // themselves, and what an insert or a pairing drops before it is in the place.
  const own = {
    "animation.lua": ["model", "p.anim", "anim"], "asset.lua": ["container", "byI[plan.destroy[k]]", "model", "em"], "build.lua": ["mesh"],
    "checkpoints.lua": ["probe", "found", "other", "copy", "k", "new"], "environment.lua": [], "gaxia.lua": [], "instance.lua": ["inst"],
    "script.lua": ["s", "s"], "sync.lua": ["batch"], "picture.lua": ["leftover", "copy"], "ui.lua": ["v.clone"], "uikit.lua": ["gui"], "vfx.lua": [],
  };
  for (const [part, names] of Object.entries(own)) {
    const found = [...read(`plugin/src/${part}`).matchAll(/([^\s(;]+):Destroy\(\)/g)].map((m) => m[1]).filter((n) => n !== "");
    assert.deepEqual(found, names, `plugin/src/${part}: use Parent = nil on an instance that was in the place`);
  }
});

test("the mesh tool's op list matches the plugin's MESH_OPS", async () => {
  const { MESH_OPS } = await import("../../lib/actions.mjs");
  const named = [...lua.matchAll(/^MESH_OPS\.(\w+) = function/gm)].map((m) => m[1]);
  const loop = lua.match(/^for _, name in \{([^}]*)\} do\n    MESH_OPS\[name\]/m);
  assert.ok(loop, "the deformer loop over MESH_OPS names is missing");
  const looped = [...loop[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual([...named, ...looped].sort(), [...MESH_OPS].sort());
});

test("the plugin reads the hash guard fields the server sends and reports the hashes it learns from", () => {
  for (const command of ["read_script", "script_write", "script_edit", "script_edit_preview", "script_revert"]) assert.ok(handlers.has(command), command);
  // lib/actions.mjs and lib/luau/script-hashes.mjs send these; the plugin must read them under the same names.
  for (const field of ["t.expected_hash", "t.expected_hash_source", "payload.to_hash", "expectedOf(item, force)", "expectedOf(payload, force)"]) {
    assert.ok(lua.includes(field), field);
  }
  // lib/luau/script-guard.mjs judges script edit's preview, then sends expected_hash = base_hash. The
  // preview is its own command, so a plugin that predates it answers "unknown command" and edits nothing.
  const edit = lua.slice(lua.indexOf("handlers.script_edit = function"), lua.indexOf("handlers.script_revert = function"));
  // class and run_context: script lint's write hook (gameplay-02) reads an edited LocalScript or client Script as client code
  assert.match(edit, /if preview == true then[\s\S]*?return \{ dry_run = true, path = path, class = inst\.ClassName, run_context = runContext, source = source, base = base, base_hash = fnv1a\(base :: string\) \}/);
  assert.ok(edit.indexOf("preview == true") < edit.indexOf("writeScriptSource("), "the preview returns before anything is written");
  assert.match(edit, /handlers\.script_edit_preview = function\(payload\)\s+return \(handlers\.script_edit :: any\)\(payload, true\)\s+end/);
  assert.doesNotMatch(edit, /payload\.dry_run/, "only the separate command previews");
  // read_script and every write result carry `hash` (and the plugin path), which the session map remembers.
  assert.match(lua, /\n\s+hash = hash,\n\s+open_in_editor = openInEditor\(inst\),/);
  assert.match(lua, /entry\.hash = fnv1a\(r\.after\)/);
  assert.match(lua, /return \{ path = path, lines = lineCount\(src\), hash = hash, created = true \}/);
});

// security-01: the plugin collects, the server's judge (lib/luau/vet.mjs) decides.
test("the plugin holds no script scanner: no SUSPICIOUS, no scanScripts, no rule patterns", () => {
  assert.doesNotMatch(lua, /\bSUSPICIOUS\b/);
  assert.doesNotMatch(lua, /\bscanScripts\b/);
  // the whole vetting section: collect, plan, insert, release, scan
  const start = lua.indexOf("-- -- Vetting (security-01)");
  const end = lua.indexOf("-- A Decal asset id", start);
  assert.ok(start > 0 && end > start, "vetting section not found");
  const asset = lua.slice(start, end);
  for (const h of ["handlers.asset_insert", "handlers.asset_release", "handlers.asset_collect", "local function vetRecord"]) assert.ok(asset.includes(h), h);
  assert.doesNotMatch(asset, /pattern\s*=|%s\*|%d|%a|string\.find|string\.match|string\.gmatch|:match\(|:find\(|:gmatch\(/, "a rule pattern in the vetting section");
  // loadstring stays where it was: the compile-only syntax check, script run and the mesh run op
  const owners = new Set();
  const lines = lua.split("\n");
  lines.forEach((line, k) => {
    if (!/\bloadstring\b/.test(line)) return;
    for (let j = k; j >= 0; j--) {
      const m = /^(?:local function (\w+)|local (\w+) = |handlers\.(\w+) = function|MESH_OPS\.(\w+) = function)/.exec(lines[j]);
      if (m) {
        owners.add(m.slice(1).find(Boolean));
        break;
      }
    }
  });
  assert.deepEqual([...owners].sort(), ["RUN_LUAU_GLOBALS", "run", "run_luau", "syntaxCheck"]);
});

test("asset insert returns collector data and the server judges it before any release", () => {
  for (const h of ["asset_insert", "asset_release", "asset_collect"]) assert.ok(handlers.has(h), h);
  assert.ok(!handlers.has("insert_model") && !handlers.has("insert_uploaded_model"), "the unvetted insert handlers are gone");
  const insert = lua.slice(lua.indexOf("handlers.asset_insert = function"), lua.indexOf("handlers.asset_release = function"));
  assert.match(insert, /collect = \{ root = base, nodes = collect\.nodes, too_large_to_vet = /);
  assert.match(insert, /local collect, list, byI = vetCollectRoots\(loaded, base\)/);
  // the collect happens before anything is parented
  assert.ok(insert.indexOf("vetCollectRoots(") < insert.indexOf("root.Parent = into"));
  assert.match(lua, /handlers\.asset_collect = function[\s\S]*?return \{ ok = true, root = vetPath\(root\), nodes = c\.nodes/);
  const vet = read("server/lib/assets/asset-vet.mjs");
  const release = vet.indexOf('send3(send, "asset_release"');
  assert.ok(release > 0 && vet.indexOf("await judge(") < release, "the judge runs before the release");
});

// studio-infra-01: deep checkpoints live in the plugin's memory; restore is one recording.
test("deep checkpoints: restore is one recording that never undoes, and playtests take pre-playtest first", () => {
  const start = lua.indexOf("\n-- checkpoints: explore snapshot");
  const section = lua.slice(start, lua.indexOf("\nend -- checkpoints\n", start));
  assert.ok(start > 0 && section.length > 1000, "the checkpoint section is missing");
  assert.doesNotMatch(section.replace(/--.*$/gm, ""), /ChangeHistoryService|:Undo\(|TryBeginRecording|loadstring|require\(/);
  assert.equal(section.match(/withRecording\(/g)?.length, 1, "restore writes inside exactly one recording");
  assert.match(section, /local out = withRecording\(label, function\(\)\s+return checkpointApply\(cx, plan\)\s+end\)/);
  // lib/actions.mjs sends these; the plugin reads them under the same names.
  const restore = section.slice(section.indexOf("handlers.instance_restore = function"));
  for (const field of ["payload.snapshot", "payload.paths", "payload.dry_run == true", "payload.force ~= true"]) assert.ok(restore.includes(field), field);
  const diff = section.slice(section.indexOf("handlers.diff_workspace = function"), section.indexOf("handlers.instance_restore = function"));
  for (const field of ['payload.action == "list"', "payload.deep == true", "payload.auto == true"]) assert.ok(diff.includes(field), field);
  // Script writes go through the editor-aware writer, and report the hashes lib/luau/script-hashes.mjs learns.
  assert.match(section, /writeScriptSource\(l, function\(\)/);
  assert.match(section, /table\.insert\(scripts, \{ path = path, hash = fnv1a\(r\.after\), previous_hash = fnv1a\(r\.before\) \}\)/);
  // playtest start (play and run_server) and run snapshot Workspace before play starts; walk opts out.
  const play = lua.slice(lua.indexOf("handlers.start_stop_play = function"), lua.indexOf("end -- callWithTimeout"));
  for (const mode of ['mode == "start_play" then', 'mode == "run_server" then']) {
    const branch = play.slice(play.indexOf(mode));
    assert.ok(branch.indexOf("prePlaytestCheckpoint()") >= 0 && branch.indexOf("prePlaytestCheckpoint()") < branch.indexOf("callWithTimeout("), mode);
  }
  const run = lua.slice(lua.indexOf("handlers.run_script_in_play_mode = function"), lua.indexOf("handlers.get_console_output = function"));
  assert.ok(run.indexOf("prePlaytestCheckpoint()") > 0 && run.indexOf("prePlaytestCheckpoint()") < run.indexOf("ExecutePlayModeAsync"));
  assert.match(run, /payload\.checkpoint == false/);
  assert.match(lua, /handlers\.npc_walk_path = function[\s\S]*?checkpoint = false,/);
  assert.match(lua, /local function prePlaytestCheckpoint\(\)[\s\S]*?name = "pre-playtest", auto = true/);
});

test("the Studio plugin version matches the server version", () => {
  const plugin = lua.match(/local PLUGIN_VERSION = "([^"]+)"/)?.[1];
  const server = read("server/server.mjs").match(/const SERVER_VERSION = "([^"]+)"/)?.[1];
  assert.ok(plugin && server);
  assert.equal(plugin, server, "PLUGIN_VERSION is in plugin/src/core.lua; run node plugin/build.mjs after changing it");
});

test("the Studio plugin source is ASCII (Studio's script loader mangles some UTF-8)", () => {
  const bad = lua.split("\n").map((l, i) => [i + 1, l]).filter(([, l]) => /[^\x00-\x7F]/.test(l));
  assert.deepEqual(bad.slice(0, 3), []);
});

const addon = read("blender/addon/GaxiaRbxTools_Blender.py");

test("every Blender tool action has an add-on handler", () => {
  const block = addon.slice(addon.indexOf("HANDLERS = {"), addon.indexOf("READ_ONLY = {"));
  for (const t of BLENDER_TOOLS) {
    if (t.name === "blender_python") {
      assert.match(addon, /if ctype == "blender_python":/);
      continue;
    }
    const start = block.indexOf(`"${t.name}": {`);
    assert.ok(start >= 0, `${t.name} missing from HANDLERS`);
    const body = block.slice(start, block.indexOf("}", start));
    for (const action of t.inputSchema.properties.action.enum) {
      if (t.name === "blender_scene" && action === "status") continue; // answered by the server
      assert.match(body, new RegExp(`"${action}":`), `${t.name} ${action}`);
    }
  }
});

test("the Blender add-on version matches the Blender server version", () => {
  const addonVersion = addon.match(/ADDON_VERSION = "([^"]+)"/)?.[1];
  const blInfo = addon.match(/"version": \((\d+), (\d+), (\d+)\)/)?.slice(1).join(".");
  const server = read("blender/server.mjs").match(/const SERVER_VERSION = "([^"]+)"/)?.[1];
  assert.equal(addonVersion, server);
  assert.equal(blInfo, server);
});

test("agent tool allowlists only name tools the servers expose", async () => {
  const { TOOL_NAMES } = await import("../../tools.mjs");
  const { readdirSync } = await import("node:fs");
  const blenderNames = new Set(BLENDER_TOOLS.map((t) => t.name));
  const builtin = new Set(["Skill", "Read", "Grep", "Glob", "Bash", "Write", "Edit", "WebSearch", "WebFetch"]);
  const agents = readdirSync(join(root, "agents")).filter((f) => f.endsWith(".md"));
  assert.ok(agents.length >= 8);
  for (const file of agents) {
    const fm = read(`agents/${file}`).match(/^---\n([\s\S]*?)\n---\n/)[1];
    const inline = fm.match(/^tools:[ \t]*(\S.*)$/m);
    const listed = inline
      ? inline[1].split(",").map((s) => s.trim())
      : [...fm.matchAll(/^\s+-\s+(mcp__\S+|[A-Z]\w+)\s*$/gm)].map((m) => m[1]);
    assert.ok(listed.length > 0, `${file} has no tools`);
    for (const tool of listed) {
      if (builtin.has(tool)) continue;
      const roblox = toolOf("roblox", tool);
      const blender = toolOf("blender", tool);
      assert.ok(
        (roblox && TOOL_NAMES.has(roblox)) || (blender && blenderNames.has(blender)),
        `${file}: unknown tool ${tool}`,
      );
    }
  }
});

test("the manifests, permissions and dispatch names all use the plugin's name", () => {
  assert.deepEqual(JSON.parse(read(".claude-plugin/marketplace.json")).plugins.map((p) => p.name), [PLUGIN]);
  for (const entry of JSON.parse(read(".claude/settings.json")).permissions.allow) {
    if (entry.startsWith("mcp__")) assert.ok(toolOf("roblox", entry), `.claude/settings.json: ${entry}`);
  }
  // The orchestrator dispatches subagents by their namespaced type, e.g. `<plugin>:roblox-builder`.
  const dispatch = [...read("skills/orchestrator/SKILL.md").matchAll(/^\| `([\w-]+):([\w-]+)` \|/gm)];
  assert.ok(dispatch.length >= 8, "orchestrator agent table");
  for (const [, ns, agent] of dispatch) assert.equal(ns, PLUGIN, `orchestrator dispatch name for ${agent}`);
});

test("the tester agent can't write to the place", async () => {
  const { actionsOf } = await import("../../tools.mjs");
  const fm = read("agents/roblox-tester.md").match(/^---\n([\s\S]*?)\n---\n/)[1];
  const tools = [...fm.matchAll(/mcp__\S+/g)].map((m) => toolOf("roblox", m[0].replace(/,$/, ""))).filter(Boolean);
  // Playtests act through real input. These tools read the place, run a play
  // session (discarded on stop), or draw debug visuals that are never saved.
  assert.deepEqual([...tools].sort(), ["explore", "playtest", "studio", "view"]);
  // `studio` is connection and coordination only: undo/redo would step everyone's shared history.
  assert.deepEqual([...actionsOf("studio")].sort(), ["attach", "detach", "join", "lease", "list", "name", "release", "status", "who"]);
});
