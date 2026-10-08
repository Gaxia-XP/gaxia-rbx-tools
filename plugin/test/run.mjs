// Unit tests for the Studio plugin's pure helpers (paths, value coercion,
// script lint, base64, voxel merging, contrast, the mesh kit), run under the
// `luau` CLI with the Roblox datatype mocks in mocks.luau. The code under test
// is cut from plugin/RobloxMCP.lua itself, so the tests always see the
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

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const src = read(join(here, "..", "RobloxMCP.lua"));

// Everything from the banner titled `from` up to the banner titled `to`.
function section(from, to) {
  const start = src.indexOf(`-- ---------------------------------------------------------------------------\n-- ${from}`);
  const end = src.indexOf(`-- ---------------------------------------------------------------------------\n-- ${to}`);
  if (start < 0 || end < start) throw new Error(`section "${from}" .. "${to}" not found in the plugin`);
  return src.slice(start, end);
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// One declaration at column 0: a `local function` up to its closing `end`, or
// a `local` value (a multi-line table up to its closing brace, or a long
// string up to its closing bracket).
function grab(name) {
  const fn = new RegExp(`^local function ${escape(name)}\\b[\\s\\S]*?^end\\n`, "m").exec(src);
  if (fn) return fn[0];
  const value = new RegExp(`^local ${escape(name)}\\b[^\\n]*\\n`, "m").exec(src);
  if (!value) throw new Error(`${name} not found in the plugin`);
  const line = value[0];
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

// One of the mesh tool's ops, MESH_OPS[name], up to its closing `end`.
function meshOp(name) {
  const op = new RegExp(`^MESH_OPS\\.${name} = function[\\s\\S]*?^end\\n`, "m").exec(src);
  if (!op) throw new Error(`MESH_OPS.${name} not found in the plugin`);
  return op[0];
}

// One command handler, handlers[name], up to its closing `end`.
function handler(name) {
  const h = new RegExp(`^handlers\\.${name} = function[\\s\\S]*?^end\\n`, "m").exec(src);
  if (!h) throw new Error(`handlers.${name} not found in the plugin`);
  return h[0];
}

// One function of the addressing API, Address.name, up to its closing `end`.
function addressFn(name) {
  const f = new RegExp(`^function Address\\.${name}\\b[\\s\\S]*?^end\\n`, "m").exec(src);
  if (!f) throw new Error(`Address.${name} not found in the plugin`);
  return f[0];
}

// A Luau string literal: JSON's escapes are Luau's, except \uXXXX.
function luaString(text) {
  const lit = JSON.stringify(text);
  if (lit.includes("\\u")) throw new Error("control characters in a creature example");
  return lit;
}

// Creature examples in skills/mesh-modeling: every .luau file, and every ```luau
// block in its .md files that ends in `return m`, is the whole code of a `run` op.
export function creatureExamples() {
  const dir = join(here, "..", "..", "skills", "mesh-modeling");
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const path = join(d, name);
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
    ...["planVoxels", "voxelBox"].map(grab), // build
    ...["distinctTargets"].map(grab), // shared helpers
    ...["luminance", "contrastRatio", "TOKEN_REF", "tokenValue", "SPACING", "rectGap", "rectContains", "crowdedGap", "nearEdge", "paddingIssues", "strokeSpan", "siblingGap"].map(grab), // ui
    read(join(here, "helpers.test.luau")),
  ].join("\n"),
  // ui style selectors: plain Luau, so the same chunk also runs inside Studio.
  style: () => [...STYLE_HELPERS.map(grab), read(join(here, "style.test.luau"))].join("\n"),
  // ui export: sheet inference, also plain Luau.
  export: () => [...EXPORT_HELPERS.map(grab), read(join(here, "export.test.luau"))].join("\n"),
  // uikit's kit ops: name suggestions and value comparison, also plain Luau.
  kit: () => [...["kitDistance", "kitNear", "kitSame", "kitMissing", "KIT_FACES", "kitFace"].map(grab), read(join(here, "kit.test.luau"))].join("\n"),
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
    ...["listOf", "lineCount", "readProp", "lfText", "readScriptSource", "openInEditor", "fnv1a", "newSnapshotCache", "scriptSnapshots"].map(grab), // shared helpers
    ...["parsePath", "needsQuote", "quoteName", "joinTexts", "joinSegments"].map(grab), addressFn("parentOfNew"), // path resolution
    ...["syntaxCheck", "contextLines", "SCRIPT_CLASSES", "plainReplace", "countPlain", "WRITE_SECONDS", "RETRY_DELAYS", "PERMISSION_HINT", "CONFLICT_HINT",
      "NEAR_SECONDS", "differingLines", "clip", "linesAround", "conflictResult", "unsavedConflict", "expectedOf", "squash", "indentOf", "blockLines",
      "whitespaceMatches", "reindent", "boundedDistance", "nearLines", "applyEdits", "editTarget", "writeScriptSource", "recordWrite", "newScriptEntry", "scriptNamed"].map(grab), // script
    ...["script_write", "script_edit", "script_edit_preview", "script_revert"].map(handler),
    read(join(here, "script-writer.test.luau")),
  ].join("\n"),
  // deep checkpoints (studio-infra-01): explore snapshot deep, diff and instance
  // restore against the Instance-tree mock in mocks.luau (useInstanceTree).
  checkpoint: () => [
    read(join(here, "mocks.luau")),
    "local tree = useInstanceTree()",
    section("Path resolution", "Value coercion"), // pathOf, resolvePath and the session ids
    ...["serializeValue", "withRecording", "PROP_RANK", "orderedKeys", "studioMode",
      "lineCount", "readProp", "lfText", "readScriptSource", "openInEditor", "fnv1a", "newSnapshotCache", "scriptSnapshots",
      "WRITE_SECONDS", "RETRY_DELAYS", "PERMISSION_HINT", "writeScriptSource"].map(grab), // shared helpers
    "local handlers: { [string]: (any) -> any } = {}",
    grab("prePlaytestCheckpoint"),
    ...CHECKPOINT_PARTS.map(grab),
    ...["diff_workspace", "instance_restore"].map(handler),
    read(join(here, "checkpoint.test.luau")),
  ].join("\n"),
  // addressing (studio-infra-02): session ids, pathOf/resolvePath round trips, and
  // the ambiguity rule in the handlers that write by path or by name (instance,
  // script, ui build, kit, audio), against the Instance tree in mocks.luau.
  paths: () => [
    read(join(here, "mocks.luau")),
    section("Path resolution", "instance: generic"), // + value coercion, withRecording, shared helpers, explore
    ...["buildFromSpec", "mergeDefaults"].map(grab), // instance
    ...["instance_create", "instance_set", "instance_delete", "instance_clone", "build_group"].map(handler),
    grab("scriptNamed"), // script
    ...["THEME_NAME", "themeContainer", "themeTokens", "SPEC_KEYS", "LOOK_PROPS", "SHORTHAND_KEYS", "isTextObject", "DESIGN_FOLDER", "findSheet",
      "wrapScreen", "buildGui", "guiChild", "mergeGui", "pairClones"].map(grab), handler("ui_build"), // ui
    ...["kitPathOf", "kitFind", "kitRel", "kitRoot", "KIT_META", "kitSame", "kitMissing", "kitEdits", "kitMake"].map(grab), // kit
    ...["kit_build", "kit_retheme", "kit_check"].map(handler),
    grab("animSaveEntry"), // animation
    ...["SOUND_EFFECTS", "soundGroup", "addSoundEffects"].map(grab), handler("audio_create"), // audio
    grab("READ_ONLY_COMMANDS"),
    read(join(here, "paths.test.luau")),
  ].join("\n"),
  // asset vetting: the collector's caps, escape and budget, planInsert, ownership.
  vet: () => [
    ...["VET_BUDGET", "VET_MAX_NODES", "VET_STRING_CAP", "VET_SOURCE_CAP", "vetCut", "vetEscape", "vetString", "vetValue", "newVetCollect", "vetAddNode",
      "planInsert", "assetOwned"].map(grab),
    read(join(here, "vet.test.luau")),
  ].join("\n"),
  // script lint's feed: asset_collect with scripts_only on a fake instance tree (lintfeed.mocks.luau).
  lintfeed: () => [
    read(join(here, "lintfeed.mocks.luau")),
    'local studioId = "3FA9C1D2-0000-4000-8000-00000000ABCD"',
    section("Path resolution", "Value coercion"), // pathOf, resolvePath and the session ids
    ...["readProp", "lfText", "readScriptSource"].map(grab), // shared helpers
    ...["VET_BUDGET", "VET_MAX_NODES", "VET_SOURCE_CAP", "vetCut", "vetEscape", "vetString", "vetPath", "newVetCollect", "vetAddNode",
      "LINT_ROOTS", "scriptRuns", "siblingOrdinal", "lintNode", "lintTargets", "collectScripts"].map(grab), // asset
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
    ...["playTestsStartedHere", "TEST_SCRIPT_NAME", "CLIENT_PREFIX", "CHAN_PREFIX", "clearRunLeftovers"].map(grab), // shared helpers
    ...["callWithTimeout", "countedTest"].map(grab),
    // the pre-playtest snapshot the handlers take first is tested in the checkpoint chunk
    "local function prePlaytestCheckpoint(): (any) -> any return function(r: any): any return r end end",
    handler("start_stop_play"),
    ...["SAFE_TEXT_SOURCE", "SERVER_RUNNER_SOURCE", "CLIENT_RUNNER_SOURCE", "fillTemplate", "buildTestRunner", "buildClientRunner"].map(grab),
    handler("run_script_in_play_mode"),
    read(join(here, "client-run.test.luau")),
  ].join("\n"),
  // build lint: the scene checks' geometry, plain Luau.
  scene: () => [read(join(here, "mocks.luau")), ...SCENE_HELPERS.map(grab), read(join(here, "scene.test.luau"))].join("\n"),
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
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  process.exit(status);
}
