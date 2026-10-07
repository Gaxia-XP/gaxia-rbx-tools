// Golden lines for script lint's remote rules over third-party kits kept
// outside the repo. Local only: runs when REF_EXTRACT_DIR points at the
// extract, and is skipped otherwise. The sources are read as text and linted
// in place; they are never executed. The manifest stores rule, folder, file
// and line only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { lintPlace } from "../lib/luau-lint.mjs";

const ROOT = process.env.REF_EXTRACT_DIR;
const SKIP = !ROOT ? "REF_EXTRACT_DIR is not set" : !existsSync(ROOT) ? `REF_EXTRACT_DIR ${ROOT} does not exist` : false;
const CLASS = /\.(Script|LocalScript|ModuleScript)\.luau$/;
const NEAR = 3;

// Each kit's template folder is linted as its own place. A kit is found by
// its folder's name after the "<id>__" prefix, plus a path inside it that
// tells it from kits of the same name (marker), so no asset id is stored.
const PET = { name: "MainScript", scope: "src/MainScript/Data/Pet" };
const OBBY = { name: "MainScript", scope: "src/MainScript/Data/Obby" };
const TEMPLATE = { name: "Main", scope: "src/Main/Template", marker: "src/Main/Game Settings" };
const STEAL = { name: "Steal a Thing", scope: "src/Steal a Thing" };
const SLAP = { name: "SLAP TOWER KIT V2", scope: "src/SLAP TOWER KIT V2" };
const HANDLER = "ServerScriptService/RemoteHandler.Script.luau";

// near: within NEAR lines of `line`; within: [from, to]; none: no issue of any rule in [from, to].
const MANIFEST = [
  { kit: PET, file: HANDLER, rule: "R3", near: 52 },
  { kit: PET, file: HANDLER, rule: "R1", within: [214, 228] },
  { kit: PET, file: HANDLER, rule: "R2", within: [214, 228] },
  { kit: OBBY, file: "ServerScriptService/SkipScript.Script.luau", rule: "R5", within: [1, 10] },
  { kit: TEMPLATE, file: HANDLER, none: [80, 92], what: "Setting handler" },
  { kit: TEMPLATE, file: HANDLER, none: [252, 295], what: "Egg handler (through its helper)" },
  { kit: TEMPLATE, file: HANDLER, rule: "R3", near: 299 },
  { kit: TEMPLATE, file: HANDLER, rule: "R3", near: 184 },
  { kit: TEMPLATE, file: HANDLER, rule: "R1", near: 196 },
  { kit: SLAP, file: "_4_ Ungroup in ServerScriptService/Others/SetsFunctions.Script.luau", rule: "R4", within: [81, 104] },
  { kit: SLAP, file: "_4_ Ungroup in ServerScriptService/Others/SetsFunctions.Script.luau", rule: "R8", within: [81, 104] },
  // the shared-grant-function branch of R5 (the handler and ProcessReceipt call one grant) is P1
  { kit: STEAL, file: "4.  Ungroup in ServerScriptService/ServerLuck.Script.luau", rule: "R5", within: [12, 14], todo: "R5's shared-grant branch is P1" },
];

// An "_N_ Ungroup in <Service>" folder stands for that service, so remote paths resolve as in a place.
const segment = (name) => /^_\d+_ Ungroup in (.+)$/.exec(name)?.[1] ?? name;

/** The one extract folder of a kit, or null. */
function folderOf({ name, scope, marker }) {
  const hits = readdirSync(ROOT).filter((d) => d.endsWith(`__${name}`) && existsSync(join(ROOT, d, scope)) && (!marker || existsSync(join(ROOT, d, marker))));
  return hits.length === 1 ? hits[0] : null;
}

/**
 * Feed-shaped nodes for one kit scope: dotted paths, class, runs, source,
 * ordinal (`X~2` is 2, plain `X` is 1, as the plugin numbers same-name
 * siblings), and the file each came from.
 */
function nodesOf(folder, { scope }) {
  const nodes = [];
  const walk = (dir, rel, segs) => {
    for (const n of readdirSync(dir).sort()) {
      const full = join(dir, n);
      const file = rel ? `${rel}/${n}` : n;
      if (statSync(full).isDirectory()) {
        walk(full, file, [...segs, segment(n)]);
        continue;
      }
      const m = CLASS.exec(n);
      if (!m) continue;
      const base = n.slice(0, -m[0].length);
      const o = /^(.*)~(\d+)$/.exec(base);
      nodes.push({
        path: [...segs, o ? o[1] : base].join("."), class: m[1], ordinal: o ? Number(o[2]) : 1, file,
        runs: m[1] === "LocalScript" ? "client" : m[1] === "ModuleScript" ? "module" : "server",
        source: readFileSync(full, "utf8"),
      });
    }
  };
  walk(join(ROOT, folder, scope), "", []);
  return nodes;
}

const linted = new Map();
function lintedKit(kit) {
  const key = `${kit.name}/${kit.scope}`;
  if (!linted.has(key)) {
    const folder = folderOf(kit);
    assert.ok(folder, `no single extract folder for the kit "${kit.name}"`);
    const nodes = nodesOf(folder, kit);
    const fileOf = new Map(nodes.map((n) => [`${n.path}#${n.ordinal ?? ""}`, n.file]));
    const r = lintPlace(nodes, { max_issues: 1000 });
    linted.set(key, r.issues.map((i) => ({ rule: i.rule, file: fileOf.get(`${i.script}#${i.ordinal ?? ""}`), line: i.line })));
  }
  return linted.get(key);
}

for (const row of MANIFEST) {
  const name = row.none
    ? `${row.kit.name} ${row.file}: no issues in ${row.none[0]}-${row.none[1]} (${row.what})`
    : `${row.kit.name} ${row.file}: ${row.rule} ${row.near ? `near ${row.near}` : `within ${row.within[0]}-${row.within[1]}`}`;
  test(name, { skip: SKIP, todo: row.todo }, () => {
    const issues = lintedKit(row.kit).filter((i) => i.file === row.file);
    if (row.none) {
      const inside = issues.filter((i) => i.line >= row.none[0] && i.line <= row.none[1]);
      assert.deepEqual(inside, [], JSON.stringify(inside));
      return;
    }
    const [from, to] = row.near ? [row.near - NEAR, row.near + NEAR] : row.within;
    const hit = issues.some((i) => i.rule === row.rule && i.line >= from && i.line <= to);
    assert.ok(hit, `${row.rule} not in ${from}-${to}; got ${JSON.stringify(issues.map((i) => `${i.rule}:${i.line}`))}`);
  });
}
