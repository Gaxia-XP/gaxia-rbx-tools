/**
 * server/lsp.mjs
 * Starts luau-lsp as Claude Code's Luau language server (.lsp.json), in the
 * project folder. Nothing here may write to stdout: it carries the protocol.
 *
 * luau-lsp types game, workspace and script as `any` only with the old solver
 * and a sourcemap loaded. Without both, every instance it can't see is an error
 * ("Key 'Baseplate' not found in external type 'Workspace'"). So this turns the
 * new solver off, and a project with no sourcemap.json gets an empty one.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { toolPaths } from "./lib/luau/luau-typecheck.mjs";

const bundled = (file) => fileURLToPath(new URL(`../luau-lsp/${file}`, import.meta.url));
const args = [
  "lsp",
  "--flag:LuauSolverV2=false",
  `--definitions=@roblox=${bundled("globalTypes.RobloxScriptSecurity.d.luau")}`,
  `--docs=${bundled("api-docs.json")}`,
  `--docs=${bundled("luau-docs.json")}`,
];

if (!existsSync("sourcemap.json")) {
  // The setting takes an absolute path, so the files are written here, the same each time.
  const dir = join(tmpdir(), "gaxia-rbx-tools-lsp");
  const sourcemap = join(dir, "sourcemap.json");
  const settings = join(dir, "settings.json");
  mkdirSync(dir, { recursive: true });
  writeFileSync(sourcemap, JSON.stringify({ name: "Game", className: "DataModel", children: [] }));
  writeFileSync(settings, JSON.stringify({ "luau-lsp.sourcemap.sourcemapFile": sourcemap }));
  args.push(`--settings=${settings}`);
}

const child = spawn(toolPaths().bin, args, { stdio: "inherit", windowsHide: true });
child.on("error", (e) => {
  process.stderr.write(`luau-lsp: ${e.message}\n`);
  process.exit(1);
});
child.on("exit", (code) => process.exit(code ?? 1));
