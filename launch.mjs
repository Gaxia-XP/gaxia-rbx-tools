#!/usr/bin/env node
/**
 * launch.mjs <entry> [--install-only]
 * Plugin entrypoint for the MCP servers (see .mcp.json). Claude Code installs
 * plugins without node_modules, so the first launch installs the entry's npm
 * dependencies, then runs the entry in this process. npm output goes to stderr:
 * stdout is the MCP stdio channel. --install-only stops after the install
 * (used by the setup skill to pre-install before the first MCP start).
 */
import { existsSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const entry = resolve(ROOT, process.argv[2] || "server/server.mjs");
const dir = dirname(entry);
// Written only after a successful install, so an interrupted install (e.g. the
// MCP client timing out on first start) is retried instead of trusted.
const marker = join(dir, "node_modules", ".roblox-mcp-installed");

if (!existsSync(marker)) {
  const cmd = existsSync(join(dir, "package-lock.json")) ? "ci" : "install";
  console.error(`[roblox-mcp] installing dependencies (npm ${cmd}) in ${dir} ...`);
  // One command string (constant args) through the shell: npm is npm.cmd on
  // Windows, and an args array with shell:true is deprecated (DEP0190).
  const r = spawnSync(`npm ${cmd} --omit=dev --no-audit --no-fund`, {
    cwd: dir,
    stdio: ["ignore", 2, 2],
    shell: true,
  });
  if (r.status !== 0) {
    console.error(`[roblox-mcp] npm ${cmd} failed in ${dir} (exit ${r.status})`);
    process.exit(1);
  }
  writeFileSync(marker, "");
}

if (!process.argv.includes("--install-only")) await import(pathToFileURL(entry).href);
