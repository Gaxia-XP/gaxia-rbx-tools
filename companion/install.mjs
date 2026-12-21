/**
 * companion/install.mjs
 * Installs the companion for this Windows user, so it starts at sign-in:
 *
 *   node companion/install.mjs install    copy, start at sign-in, start now
 *   node companion/install.mjs status     the running copy's status and the sign-in entry
 *   node companion/install.mjs stop       stop the running copy
 *   node companion/install.mjs uninstall  stop, unpair, remove the sign-in entry and the folders
 *
 * The copy goes to %USERPROFILE%\.gaxia-rbx-tools\<version>, and the sign-in entry is the
 * value GaxiaRbxCompanion under HKCU\Software\Microsoft\Windows\CurrentVersion\Run.
 * Run it in the user's own PowerShell: programs started by the Claude app can see a private
 * copy of the registry, so an entry written from there may never start anything.
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { askPipe, defaultPipeName, isEntry } from "./main.mjs";
import { createPairing } from "./pairing.mjs";
import { openSettings } from "./settings.mjs";

const RUN_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const RUN_NAME = "GaxiaRbxCompanion";
const INSTALL_DIR = ".gaxia-rbx-tools";
const COPIED = ["blender", "companion", "luau-lsp", "launch.mjs"];
// Of server/: the cloud server and the tests don't run on the PC; dependencies are installed fresh.
const SERVER_LEFT_OUT = new Set(["cloud", "test", "node_modules", ".gaxia-rbx-tools-install.lock"]);
const START_WAIT_MS = 15_000;
const STOP_WAIT_MS = 10_000;
const POLL_MS = 250;

const SOURCE = fileURLToPath(new URL("..", import.meta.url));

/**
 * What an install does: `copy` lists the paths under `source` to copy, `target` is the
 * version's folder, `runValue` the command that starts it at sign-in.
 */
export function installPlan({ source, home, node, version }) {
  const server = readdirSync(join(source, "server")).filter((name) => !SERVER_LEFT_OUT.has(name)).map((name) => join("server", name));
  const target = join(home, INSTALL_DIR, version);
  return {
    copy: [...server, ...COPIED],
    target,
    runValue: `conhost.exe --headless "${node}" "${join(target, "companion", "main.mjs")}"`,
  };
}

/** A REG_SZ value of a `reg export` file (UTF-16 text), or null when it has none. */
export function exportedValue(text, name) {
  const start = `"${name}"="`;
  const line = text.split(/\r?\n/).find((l) => l.startsWith(start));
  if (line === undefined) return null;
  let value = "";
  for (let i = start.length; i < line.length; i++) {
    const c = line[i];
    if (c === "\"") return value;
    if (c === "\\") i++;
    value += line[i] ?? "";
  }
  throw new Error(`can't read the ${name} value`);
}

/**
 * The sign-in entry through reg.exe. Reading goes through `reg export`, which writes
 * UTF-16: `reg query` prints in the console's code page and loses Thai letters.
 */
export function runEntry(exec = (args) => execFileSync("reg", args, { stdio: "pipe", windowsHide: true })) {
  return {
    get() {
      const folder = mkdtempSync(join(tmpdir(), "gaxia-companion-reg-"));
      try {
        const file = join(folder, "run.reg");
        exec(["export", RUN_KEY, file, "/y"]);
        const text = readFileSync(file).toString("utf16le").replace(/^\uFEFF/, "");
        if (text.split(/\r?\n/).some((l) => l.startsWith(`"${RUN_NAME}"=`) && !l.startsWith(`"${RUN_NAME}"="`))) {
          throw new Error(`the ${RUN_NAME} value isn't text; remove it, then install again`);
        }
        return exportedValue(text, RUN_NAME);
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
    },
    set(value) {
      exec(["add", RUN_KEY, "/v", RUN_NAME, "/t", "REG_SZ", "/d", value, "/f"]);
    },
    remove() {
      try {
        exec(["delete", RUN_KEY, "/v", RUN_NAME, "/f"]);
      } catch {} // there was none
    },
  };
}

const sleeper = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The running copy's status, or null when none answers. */
async function readStatus(ask) {
  const line = await ask("status");
  if (line === null) return null;
  try { return JSON.parse(line); } catch { return null; }
}

/** Stops the running copy, if one answers, and waits until it is gone. */
async function stopRunning({ ask, now, sleep }) {
  if ((await ask("stop")) === null) return false;
  const deadline = now() + STOP_WAIT_MS;
  while ((await ask("status")) !== null) {
    if (now() >= deadline) throw new Error(`The running companion didn't stop within ${STOP_WAIT_MS / 1000} s.`);
    await sleep(POLL_MS);
  }
  return true;
}

/** `node launch.mjs server/server.mjs --install-only` in the new copy. */
function installDependencies(target, node) {
  const r = spawnSync(node, [join(target, "launch.mjs"), "server/server.mjs", "--install-only"], { stdio: "inherit", windowsHide: true });
  if (r.status !== 0) throw new Error(`Installing the server's dependencies failed (exit ${r.status ?? r.error?.message}).`);
}

/** Starts the copy as the sign-in entry does, in its own folder, so no other folder is held. */
function startCopy({ node, target }) {
  const child = spawn("conhost.exe", ["--headless", node, join(target, "companion", "main.mjs")], {
    cwd: target, detached: true, stdio: "ignore", windowsHide: true,
  });
  child.on("error", () => {}); // a copy that doesn't start doesn't answer: the wait says so
  child.unref();
}

const defaults = (options) => ({
  source: SOURCE,
  home: homedir(),
  node: process.execPath,
  version: JSON.parse(readFileSync(join(SOURCE, "server", "package.json"), "utf8")).version,
  entry: runEntry(),
  ask: (line) => askPipe(defaultPipeName(), line),
  install: installDependencies,
  start: startCopy,
  now: Date.now,
  sleep: sleeper,
  log: (line) => console.log(line),
  ...options,
});

/**
 * Copies, installs the dependencies, stops the running copy (first, when this version is
 * installed already), sets the sign-in entry and starts the new copy. Once it answers `status` the older version folders are removed;
 * when it doesn't within 15 s the old entry is put back and this throws.
 */
export async function install(options = {}) {
  const { source, home, node, version, entry, ask, install: installDeps, start, now, sleep, log } = defaults(options);
  const plan = installPlan({ source, home, node, version });
  const stop = async () => {
    if (await stopRunning({ ask, now, sleep })) log("stopped the running companion");
  };
  // The same version again: the running copy may be using these files, so it stops first.
  const again = existsSync(plan.target);
  if (again) await stop();
  for (const path of plan.copy) cpSync(join(source, path), join(plan.target, path), { recursive: true, force: true });
  log(`copied to ${plan.target}`);
  installDeps(plan.target, node);
  if (!again) await stop();
  const old = entry.get();
  entry.set(plan.runValue);
  start({ node, target: plan.target });
  const deadline = now() + START_WAIT_MS;
  for (;;) {
    const status = await readStatus(ask);
    if (status?.version === version) break;
    if (now() >= deadline) {
      if (old === null) entry.remove();
      else entry.set(old);
      throw new Error(`The companion didn't answer within ${START_WAIT_MS / 1000} s, so the start-at-sign-in entry is back as it was. Its log is %LOCALAPPDATA%\\Roblox-MCP\\companion.log.`);
    }
    await sleep(POLL_MS);
  }
  const root = join(home, INSTALL_DIR);
  for (const folder of readdirSync(root, { withFileTypes: true })) {
    if (!folder.isDirectory() || folder.name === version) continue;
    try {
      rmSync(join(root, folder.name), { recursive: true, force: true });
    } catch (e) {
      log(`couldn't remove ${join(root, folder.name)}: ${e.code ?? e.message}`);
    }
  }
  log(`installed ${version}: the companion runs now and starts at sign-in`);
}

/** Stops the running copy, unpairs this PC, removes the sign-in entry and the folders. */
export async function uninstall(options = {}) {
  const { home, entry, ask, now, sleep, log, unpair = () => createPairing({ settings: openSettings() }).unpair() } = defaults(options);
  if (await stopRunning({ ask, now, sleep })) log("stopped the running companion");
  try {
    log((await unpair()) ? "unpaired" : "unpaired here; the cloud didn't confirm");
  } catch (e) {
    log(`couldn't unpair (${e.code ?? e.message}): unpair this PC on the web`);
  }
  entry.remove();
  rmSync(join(home, INSTALL_DIR), { recursive: true, force: true });
  log("uninstalled");
}

async function main(command) {
  if (process.platform !== "win32") throw new Error("The companion installs on Windows only.");
  const { ask, entry, now, sleep, log } = defaults({});
  if (command === "install") return install();
  if (command === "uninstall") return uninstall();
  if (command === "stop") return log((await stopRunning({ ask, now, sleep })) ? "stopped" : "not running");
  if (command === "status") {
    const status = await readStatus(ask);
    log(status ? JSON.stringify(status) : "not running");
    return log(`starts at sign-in: ${entry.get() ?? "no"}`);
  }
  throw new Error("usage: node companion/install.mjs install|status|stop|uninstall");
}

if (isEntry(process.argv[1], import.meta.url)) {
  try {
    await main(process.argv[2]);
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
