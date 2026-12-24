// Type-checks plugin/GaxiaRbxTools.lua with luau-lsp (the file is --!strict)
// against Roblox's plugin-security definitions, and fails on any diagnostic
// that isn't already listed in typecheck-baseline.txt.
//
// The baseline holds the known diagnostics (mostly strict-mode typing of data
// tables), without line numbers. Fixing one removes it: run with --update and
// commit the smaller baseline. Never add a new diagnostic to it.
//
//   node plugin/test/typecheck.mjs --defs <globalTypes.PluginSecurity.d.luau> [--update]
//
// Needs `luau-lsp` on PATH (or LUAU_LSP=<path>). CI pins luau-lsp and the
// definitions file to the same release (.github/workflows/ci.yml, job `plugin`).
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { staleness } from "../build.mjs";

const stale = staleness();
if (stale) {
  console.error(stale);
  process.exit(1);
}

const here = dirname(fileURLToPath(import.meta.url));
const pluginFile = join(here, "..", "GaxiaRbxTools.lua");
const baselineFile = join(here, "typecheck-baseline.txt");
const args = process.argv.slice(2);
const defs = args[args.indexOf("--defs") + 1];
if (!args.includes("--defs") || !defs || !existsSync(defs)) {
  console.error("usage: node plugin/test/typecheck.mjs --defs <globalTypes.PluginSecurity.d.luau> [--update]");
  process.exit(2);
}

const r = spawnSync(
  process.env.LUAU_LSP || "luau-lsp",
  ["analyze", "--platform=roblox", "--flag:LuauSolverV2=false", `--definitions=@roblox=${defs}`, pluginFile],
  { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
);
if (r.error) {
  console.error(`couldn't run luau-lsp (${r.error.message}); install it or set LUAU_LSP=<path>`);
  process.exit(2);
}

// "file(line,col): Kind: message" starts a diagnostic; indented lines that
// follow ("caused by: ...") belong to it.
const found = [];
for (const line of `${r.stdout}\n${r.stderr}`.replace(/\r\n/g, "\n").split("\n")) {
  const m = /\((\d+),(\d+)\): (\w+): (.*)$/.exec(line);
  if (m) found.push({ line: Number(m[1]), key: `${m[3]}: ${m[4]}` });
  else if (found.length && line.trim() && !line.startsWith("[INFO]")) found.at(-1).key += ` ${line.trim()}`;
}
for (const d of found) d.key = d.key.replace(/\s+/g, " ").trim();
if (r.status !== 0 && found.length === 0) {
  console.error(`luau-lsp failed without diagnostics:\n${r.stdout}${r.stderr}`);
  process.exit(2);
}

const keys = found.map((d) => d.key).sort();
if (args.includes("--update")) {
  writeFileSync(baselineFile, keys.join("\n") + "\n");
  console.log(`baseline updated: ${keys.length} known diagnostics`);
  process.exit(0);
}

const budget = new Map();
for (const k of readFileSync(baselineFile, "utf8").replace(/\r\n/g, "\n").split("\n").filter(Boolean)) {
  budget.set(k, (budget.get(k) || 0) + 1);
}
const added = [];
for (const d of found) {
  const left = budget.get(d.key) || 0;
  if (left > 0) budget.set(d.key, left - 1);
  else added.push(d);
}
const fixed = [...budget.values()].reduce((a, b) => a + b, 0);

if (added.length) {
  console.error(`${added.length} new type diagnostic(s) in plugin/GaxiaRbxTools.lua:`);
  for (const d of added) console.error(`  line ${d.line}: ${d.key}`);
  process.exit(1);
}
console.log(`type check: no new diagnostics (${found.length} known)` +
  (fixed ? `; ${fixed} baseline entr${fixed === 1 ? "y is" : "ies are"} gone, run with --update to shrink the baseline` : ""));

// The pathfinder core and the follower (plugin/pathfinder/*.luau, plugin/follower/*.luau, --!strict) have no
// baseline: any diagnostic there fails.
for (const lib of ["pathfinder", "follower"]) {
  const libDir = join(here, "..", lib);
  const libFiles = readdirSync(libDir).filter((n) => n.endsWith(".luau")).sort().map((n) => join(libDir, n));
  const c = spawnSync(
    process.env.LUAU_LSP || "luau-lsp",
    ["analyze", "--platform=roblox", "--flag:LuauSolverV2=false", `--definitions=@roblox=${defs}`, ...libFiles],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  const libFound = `${c.stdout}\n${c.stderr}`.replace(/\r\n/g, "\n").split("\n").filter((l) => /\(\d+,\d+\): \w+: /.test(l));
  if (c.error || (c.status !== 0 && libFound.length === 0)) {
    console.error(`luau-lsp failed on plugin/${lib} without diagnostics:\n${c.error ? c.error.message : ""}${c.stdout}${c.stderr}`);
    process.exit(2);
  }
  if (libFound.length) {
    console.error(`${libFound.length} type diagnostic(s) in plugin/${lib}:`);
    for (const l of libFound) console.error(`  ${l.trim()}`);
    process.exit(1);
  }
  console.log(`type check: plugin/${lib} clean (${libFiles.length} files)`);
}
