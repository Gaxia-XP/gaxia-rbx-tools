// Compiles every ```luau example and every .luau file in skills/ and type-checks
// the --!strict ones, so the code agents copy from the skills follows the code
// rules and runs.
//
//   node plugin/test/skill-examples.mjs --defs <globalTypes.PluginSecurity.d.luau>
//
// Needs `luau-compile` and `luau-lsp` on PATH (or LUAU_COMPILE / LUAU_LSP).
// Examples refer to place-specific children (ReplicatedStorage.__GaxPkgs,
// workspace.Map, ...) that Studio's type checker knows from the live place but
// luau-lsp can't see without a sourcemap; those two diagnostics are ignored.
// A kit (skills/<skill>/kit, installed by `script install`) is many scripts that require each
// other: each file is compiled alone, then the kit is type-checked as one project, placed where
// it installs, and nothing is ignored. A kit that needs the Gaxia packages says so in kit.json
// (`"gaxia": true`) and is checked against their types in gaxia-stub.luau.
// skillExamples() is the same corpus for other checks (server/test/luau/script-guard.test.mjs).
import { readFileSync, writeFileSync, mkdtempSync, rmSync, readdirSync, statSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { kitTree, listKits } from "../../server/lib/luau/kits.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const PLACE_CHILD = /Key '[^']+' not found in (external type|class) '(Workspace|ReplicatedStorage|ServerStorage|ServerScriptService|StarterGui|StarterPlayer|StarterPlayerScripts|Folder|Model|Instance|Actor|Tool|Script|LocalScript|ModuleScript|Terrain)'/;
const PLACE_REQUIRE = /Unknown require: game\/(ReplicatedStorage|ServerStorage)\/__GaxPkgs/;

function skillFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...skillFiles(path));
    else if (name.endsWith(".md") || name.endsWith(".luau")) out.push(path);
  }
  return out;
}

const IN_KIT = /^skills\/[^/]+\/kit\//;

/**
 * A Rojo-style sourcemap that puts a kit's folder under its install parent, so luau-lsp resolves
 * `require(script.Parent.X)` between its scripts. File paths are relative to the working directory.
 */
function kitSourcemap(kit) {
  const toNode = (n) => ({
    name: n.name,
    className: n.className,
    ...(n.file ? { filePaths: [relative(process.cwd(), n.file).replace(/\\/g, "/")] } : {}),
    children: n.children.map(toNode),
  });
  let node = toNode(kitTree(join(kit.dir, kit.root), kit.root));
  for (const service of kit.parent.split(".").reverse()) node = { name: service, className: service, children: [node] };
  const services = [node];
  if (kit.gaxia) {
    const stub = relative(process.cwd(), join(root, "plugin", "test", "gaxia-stub.luau")).replace(/\\/g, "/");
    let shared = services.find((s) => s.name === "ReplicatedStorage");
    if (!shared) services.push((shared = { name: "ReplicatedStorage", className: "ReplicatedStorage", children: [] }));
    shared.children.push({ name: "__GaxPkgs", className: "ModuleScript", filePaths: [stub], children: [] });
  }
  return { name: "Game", className: "DataModel", children: services };
}

function run(tool, argv) {
  const r = spawnSync(tool, argv, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  if (r.error) {
    console.error(`couldn't run ${tool} (${r.error.message})`);
    process.exit(2);
  }
  return `${r.stdout}\n${r.stderr}`;
}

/**
 * Every Luau example in skills/: each ```luau block of a .md file (dedented)
 * and each whole .luau file, as {where, source}.
 */
export function skillExamples() {
  const out = [];
  for (const file of skillFiles(join(root, "skills"))) {
    const text = readFileSync(file, "utf8").replace(/\r\n/g, "\n");
    // A .luau file is one whole example (mesh-modeling's dragon parts: each is a `run` op's code).
    const blocks = file.endsWith(".luau") ? [text] : [...text.matchAll(/```luau\n([\s\S]*?)```/g)].map((m) => m[1]);
    blocks.forEach((block, i) => {
      // Indented examples (inside a list item) are dedented first.
      const indent = Math.min(...block.split("\n").filter((l) => l.trim()).map((l) => l.match(/^[ \t]*/)[0].length));
      const source = block.split("\n").map((l) => l.slice(indent)).join("\n");
      out.push({ where: `${relative(root, file).replace(/\\/g, "/")} example ${i + 1}`, source });
    });
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const defs = args[args.indexOf("--defs") + 1];
  if (!args.includes("--defs") || !defs || !existsSync(defs)) {
    console.error("usage: node plugin/test/skill-examples.mjs --defs <globalTypes.PluginSecurity.d.luau>");
    process.exit(2);
  }
  const dir = mkdtempSync(join(tmpdir(), "skill-examples-"));
  let checked = 0;
  const problems = [];
  try {
    for (const { where, source } of skillExamples()) {
      const path = join(dir, `block${checked}.luau`);
      writeFileSync(path, source);
      checked++;
      const found = [];
      for (const line of run(process.env.LUAU_COMPILE || "luau-compile", ["--null", path]).split("\n")) {
        if (/Error/.test(line)) found.push(line);
      }
      if (source.includes("--!strict") && !IN_KIT.test(where)) {
        const out = run(process.env.LUAU_LSP || "luau-lsp", ["analyze", "--platform=roblox", "--flag:LuauSolverV2=false", `--definitions=@roblox=${defs}`, path]);
        for (const line of out.split("\n")) {
          if (/\(\d+,\d+\): \w+:/.test(line) && !PLACE_CHILD.test(line) && !PLACE_REQUIRE.test(line)) found.push(line);
        }
      }
      for (const f of found) problems.push(`${where}: ${f.slice(f.indexOf("(")).trim()}`);
    }
    for (const kit of listKits(join(root, "skills"))) {
      const map = join(dir, `${kit.name}.sourcemap.json`);
      writeFileSync(map, JSON.stringify(kitSourcemap(kit)));
      checked++;
      const out = run(process.env.LUAU_LSP || "luau-lsp", ["analyze", "--platform=roblox", "--flag:LuauSolverV2=false", `--definitions=@roblox=${defs}`, `--sourcemap=${map}`, relative(process.cwd(), join(kit.dir, kit.root))]);
      for (const line of out.split("\n")) {
        if (/\(\d+,\d+\): \w+:/.test(line)) problems.push(`kit ${kit.name}: ${line.trim()}`);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  if (problems.length) {
    console.error(`${problems.length} problem(s) in skill examples:`);
    for (const p of problems) console.error(`  ${p}`);
    process.exit(1);
  }
  console.log(`skill examples: ${checked} compile, and the --!strict ones type-check`);
}
