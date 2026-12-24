#!/usr/bin/env node
/**
 * launch.mjs <entry> [--install-only]
 * Plugin entrypoint for the MCP servers (see .mcp.json). Claude Code installs
 * plugins without node_modules, so the first launch installs the entry's npm
 * dependencies, then runs the entry in this process. npm output goes to stderr:
 * stdout is the MCP stdio channel. --install-only stops after the install
 * (used by the setup skill to pre-install before the first MCP start).
 */
import { closeSync, existsSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const entry = resolve(ROOT, process.argv[2] || "server/server.mjs");
const dir = dirname(entry);
const modules = join(dir, "node_modules");
// Written only after a successful install, so an interrupted install (e.g. the
// MCP client timing out on first start) is retried instead of trusted.
const marker = join(modules, ".gaxia-rbx-tools-installed");
// Several clients can start the plugin at once (e.g. every open Claude Code
// session right after install), and concurrent `npm ci` runs in one directory
// delete each other's files. Installs are serialized with this lock, which sits
// next to node_modules because `npm ci` wipes node_modules.
const lock = join(dir, ".gaxia-rbx-tools-install.lock");
const LOCK_STALE_MS = 5 * 60_000;
const POLL_MS = 200;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function alive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

function readLock() {
  try {
    return readFileSync(lock, "utf8");
  } catch {
    return null;
  }
}

// Stale = too old, or neither the launcher nor the npm it started is still
// running (a launcher killed by the client's timeout can leave npm running).
function isStale(raw) {
  try {
    const { pid, npmPid, at } = JSON.parse(raw);
    return Date.now() - at > LOCK_STALE_MS || (!alive(pid) && !alive(npmPid));
  } catch {
    // Unparseable: only a launcher that died between creating and writing it.
    try {
      return Date.now() - statSync(lock).mtimeMs > 5_000;
    } catch {
      return false;
    }
  }
}

// Removes the lock only if it still holds the stale content we saw. The guard
// file keeps two waiters from both deleting it, which would let both install.
function removeStaleLock(seen) {
  const guard = lock + ".steal";
  try {
    closeSync(openSync(guard, "wx"));
  } catch {
    try {
      if (Date.now() - statSync(guard).mtimeMs > 10_000) rmSync(guard, { force: true });
    } catch {}
    return;
  }
  try {
    if (readLock() === seen) rmSync(lock, { force: true });
  } finally {
    rmSync(guard, { force: true });
  }
}

// Returns the lock contents once this process holds the lock, or null if
// another launcher finished the install while we waited.
async function acquireLock() {
  let announced = false;
  for (;;) {
    const info = { pid: process.pid, at: Date.now() };
    try {
      const fd = openSync(lock, "wx");
      writeFileSync(fd, JSON.stringify(info));
      closeSync(fd);
      return info;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
    if (existsSync(marker)) return null;
    const seen = readLock();
    if (seen !== null && isStale(seen)) {
      removeStaleLock(seen);
      continue;
    }
    if (!announced) {
      console.error(`[gaxia-rbx-tools] another launcher is installing dependencies in ${dir}; waiting ...`);
      announced = true;
    }
    await sleep(POLL_MS);
  }
}

function releaseLock() {
  try {
    if (JSON.parse(readLock()).pid === process.pid) rmSync(lock, { force: true });
  } catch {}
}

async function install(lockInfo) {
  const cmd = existsSync(join(dir, "package-lock.json")) ? "ci" : "install";
  console.error(`[gaxia-rbx-tools] installing dependencies (npm ${cmd}) in ${dir} ...`);
  // One command string (constant args) through the shell: npm is npm.cmd on
  // Windows, and an args array with shell:true is deprecated (DEP0190).
  const child = spawn(`npm ${cmd} --omit=dev --no-audit --no-fund`, {
    cwd: dir,
    stdio: ["ignore", 2, 2],
    shell: true,
  });
  writeFileSync(lock, JSON.stringify({ ...lockInfo, npmPid: child.pid }));
  const code = await new Promise((r) => {
    child.on("error", () => r(null));
    child.on("close", r);
  });
  if (code !== 0) {
    console.error(`[gaxia-rbx-tools] npm ${cmd} failed in ${dir} (exit ${code})`);
    return false;
  }
  writeFileSync(marker, "");
  return true;
}

if (!existsSync(marker)) {
  const lockInfo = await acquireLock();
  if (lockInfo) {
    let ok = true;
    try {
      if (!existsSync(marker)) ok = await install(lockInfo);
    } finally {
      releaseLock();
    }
    if (!ok) process.exit(1);
  }
}

if (!process.argv.includes("--install-only")) {
  try {
    await import(pathToFileURL(entry).href);
  } catch (err) {
    // A file missing from node_modules means the install is incomplete. Drop the
    // marker so the next start reinstalls; retrying the import in this process
    // doesn't work because Node caches the failed module graph.
    const message = String(err?.message);
    const inModules = process.platform === "win32"
      ? message.toLowerCase().includes(modules.toLowerCase())
      : message.includes(modules);
    if (err?.code !== "ERR_MODULE_NOT_FOUND" || !inModules) throw err;
    rmSync(marker, { force: true });
    console.error(
      `[gaxia-rbx-tools] dependencies in ${dir} are incomplete (${message.split("\n")[0]}). ` +
        "Removed the install marker: reconnect the server to reinstall them.",
    );
    process.exit(1);
  }
}
