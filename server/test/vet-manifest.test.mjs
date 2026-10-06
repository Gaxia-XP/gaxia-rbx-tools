// Golden lines for the vetting engine over third-party sources that are kept
// outside the repo. Local only: runs when REF_EXTRACT_DIR points at the
// extract, and is skipped otherwise. The sources are read as text and judged;
// they are never executed. vet-manifest.json stores folder, file, line and rule
// id only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { RULE_IDS, judgeSync } from "../lib/vet.mjs";

const ROOT = process.env.REF_EXTRACT_DIR;
const SKIP = !ROOT ? "REF_EXTRACT_DIR is not set" : !existsSync(ROOT) ? `REF_EXTRACT_DIR ${ROOT} does not exist` : false;
const MANIFEST = JSON.parse(readFileSync(new URL("./vet-manifest.json", import.meta.url), "utf8"));
const CLASS = /\.(Script|LocalScript|ModuleScript)\.luau$/;

/**
 * Collector-shaped nodes for one extracted folder: `X.Script.luau` is a script
 * named X whose children sit in the directory `X/`; any other directory is a
 * Folder. Script nodes carry the file path as their path.
 */
function nodesOf(folder) {
  const base = join(ROOT, folder);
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
      let owner = scripts.get(n);
      if (owner === undefined) {
        owner = nodes.length + 1;
        nodes.push({ i: owner, parent_i: parent, class: "Folder", name: n });
      }
      walk(full, rel ? `${rel}/${n}` : n, owner);
    }
  };
  walk(base, "", null);
  return nodes;
}

const results = new Map();
const judged = (folder) => {
  if (!results.has(folder)) results.set(folder, judgeSync(nodesOf(folder)));
  return results.get(folder);
};
const has = (e) => judged(e.folder).findings.some((f) => f.path === e.file && f.line === e.line && f.rule === e.rule);

test("the manifest holds folder, file, line and rule only, for at least 25 known rule hits", () => {
  assert.ok(MANIFEST.evidence.length >= 25, `${MANIFEST.evidence.length} evidence lines`);
  for (const e of [...MANIFEST.evidence, ...MANIFEST.absent]) {
    assert.deepEqual(Object.keys(e).filter((k) => !["case", "folder", "file", "line", "rule"].includes(k)), [], JSON.stringify(e));
    assert.ok(RULE_IDS.has(e.rule), `unknown rule ${e.rule}`);
    assert.ok(Number.isInteger(e.line) && e.line > 0);
  }
  const cases = new Set(MANIFEST.evidence.map((e) => e.case));
  for (const c of ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9", "S10", "S11", "S12", "Blur", "Donation Board", "AdminHandler"]) {
    assert.ok(cases.has(c), `no evidence for ${c}`);
  }
  const at = (file, line, rule) => MANIFEST.evidence.some((e) => e.file.endsWith(file) && e.line === line && e.rule === rule);
  assert.ok(at("Kohl_s Admin/Loader.Script.luau", 59, "remote_require"));
  assert.ok(at("HD Admin/Core/Loader.Script.luau", 54, "remote_require"));
  assert.ok(at("QueueServer.Script.luau", 19, "hardcoded_id"));
  assert.ok(MANIFEST.evidence.some((e) => e.file.endsWith("AdminHandler.Script.luau") && (e.line === 9 || e.line === 10)));
  assert.ok(MANIFEST.evidence.some((e) => e.file.endsWith("CoreValidation.Script.luau") && e.line >= 23 && e.line <= 34));
});

test("every evidence line is found", { skip: SKIP }, () => {
  const missing = MANIFEST.evidence.filter((e) => !has(e)).map((e) => `${e.folder} | ${e.file}:${e.line} ${e.rule}`);
  assert.deepEqual(missing, []);
});

test("absent lines stay absent (comments, pattern strings)", { skip: SKIP }, () => {
  const found = MANIFEST.absent.filter(has).map((e) => `${e.folder} | ${e.file}:${e.line} ${e.rule}`);
  assert.deepEqual(found, []);
});

test("controls get no critical or high finding (ProfileStore, NoobAI, Towers PlayerModule)", { skip: SKIP }, () => {
  for (const c of MANIFEST.controls) {
    const r = judged(c.folder);
    const scoped = r.findings.filter((f) => !c.filter || f.path.includes(c.filter));
    const scripts = nodesOf(c.folder).filter((n) => n.source !== undefined && (!c.filter || n.path.includes(c.filter)));
    assert.ok(scripts.length > 0, `${c.folder}: no script matches ${c.filter ?? "*"}`);
    const serious = scoped.filter((f) => f.severity === "critical" || f.severity === "high").map((f) => `${f.path}:${f.line} ${f.rule}`);
    assert.deepEqual(serious, [], c.folder);
  }
});
