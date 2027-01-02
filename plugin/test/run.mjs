// Unit tests for the Studio plugin's pure helpers (paths, value coercion,
// script lint, base64, voxel merging, contrast, the mesh kit), run under the
// `luau` CLI with the Roblox datatype mocks in mocks.luau. The code under test
// is cut from plugin/GaxiaRbxTools.lua itself, so the tests always see the
// shipped source.
//
//   node plugin/test/run.mjs          (needs `luau` on PATH, or LUAU=<path>)
//
// CI installs a pinned Luau release (.github/workflows/ci.yml, job `plugin`).
import { readFileSync, writeFileSync, mkdtempSync, rmSync, readdirSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { staleness } from "../build.mjs";
import { kitTree, listKits } from "../../server/lib/luau/kits.mjs";

const stale = staleness();
if (stale) {
  console.error(stale);
  process.exit(1);
}

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const src = read(join(here, "..", "GaxiaRbxTools.lua"));

// Everything from the banner titled `from` up to the banner titled `to`.
function section(from, to) {
  const start = src.indexOf(`-- ---------------------------------------------------------------------------\n-- ${from}`);
  const end = src.indexOf(`-- ---------------------------------------------------------------------------\n-- ${to}`);
  if (start < 0 || end < start) throw new Error(`section "${from}" .. "${to}" not found in the plugin`);
  return src.slice(start, end);
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// KIT(game) for a skill's kit: a function that requires its modules by path ("Core.Permissions") on that fake
// `game`, each run once, with `script` as in the place.
function kitModules(name) {
  const kit = listKits().find((k) => k.name === name);
  const node = (n) => {
    // `export type` is only allowed at the top of a file
    const run = n.file ? `run = function(script, require, game, Enum) ${read(n.file).replace(/^export type /gm, "type ")}\nend, ` : "";
    return `{ Name = ${JSON.stringify(n.name)}, ${run}kids = { ${n.children.map(node).join(", ")} } }`;
  };
  return `local function KIT(game)
    local cache = {}
    local function link(n, parent)
        local by = { Parent = parent }
        for _, kid in n.kids do by[kid.Name] = link(kid, n) end
        return setmetatable(n, { __index = by })
    end
    local root = link(${node(kitTree(join(kit.dir, kit.root), kit.root))}, nil)
    local names = setmetatable({}, { __index = function(_, k) return setmetatable({}, { __index = function(_, v) return v end }) end })
    local function load(n)
        if cache[n] == nil then
            -- a string require: "@self/X" is a child, "./X" a sibling
            local function find(target)
                if type(target) ~= "string" then return load(target) end
                local child = string.match(target, "^@self/(.+)$")
                return load(if child then n[child] else n.Parent[string.match(target, "^%./(.+)$")])
            end
            cache[n] = { n.run(n, find, game, names) }
        end
        return cache[n][1]
    end
    return function(path)
        if path == nil then return load(root) end
        local at = root
        for part in string.gmatch(path, "[^.]+") do at = at[part] end
        return load(at)
    end
end`;
}

// One module of a kit as a function of the globals it uses.
function kitModule(kitName, file, params) {
  const kit = listKits().find((k) => k.name === kitName);
  return `function(${params}) ${read(join(kit.dir, kit.root, file)).replace(/^export type /gm, "type ")}\nend`;
}

// One declaration at column 0: a `local function` up to its closing `end`, a
// forward-declared `local f: T` plus its `function f` body, or a `local` value (a multi-line table up to its closing brace, or a long
// string up to its closing bracket).
function grab(name) {
  const fn = new RegExp(`^local function ${escape(name)}\\b[\\s\\S]*?^end\\n`, "m").exec(src);
  if (fn) return fn[0];
  const value = new RegExp(`^local ${escape(name)}\\b[^\\n]*\\n`, "m").exec(src);
  if (!value) throw new Error(`${name} not found in the plugin`);
  const line = value[0];
  // A forward-declared function (`local f: T` ... `function f(...)` inside a do block).
  const body = new RegExp(`^function ${escape(name)}\\b[\\s\\S]*?^end\\n`, "m").exec(src);
  if (body) return line + body[0];
  const rest = src.slice(value.index + line.length);
  const long = /\[(=*)\[\n$/.exec(line);
  if (long) {
    const close = rest.indexOf(`]${long[1]}]\n`);
    if (close < 0) throw new Error(`end of ${name} not found`);
    return line + rest.slice(0, close + long[1].length + 3);
  }
  if ((line.match(/\{/g) || []).length <= (line.match(/\}/g) || []).length) return line;
  const close = /^\}\)?\n/m.exec(rest);
  if (!close) throw new Error(`end of ${name} not found`);
  return line + rest.slice(0, close.index + close[0].length);
}

// One declaration indented inside a section's `do ... end` block: a `local
// function` up to its `end` at the same indent, or a one-line `local` value;
// dedented to column 0.
function nested(name) {
  const m = new RegExp(`^( +)local function ${escape(name)}\\b[\\s\\S]*?^\\1end\\n`, "m").exec(src)
    // a table over several lines, up to its closing brace at the same indent
    ?? new RegExp(`^( +)local ${escape(name)}\\b[^\\n]*\\{\\n[\\s\\S]*?^\\1\\}\\n`, "m").exec(src)
    ?? new RegExp(`^( +)local ${escape(name)}\\b[^\\n]*\\n`, "m").exec(src);
  if (!m) throw new Error(`${name} not found in the plugin`);
  return m[0].replace(new RegExp(`^${m[1]}`, "gm"), "");
}

// One of the mesh tool's ops, MESH_OPS[name], up to its closing `end`.
function meshOp(name) {
  const op = new RegExp(`^MESH_OPS\\.${name} = function[\\s\\S]*?^end\\n`, "m").exec(src);
  if (!op) throw new Error(`MESH_OPS.${name} not found in the plugin`);
  return op[0];
}

// One command handler, handlers[name], up to its closing `end`; one indented in its section's block is dedented.
function handler(name) {
  const h = new RegExp(`^( *)handlers\\.${name} = function[\\s\\S]*?^\\1end\\n`, "m").exec(src);
  if (!h) throw new Error(`handlers.${name} not found in the plugin`);
  return h[0].replace(new RegExp(`^${h[1]}`, "gm"), "");
}

// A Luau string literal: JSON's escapes are Luau's, except \uXXXX.
function luaString(text) {
  const lit = JSON.stringify(text);
  if (lit.includes("\\u")) throw new Error("control characters in a creature example");
  return lit;
}

// Creature examples in skills/mesh-modeling: every .luau file, and every ```luau
// block in its .md files that ends in `return m`, is the whole code of a `run` op.
// kit/ holds game scripts and code-models/ their tools: other code, checked by the codemodels chunk.
export function creatureExamples() {
  const dir = join(here, "..", "..", "skills", "mesh-modeling");
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const path = join(d, name);
      if (d === dir && (name === "kit" || name === "code-models")) continue;
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith(".luau")) out.push({ name: relative(dir, path).replace(/\\/g, "/"), code: read(path) });
      else if (name.endsWith(".md")) {
        [...read(path).matchAll(/```luau\n([\s\S]*?)```/g)].forEach((m, i) => {
          if (/\breturn m\s*$/.test(m[1])) out.push({ name: `${name} example ${i + 1}`, code: m[1] });
        });
      }
    }
  };
  walk(dir);
  return out;
}

// Each chunk runs as its own script: one Luau function holds at most 200 locals.
export const STYLE_HELPERS = ["COMPOUND_LISTS", "newCompound", "parseSelector", "fixSelectorSpaces", "selectorSpecificity", "copyCompound", "nestSelector", "querySelectorOf", "listOf", "SCREEN_PRESETS", "screenList"];
export const EXPORT_HELPERS = ["tidyValue", "GENERIC_NAMES", "CLASS_WORDS", "PROP_WORDS", "GEOMETRY", "CLASS_COMPONENTS", "pascal", "roleTag", "valueKey", "inferSheet"];
export const SCENE_HELPERS = ["LINT", "lintBox", "lintPairs", "boxesTouch", "clipHalf", "polyArea", "polyCentroid", "faceOverlapArea", "coplanarFaces", "dupKey", "lintGroups", "lintHeld", "footPoints", "hoverVerdict", "floatVerdict", "nameWords", "floatReason", "terrainProbes", "penetration", "pokeThrough", "insideShare", "goalTargets", "lintPoint", "lightStacks", "lintPick"];

// The checkpoint section's declarations, in source order.
export const CHECKPOINT_PARTS = ["CP_MAX_ONE", "CP_MAX_ALL", "CP_MAX_SNAPS", "CP_MAX_ENTRIES", "CP_SLICE", "CP_SCRIPT_SECONDS", "CP_PERSISTS",
  "CP_LIFETIME", "CP_MESH_HINT", "CP_GONE", "CP_NIL", "CHECKPOINT_ALIASES", "cpProps", "checkpointProps", "checkpointSkips", "checkpointSlice",
  "checkpointPivot", "checkpointClearContent", "checkpointExt", "checkpointMap", "checkpointPath", "checkpointLost", "deepSnaps", "shallowSnaps", "cpUse",
  "checkpointDrop", "checkpointEvict", "checkpointTake", "checkpointList", "checkpointPairKids", "checkpointMatch", "checkpointTarget", "checkpointShow",
  "checkpointSameTags", "checkpointDelta", "checkpointShowDelta", "checkpointWants", "checkpointScope", "checkpointPlan", "checkpointReport",
  "checkpointDiff", "checkpointApply", "snapshotTree"];

export const chunks = {
  helpers: () => [
    read(join(here, "mocks.luau")),
    section("Path resolution", "Undo recording helper"),
    ...["syntaxCheck", "LINT_RULES", "lintSource", "plainReplace", "countPlain"].map(grab), // script
    ...["B64", "B64_BYTES", "base64"].map(grab), // animation
    ...["FRAME_BUDGET", "fitWidth"].map(grab), // view
    ...["planVoxels", "voxelBox"].map(grab), // build
    ...["distinctTargets"].map(grab), // instance
    ...["luminance", "contrastRatio", "TOKEN_REF", "tokenValue", "SPACING", "rectGap", "rectContains", "crowdedGap", "nearEdge", "paddingIssues", "strokeSpan", "siblingGap"].map(grab), // ui
    read(join(here, "helpers.test.luau")),
  ].join("\n"),
  // ui style selectors: plain Luau, so the same chunk also runs inside Studio.
  style: () => [...STYLE_HELPERS.map(grab), read(join(here, "style.test.luau"))].join("\n"),
  // ui export: sheet inference, also plain Luau.
  export: () => [...EXPORT_HELPERS.map(grab), read(join(here, "export.test.luau"))].join("\n"),
  // uikit's kit ops: name suggestions and value comparison, also plain Luau.
  kit: () => [...["splitPath", "kitDistance", "kitNear", "kitSame", "kitMissing", "kitJoin", "kitConverted", "KIT_FACES", "kitFace"].map(grab), read(join(here, "kit.test.luau"))].join("\n"),
  // script hash guard: hash, CRLF, snapshot LRU, diffs, conflicts, whitespace matches, near misses.
  scriptguard: () => [
    ...["lineCount", "lfText", "fnv1a", "newSnapshotCache", "scriptSnapshots"].map(grab), // shared helpers
    ...["plainReplace", "countPlain", "CONFLICT_HINT", "NEAR_SECONDS", "differingLines", "clip", "linesAround", "conflictResult", "expectedOf",
      "squash", "indentOf", "blockLines", "whitespaceMatches", "reindent", "boundedDistance", "nearLines", "applyEdits", "editTarget"].map(grab), // script
    read(join(here, "script-guard.test.luau")),
  ].join("\n"),
  // script writer: writeScriptSource and the script handlers against a fake
  // ScriptEditorService, clock and task library (script-writer.mocks.luau).
  scriptwriter: () => [
    read(join(here, "script-writer.mocks.luau")),
    grab("undoTexts"),
    ...["pathOf", "listOf", "lineCount", "readProp", "lfText", "readScriptSource", "openInEditor", "fnv1a", "newSnapshotCache", "scriptSnapshots"].map(grab), // shared helpers
    ...["syntaxCheck", "contextLines", "SCRIPT_CLASSES", "plainReplace", "countPlain", "WRITE_SECONDS", "RETRY_DELAYS", "PERMISSION_HINT", "CONFLICT_HINT",
      "NEAR_SECONDS", "differingLines", "clip", "linesAround", "conflictResult", "unsavedConflict", "expectedOf", "squash", "indentOf", "blockLines",
      "whitespaceMatches", "reindent", "boundedDistance", "nearLines", "applyEdits", "editTarget", "writeScriptSource", "setNewSource", "recordWrite", "newScriptEntry", "splitPath"].map(grab), // script
    ...["script_write", "script_edit", "script_edit_preview", "script_revert"].map(handler),
    read(join(here, "script-writer.test.luau")),
  ].join("\n"),
  // script text and undo: what a write leaves for its undo step, instance undo and redo over it, the user's Ctrl+Z.
  undotext: () => [
    read(join(here, "script-writer.mocks.luau")),
    read(join(here, "undo-text.mocks.luau")),
    ...["pathOf", "listOf", "lineCount", "readProp", "lfText", "readScriptSource", "openInEditor", "fnv1a", "newSnapshotCache", "scriptSnapshots"].map(grab),
    ...["sessionByThread", "openRecordings", "undoTexts", "withRecording"].map(grab),
    ...["syntaxCheck", "contextLines", "SCRIPT_CLASSES", "WRITE_SECONDS", "RETRY_DELAYS", "PERMISSION_HINT", "CONFLICT_HINT", "NEAR_SECONDS", "differingLines", "clip",
      "linesAround", "conflictResult", "unsavedConflict", "expectedOf", "writeScriptSource", "setNewSource", "recordWrite", "newScriptEntry", "splitPath"].map(grab),
    section("Undoing script text", "explore: read-only views of the place"),
    ...["script_write", "undo", "redo"].map(handler),
    read(join(here, "undo-text.test.luau")),
  ].join("\n"),
  // deep checkpoints (studio-infra-01): explore snapshot deep, diff and instance
  // restore against the Instance-tree mock in mocks.luau (useInstanceTree).
  checkpoint: () => [
    read(join(here, "mocks.luau")),
    "local tree = useInstanceTree()",
    ...["splitPath", "resolvePath", "pathOf", "r3", "serializeValue", "sessionByThread", "openRecordings", "undoTexts", "withRecording", "PROP_RANK", "orderedKeys", "studioMode",
      "lineCount", "readProp", "lfText", "readScriptSource", "openInEditor", "fnv1a", "newSnapshotCache", "scriptSnapshots",
      "WRITE_SECONDS", "RETRY_DELAYS", "PERMISSION_HINT", "writeScriptSource"].map(grab), // shared helpers
    "local handlers: { [string]: (any) -> any } = {}",
    grab("prePlaytestCheckpoint"),
    ...CHECKPOINT_PARTS.map(grab),
    ...["diff_workspace", "instance_restore"].map(handler),
    read(join(here, "checkpoint.test.luau")),
  ].join("\n"),
  // undo after a delete, a group and each edit that moves children into something new: what Studio's
  // history can put back (tree.undo in mocks.luau). undo.mocks.luau stands in for what they don't move.
  undo: () => [
    read(join(here, "mocks.luau")),
    "local tree = useInstanceTree()",
    ...["splitPath", "listOf", "resolvePath", "pathOf", "resolveMany", "withErrors", "resolveRef", "sessionByThread", "openRecordings", "undoTexts", "withRecording", "distinctTargets"].map(grab),
    "local handlers: { [string]: (any) -> any } = {}",
    read(join(here, "undo.mocks.luau")),
    ...["kitSame", "kitJoin", "kitNames", "kitPathOf", "kitRel", "kitConverted", "KIT_META", "kitFind", "kitMissing", "KIT_COMMON", "kitUnmarked", "kitEdits", "kitConflicts", "kitMake", "jointsOf(part" /* the mesh tool's, not the rig's */, "applyBake", "bakeMesh"].map(grab),
    ...["syncNames", "syncKey", "syncFind", "syncLabel", "syncDetach"].map(nested),
    ...["instance_delete", "build_group", "kit_probe", "kit_build", "kit_retheme", "sync_apply", "mesh_create"].map(handler),
    read(join(here, "undo.test.luau")),
  ].join("\n"),
  // build scatter: what its rays may hit.
  scatter: () => [
    read(join(here, "mocks.luau")),
    ...["listOf", "isList", "num", "toVector3"].map(grab),
    "handlers = {}",
    handler("build_scatter"),
    read(join(here, "scatter.test.luau")),
  ].join("\n"),
  // view screenshot's older route during a play test.
  captureplay: () => [grab("legacyFrame"), read(join(here, "capture-play.test.luau"))].join("\n"),
  // ui picture: its tiles, and the handler on a fake StarterGui, clock and capture (picture.mocks.luau).
  picture: () => [
    read(join(here, "picture.mocks.luau")),
    ...["pathOf", "listOf", "cloneOf"].map(grab), // shared helpers
    ...["PICTURE_NAME", "IMAGE_WAIT_S", "WIDEST_PICTURE", "pictureTile", "pictureCopy", "settle"].map(grab), // picture
    handler("ui_picture"),
    read(join(here, "picture.test.luau")),
  ].join("\n"),
  // playtest input: where a gui name, x/y, a drag and a finger land on notched and plain screens.
  virtualinput: () => [
    read(join(here, "mocks.luau")),
    "local handlers: any, Players: any, RunService: any, inputMarks: any = {}, nil, nil, nil",
    "Enum = setmetatable({}, { __index = function() return setmetatable({}, { __index = function(_, item) return item end }) end })", // any item is its name
    section("virtual_input: `playtest input`", "Client relay:"),
    read(join(here, "virtual-input.test.luau")),
  ].join("\n"),
  // asset vetting: the collector's caps, escape and budget, planInsert, ownership.
  vet: () => [
    ...["VET_BUDGET", "VET_MAX_NODES", "VET_STRING_CAP", "VET_SOURCE_CAP", "vetCut", "vetEscape", "vetString", "vetValue", "newVetCollect", "vetAddNode",
      "planInsert", "assetOwned"].map(grab),
    read(join(here, "vet.test.luau")),
  ].join("\n"),
  // the admin-panel kit's rank guard: its own modules on a fake server.
  adminpanel: () => [read(join(here, "mocks.luau")), kitModules("admin-panel"), read(join(here, "admin-panel.test.luau"))].join("\n"),
  // the rig-2d kit: a 2D character's clips, blends and directions on stand-in labels.
  rig2d: () => [kitModules("rig-2d"), read(join(here, "rig-2d.test.luau"))].join("\n"),
  // the code-models kit (mesh-modeling): the mesh CodeMesh makes, what Workshop uploads, keeps, stops at and refuses,
  // and that the shadows of the models that ship still fit their shapes.
  codemodels: () => [
    read(join(here, "mocks.luau")),
    `local CODEMESH = ${kitModule("code-models", "CodeMesh.luau", "script, require, game, Enum, Content, Instance, CFrame")}`,
    `local WORKSHOP = ${kitModule("code-models", "Workshop.luau", "script, require, game, Enum, Content, Instance, CFrame, workspace")}`,
    kitModules("code-models"),
    read(join(here, "code-models.test.luau")),
  ].join("\n"),
  // script lint's feed: asset_collect with scripts_only on a fake instance tree (lintfeed.mocks.luau).
  lintfeed: () => [
    read(join(here, "lintfeed.mocks.luau")),
    ...["pathOf", "readProp", "lfText", "readScriptSource"].map(grab), // shared helpers
    ...["VET_BUDGET", "VET_MAX_NODES", "VET_SOURCE_CAP", "vetCut", "vetEscape", "vetString", "vetPath", "newVetCollect", "vetAddNode",
      "LINT_ROOTS", "scriptRuns", "siblingOrdinal", "bracketPath", "lintNode", "lintTargets", "collectScripts"].map(grab), // asset
    "local collectScriptsOnly = collectScripts",
    handler("asset_collect"),
    read(join(here, "lintfeed.test.luau")),
  ].join("\n"),
  // asset info and plugin info: the creator fields asset kit_audit compares, against a fake MarketplaceService and game.
  assetinfo: () => [read(join(here, "asset-info.mocks.luau")), ...["vetCut", "TEXT_SCAN_CAP"].map(grab), ...["get_asset_info", "plugin_info"].map(handler), read(join(here, "asset-info.test.luau"))].join("\n"),
  // the third-party mark (security-03): a SourceAssetId attribute on the instance or an
  // ancestor, or a ServerStorage.Quarantine_<digits> ancestor, against fake instances.
  thirdparty: () => [read(join(here, "third-party.mocks.luau")), grab("isThirdParty"), read(join(here, "third-party.test.luau"))].join("\n"),
  // the wiring of that mark and of ui inspect's scan_texts: the real handlers against a fake tree.
  untrusted: () => [
    read(join(here, "untrusted.mocks.luau")),
    ...["vetCut", "vetEscape", "TEXT_SCAN_CAP", "isThirdParty", "fnv1a", "KEY_PROPS", "inspectOne"].map(grab),
    ...["read_script", "script_grep", "ui_inspect"].map(handler),
    read(join(here, "untrusted.test.luau")),
  ].join("\n"),
  // playtest run client_code: the injected scripts' guards and channel, the safe encoder, leftover cleanup around a run,
  // and the refusal while a test that playtest start began still runs.
  clientrun: () => [
    read(join(here, "client-run.mocks.luau")),
    ...["playTestsStartedHere", "STOP_SIGNAL", "TEST_SCRIPT_NAME", "CLIENT_PREFIX", "CHAN_PREFIX", "clearRunLeftovers"].map(grab), // shared helpers
    ...["callWithTimeout", "countedTest"].map(grab),
    // the pre-playtest snapshot the handlers take first is tested in the checkpoint chunk
    "local function prePlaytestCheckpoint(): (any) -> any return function(r: any): any return r end end",
    handler("start_stop_play"),
    ...["SAFE_TEXT_SOURCE", "SERVER_RUNNER_SOURCE", "CLIENT_RUNNER_SOURCE", "fillTemplate", "buildTestRunner", "buildClientRunner"].map(grab),
    handler("run_script_in_play_mode"),
    // route_walk (the followed run): two tiny libraries stand in for the embedded sources, and the place's paths
    // for resolvePath
    'local PATHFINDER_SOURCES: { [string]: string } = { A = \'return require("./B")\', B = "return 1" }',
    'local FOLLOWER_SOURCES: { [string]: string } = { Client = \'local P = require("../pathfinder/A")\\nlocal F = require("./Follow")\\nreturn 1\', Follow = "return 2" }',
    "local walkPlace: { [string]: any } = {}",
    "local walkHazards: { any } = {}",
    "local workspace: any = { GetDescendants = function() return walkHazards end }",
    "local function loadPathfinder(): any return { Hazards = { isHazard = function(facts: any): boolean return #facts.scripts > 0 and facts.scripts[1] == 'kill' end } } end",
    "local function resolvePath(path: string): any return walkPlace[path] end",
    "local function vec3FromList3(t: any): any return if type(t) == 'table' and #t == 3 then { X = t[1], Y = t[2], Z = t[3] } else nil end",
    ...["WALK_SERVER_SOURCE", "walkPackage"].map(grab),
    handler("route_walk"),
    read(join(here, "client-run.test.luau")),
  ].join("\n"),
  // Shared Studio: the session a command runs as (command loop only), its undo
  // step prefix, undo/redo over own steps only, and the x-studio-play header.
  session: () => [
    read(join(here, "session.mocks.luau")),
    ...["playTestsStartedHere", "playLink", "STOP_SIGNAL", "requestHeaders", "sessionByThread", "openRecordings", "undoTexts", "withRecording"].map(grab),
    // the play-mode Server copy's top-level block, run on demand
    "local function startServerCopy()",
    section("Play-mode server context", "Path resolution"),
    "end",
    "local handlers: { [string]: (any) -> any } = {}",
    ...["__stop_play", "undo", "redo"].map(handler),
    ...["HANDLER_TIMEOUT_S", "WATCHDOG_POLL_S", "executeWithTimeout", "executeCommand", "postResult", "commandThread", "takeTurn", "serveCommand", "loop", "controlLoop"].map(grab),
    read(join(here, "session.test.luau")),
  ].join("\n"),
  // the island's Cloud row: what a GET /studio/companion reply shows, plain Luau.
  companionrow: () => [grab("companionRow"), read(join(here, "companion-row.test.luau"))].join("\n"),
  // script sync's watch: which signals count as a Studio edit, against fake instances and ReflectionService.
  syncwatch: () => [read(join(here, "sync-watch.mocks.luau")), ...["syncEngineSet", "syncEngineProps", "syncWatch"].map(nested), read(join(here, "sync-watch.test.luau"))].join("\n"),
  // script sync's apply checks: which reference a rebuild may re-point, which scripts hold unsaved editor text.
  syncapply: () => [
    read(join(here, "sync-watch.mocks.luau")),
    "local ScriptEditorService: any = nil",
    ...["readProp", "lfText"].map(grab),
    ...["SYNC_REF_PROPS", "syncRefFits", "syncUnsavedScript"].map(nested),
    read(join(here, "sync-apply.test.luau")),
  ].join("\n"),
  // playtest debug: the server's and the client's copy of one run, against a fake debugger and shared plugin settings.
  playdebug: () => [
    read(join(here, "play-debug.mocks.luau")),
    ...["splitPath", "resolvePath", "DEBUG_OUT_KEY", "clip", "namesOf", "findByNames", "isLogpoint", "readVars", "armPlayDebugger", "debugConfig", "collectDebug"].map(grab),
    read(join(here, "play-debug.test.luau")),
  ].join("\n"),
  // build lint: the scene checks' geometry, plain Luau.
  scene: () => [read(join(here, "mocks.luau")), ...SCENE_HELPERS.map(grab), read(join(here, "scene.test.luau"))].join("\n"),
  // the box a part fills (inspect, align, drop, view framing, mesh conversion): unions lie off their Position.
  bounds: () => [
    read(join(here, "mocks.luau")),
    ...["r3", "v3list", "computeBounds", "boundsTable", "dupKind", "dupKey"].map(grab),
    section("Mesh kit", "Mesh handlers"),
    "local function pathOf(i: any): string return i.Name end",
    "local workspace: any, game: any = {}, {}",
    ...["partMesh", "aroundParts"].map(grab),
    read(join(here, "bounds.test.luau")),
  ].join("\n"),
  // build texture: the built-in grid tile's pixels and the tile layout, plain Luau.
  texture: () => [
    read(join(here, "mocks.luau")),
    ...["TEXTURE", "gridTileAlpha", "textureFaceSize", "textureCentre", "textureLayout"].map(grab),
    read(join(here, "texture.test.luau")),
  ].join("\n"),
  // the keycaps and the cursor `playtest input` draws.
  marks: () => [read(join(here, "mocks.luau")), section("Input marks", "virtual_input"), read(join(here, "input-marks.test.luau"))].join("\n"),
  // `playtest input`'s touch steps: what reaches VirtualInput, and what is said when it can't.
  touch: () => [read(join(here, "mocks.luau")), [
    "local handlers: any, Players: any, RunService: any, inputMarks: any = {}, nil, nil, nil",
    "Enum = setmetatable({}, { __index = function() return setmetatable({}, { __index = function(_, name) return name end }) end }) :: any",
  ].join("\n"), section("virtual_input", "Client relay"), read(join(here, "touch-input.test.luau"))].join("\n"),
  // mesh kit: the geometry behind the mesh tool; the same chunk minus the mocks runs inside Studio.
  mesh: () => [read(join(here, "mocks.luau")), section("Mesh kit", "Mesh handlers"), read(join(here, "mesh.test.luau"))].join("\n"),
  // creature examples: each runs through the plugin's own `run` op, then the
  // float check that `mesh create` runs on the result.
  creatures: () => [
    read(join(here, "mocks.luau")),
    section("Mesh kit", "Mesh handlers"),
    ...["FLOAT_MAX_PIECES", "RAY_DIRS", "pointTriangleOffset", "segmentTriangleHit", "segmentCrossesTriangle", "ANCHOR_CELL", "FOOT_CELL", "anchorPreps", "anchorCell", "anchorPrep", "floatingNote"].map(grab),
    "local MESH_OPS: any = {}",
    meshOp("run"),
    meshOp("settle"),
    "local examples = {}",
    ...creatureExamples().map((e) => `table.insert(examples, { name = ${luaString(e.name)}, code = ${luaString(e.code)} })`),
    read(join(here, "creatures.test.luau")),
  ].join("\n"),
};

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = mkdtempSync(join(tmpdir(), "plugin-test-"));
  let status = 0;
  try {
    for (const [name, build] of Object.entries(chunks)) {
      const file = join(dir, `${name}.luau`);
      writeFileSync(file, build());
      const r = spawnSync(process.env.LUAU || "luau", [file], { encoding: "utf8" });
      if (r.error) {
        console.error(`couldn't run luau (${r.error.message}); install it or set LUAU=<path>`);
        process.exit(1);
      }
      process.stdout.write(`${name}: ${r.stdout}`);
      process.stderr.write(r.stderr);
      if (r.status !== 0) status = r.status ?? 1;
    }
    // The pathfinder core (plugin/pathfinder), the follower (plugin/follower) and pixel-fx's sprite runtime
    // (skills/pixel-fx/runtime) are plain Luau modules: their tests require them directly.
    for (const lib of ["pathfinder", "follower", "pixel-fx"]) {
      const tests = join(here, lib);
      for (const name of readdirSync(tests).filter((n) => n.endsWith(".test.luau")).sort()) {
        const r = spawnSync(process.env.LUAU || "luau", [join(tests, name)], { encoding: "utf8" });
        if (r.error) {
          console.error(`couldn't run luau (${r.error.message}); install it or set LUAU=<path>`);
          process.exit(1);
        }
        process.stdout.write(`${lib}/${name}: ${r.stdout}`);
        process.stderr.write(r.stderr);
        if (r.status !== 0) status = r.status ?? 1;
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  process.exit(status);
}
