// Golden lines for asset kit_audit over third-party kits that are kept outside
// the repo. Local only: runs when REF_EXTRACT_DIR points at the extract, and is
// skipped otherwise. The sources are read as text and audited through a fake
// Studio; they are never executed. The manifest below stores folder, file,
// line and section only (and the target service of a layout folder).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { SECTIONS, runKitAudit } from "../../lib/assets/kit-audit.mjs";

const ROOT = process.env.REF_EXTRACT_DIR;
const SKIP = !ROOT ? "REF_EXTRACT_DIR is not set" : !existsSync(ROOT) ? `REF_EXTRACT_DIR ${ROOT} does not exist` : false;
const CLASS = /\.(Script|LocalScript|ModuleScript)\.luau$/;

const STEAL = "70369688144234__Steal a Thing";
const AVATAR = "6963394301__AvatarEditor";
const LOBBY = "84362779616818__Lobby Teleport System";
const QUEUE = "src/Lobby Teleport System/ServerScriptService/QueueServer.Script.luau";
// section "ids.places": the place ids at that line; "layout": a folder (file is its directory) and its target.
const MANIFEST = [
  { case: "S1", folder: "172732271__Kohl_s Admin", file: "src/Kohl_s Admin/Loader.Script.luau", line: 59, section: "remote_code" },
  { case: "S1", folder: "857927023__HD Admin", file: "src/HD Admin/Core/Loader.Script.luau", line: 54, section: "remote_code" },
  { case: "S9", folder: LOBBY, file: QUEUE, line: 19, section: "ids.places" },
  { case: "S9", folder: LOBBY, file: QUEUE, line: 19, section: "obfuscation" },
  { case: "AdminHandler", folder: "15445844794__Main", file: "src/Main/Template/ServerScriptService/AdminHandler.Script.luau", line: 9, section: "allow_lists" },
  { case: "S11", folder: STEAL, file: "src/Steal a Thing/License.Script.luau", line: 11, section: "notices" },
  { case: "layout", folder: STEAL, file: "src/Steal a Thing/1.  Ungroup in Workspace", section: "layout", target: "Workspace" },
  { case: "layout", folder: STEAL, file: "src/Steal a Thing/3.  Ungroup in ReplicatedStorage", section: "layout", target: "ReplicatedStorage" },
  { case: "layout", folder: STEAL, file: "src/Steal a Thing/4.  Ungroup in ServerScriptService", section: "layout", target: "ServerScriptService" },
  { case: "layout", folder: STEAL, file: "src/Steal a Thing/5.  Ungroup in ServerStorage", section: "layout", target: "ServerStorage" },
  { case: "layout", folder: STEAL, file: "src/Steal a Thing/6.  Ungroup in StarterGui", section: "layout", target: "StarterGui" },
  { case: "layout", folder: STEAL, file: "src/Steal a Thing/7.  Ungroup in StarterPlayerScripts", section: "layout", target: "StarterPlayer.StarterPlayerScripts" },
  { case: "layout", folder: AVATAR, file: "src/AvatarEditor/Ungroup in _ReplicatedStorage_", section: "layout", target: "ReplicatedStorage" },
  { case: "layout", folder: AVATAR, file: "src/AvatarEditor/Ungroup in _ServerScriptService_", section: "layout", target: "ServerScriptService" },
  { case: "layout", folder: AVATAR, file: "src/AvatarEditor/Ungroup in _StarterPlayer  _ StarterPlayerScripts_", section: "layout", target: "StarterPlayer.StarterPlayerScripts" },
];

/**
 * Collector-shaped nodes for one extracted folder, as vet-manifest builds them:
 * `X.Script.luau` is a script named X whose children sit in the directory
 * `X/`; any other directory is a Folder. Every node carries its file or
 * directory path as its path, so folder names reach the layout matcher.
 */
function nodesOf(folder) {
  const nodes = [];
  const walk = (dir, rel, parent) => {
    const names = readdirSync(dir).sort();
    const scripts = new Map();
    for (const n of names) {
      const m = CLASS.exec(n);
      if (!m || statSync(join(dir, n)).isDirectory()) continue;
      const node = {
        i: nodes.length + 1, parent_i: parent, class: m[1], name: n.slice(0, -m[0].length),
        path: rel ? `${rel}/${n}` : n, source: readFileSync(join(dir, n), "utf8"),
      };
      nodes.push(node);
      scripts.set(node.name, node.i);
    }
    for (const n of names) {
      const full = join(dir, n);
      if (!statSync(full).isDirectory()) continue;
      const path = rel ? `${rel}/${n}` : n;
      let owner = scripts.get(n);
      if (owner === undefined) {
        owner = nodes.length + 1;
        nodes.push({ i: owner, parent_i: parent, class: "Folder", name: n, path });
      }
      walk(full, path, owner);
    }
  };
  walk(join(ROOT, folder), "", null);
  return nodes;
}

// One page, an unpublished place (ids stay unverified), no Open Cloud key, no section cap.
const audits = new Map();
const audited = (folder) => {
  if (!audits.has(folder)) {
    const nodes = nodesOf(folder);
    const send = async (command) => {
      if (command === "asset_collect") return { ok: true, root: folder, nodes, total: nodes.length };
      if (command === "plugin_info") return { place_id: 0, creator_id: 0, creator_type: "User" };
      return { error: `unexpected ${command}` };
    };
    audits.set(folder, runKitAudit({ path: folder }, { send, env: {}, judgeMs: 300_000, sectionCap: Infinity }));
  }
  return audits.get(folder);
};

function found(r, e) {
  if (e.section === "layout") return r.layout.some((l) => l.folder === e.file && l.target === e.target);
  if (e.section === "ids.places") return r.ids.places.some((p) => p.status === "unverified" && p.at.includes(`${e.file}:${e.line}`));
  return r.sections[e.section].items.some((x) => x.path === e.file && x.line === e.line);
}

test("the manifest holds folder, file, line and section only", () => {
  const sections = new Set([...SECTIONS, "ids.places", "layout"]);
  for (const e of MANIFEST) {
    const keys = e.section === "layout" ? ["case", "folder", "file", "section", "target"] : ["case", "folder", "file", "line", "section"];
    assert.deepEqual(Object.keys(e).sort(), keys.sort(), JSON.stringify(e));
    assert.ok(sections.has(e.section), e.section);
    if (e.line !== undefined) assert.ok(Number.isInteger(e.line) && e.line > 0);
  }
  for (const c of ["S1", "S9", "AdminHandler", "S11", "layout"]) assert.ok(MANIFEST.some((e) => e.case === c), c);
  assert.equal(MANIFEST.filter((e) => e.folder === STEAL && e.section === "layout").length, 6);
  assert.equal(MANIFEST.filter((e) => e.folder === AVATAR && e.section === "layout").length, 3);
});

test("every golden line is found", { skip: SKIP, timeout: 600_000 }, async () => {
  const missing = [];
  for (const e of MANIFEST) {
    const r = await audited(e.folder);
    assert.equal(r.error, undefined, `${e.folder}: ${r.error}`);
    if (!found(r, e)) missing.push(`${e.folder} | ${e.file}${e.line ? `:${e.line}` : ""} ${e.section}${e.target ? ` -> ${e.target}` : ""}`);
  }
  assert.deepEqual(missing, []);
});

test("the plan starts with the rebuild line, and a kit with remote code is never clean", { skip: SKIP, timeout: 600_000 }, async () => {
  for (const folder of new Set(MANIFEST.map((e) => e.folder))) {
    const r = await audited(folder);
    assert.match(r.plan[0], /^Rebuild the kit's scripts with the scripter/, folder);
    assert.equal(r.complete, true, folder);
    if (r.sections.remote_code.items.some((x) => x.severity === "critical")) assert.equal(r.verdict, "reject", folder);
  }
});
