/**
 * blender/lib/headless.mjs
 * Blender without a window, for a Blender command that arrives while no add-on polls.
 * The holder of the bridge port starts one (blender/lib/bridge.mjs decides when); it runs
 * blender/addon/headless_runner.py, which polls the bridge like the add-on in a window.
 * It ends when its stdin does: after idleMs without a command, when a window takes over,
 * when the holder closes, and by itself when the holder's process dies. Its scene is one
 * file (sceneFile), saved after each command that changed it and opened by the next one.
 */
import { spawn as nodeSpawn } from "node:child_process";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, win32 } from "node:path";
import { fileURLToPath } from "node:url";

const RUNNER = fileURLToPath(new URL("../addon/headless_runner.py", import.meta.url));
const ADDON = fileURLToPath(new URL("../addon/GaxiaRbxTools_Blender.py", import.meta.url));

/** How long a command waits for a Blender that is starting; its own time limit comes after. */
export const HEADLESS_START_MS = 60_000;

// All it gets of this process's environment: no token but the add-on's own.
const PASSED_ENV = ["PATH", "SystemRoot", "TEMP", "TMP", "LOCALAPPDATA", "USERPROFILE", "APPDATA", "BLENDER_WORKSPACE_DIR"];
const STDERR_TAIL_CHARS = 4096;
const REASON_CHARS = 300;
const RUNNER_SAYS = "Gaxia scene: "; // headless_runner.py's lines about the scene file, for the log only

function newerFirst(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (b[i] ?? 0) - (a[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** BLENDER_EXE when it exists, else the newest Blender in Program Files (Windows), else null. */
export function findBlender({ env = process.env, platform = process.platform, readdir = readdirSync, exists = existsSync } = {}) {
  if (env.BLENDER_EXE && exists(env.BLENDER_EXE)) return env.BLENDER_EXE;
  if (platform !== "win32" || !env.ProgramFiles) return null;
  const root = win32.join(env.ProgramFiles, "Blender Foundation");
  let folders;
  try { folders = readdir(root); } catch { return null; }
  return folders
    .map((name) => ({ name, version: /^Blender (\d+(?:\.\d+)*)$/.exec(name)?.[1].split(".").map(Number) }))
    .filter((f) => f.version)
    .sort((a, b) => newerFirst(a.version, b.version))
    .map((f) => win32.join(root, f.name, "blender.exe"))
    .find((exe) => exists(exe)) ?? null;
}

/** What starts `exe` without a window, with this copy's runner and add-on. */
export function headlessCommand({ exe }) {
  return { exe, args: ["--background", "--factory-startup", "--python", RUNNER, "--", "--addon", ADDON] };
}

/** headlessCommand for the Blender found; null without one, or with BLENDER_HEADLESS=off. */
export function headlessFromEnv({ env = process.env, platform, readdir, exists } = {}) {
  if ((env.BLENDER_HEADLESS || "").trim().toLowerCase() === "off") return null;
  const exe = findBlender({ env, platform, readdir, exists });
  return exe ? headlessCommand({ exe }) : null;
}

/** Where the windowless scene is kept: one file per bridge port. */
export function sceneFile({ env = process.env, port }) {
  const base = env.LOCALAPPDATA || join(homedir(), ".local", "share");
  return join(base, "Roblox-MCP", "blender", port === 8766 ? "windowless.blend" : `windowless-${port}.blend`);
}

/**
 * One windowless Blender at a time, started by ensure(). The bridge reports its polls
 * (polled) and the commands it gets (worked), and sets `onChange(gone)`, called when it
 * starts leaving, failed to start, or is gone: only then is `gone` set, to how it ended.
 * While `leaving` it must get no command: it is quitting and would lose it. An ensure()
 * meanwhile starts a new one once it is gone.
 */
export function createHeadless({
  command, port, addonToken = "", env = process.env, scene = sceneFile({ env, port }), spawn = nodeSpawn,
  startMs = HEADLESS_START_MS, idleMs = 30 * 60_000, retryAfterMs = 60_000, stopGraceMs = 10_000,
  log = console.error,
}) {
  let state = "stopped"; // "stopped" | "starting" | "running" | "failed"
  let error = null;
  let failedAt = 0;
  let current = null; // the process that runs: { child, gone, reason }
  let leaving = false; // it was told to end, or killed
  let again = false; // start a new one when it is gone
  let timer = null; // the start's limit, then the idle clock
  let killTimer = null;
  let killAt = 0;

  const headless = {
    onChange: () => {},
    get state() { return state; },
    get error() { return error; },
    get leaving() { return leaving; },
    ensure, polled, worked, stop,
  };

  function childEnv() {
    const passed = PASSED_ENV.filter((name) => env[name] !== undefined).map((name) => [name, env[name]]);
    return { ...Object.fromEntries(passed), BLENDER_MCP_PORT: String(port), ...(addonToken && { BLENDER_MCP_TOKEN: addonToken }) };
  }

  // Text for a result or the log: no token, not where the scene is kept and no home folder (as
  // they are, quoted with doubled backslashes, or with slashes; in any case, as Windows takes them).
  const home = env.USERPROFILE || homedir();
  const hidden = [addonToken, ...[dirname(scene), home].flatMap((dir) => [dir, JSON.stringify(dir).slice(1, -1), dir.replaceAll("\\", "/")])]
    .filter((h) => h.length > 1).map((h) => new RegExp(h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"));
  const hide = (text) => hidden.reduce((t, h) => t.replace(h, "***"), text);
  const said = (text) => hide(text).slice(0, REASON_CHARS).replace(/\.$/, ""); // no more than a line

  function failed(reason) {
    clearTimeout(timer);
    state = "failed";
    failedAt = Date.now();
    error = `Blender didn't start without a window within ${startMs / 1000} s (${hide(command.exe)}): ${said(reason)}. Open Blender with the Gaxia RBX Tools add-on on, or set BLENDER_EXE.`;
    log(`[blender-mcp] ${error}`);
    headless.onChange();
  }

  function launch() {
    state = "starting";
    error = null;
    let child;
    try {
      child = spawn(command.exe, [...command.args, "--scene", scene], { env: childEnv(), stdio: ["pipe", "ignore", "pipe"], windowsHide: true });
    } catch (e) { // Windows throws some failures that other systems report as "error"
      failed(e.message);
      return;
    }
    log(`[blender-mcp] starting Blender without a window (${command.exe})`);
    let stderr = "";
    let part = ""; // of a line that hasn't ended yet
    let spawnError = null;
    child.stderr?.setEncoding("utf8").on("data", (c) => {
      stderr = (stderr + c).slice(-STDERR_TAIL_CHARS);
      const lines = (part + c).split(/\r?\n/);
      part = lines.pop().slice(-STDERR_TAIL_CHARS);
      for (const line of lines) if (line.startsWith(RUNNER_SAYS)) log(`[blender-mcp] ${said(line)}`);
    });
    child.stdin?.on("error", () => {}); // it ended: "close" tells
    child.on("error", (e) => { spawnError = e.message; }); // "close" follows
    const lastLine = () => spawnError ?? stderr.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith(RUNNER_SAYS)).at(-1);
    const gone = new Promise((resolve) => {
      child.on("close", (code, signal) => {
        clearTimeout(killTimer);
        current = null;
        const wasLeaving = leaving;
        leaving = false;
        // The runner's mark of an open that didn't come back counts against the scene file.
        // One that we cut short doesn't, but one that took the whole start does.
        if (wasLeaving && state !== "failed") try { rmSync(scene.replace(/\.blend$/, ".opening"), { force: true }); } catch {}
        const ended = `it ended with code ${code ?? signal}`;
        const line = lastLine();
        const how = said(line ? `${ended}: ${line}` : ended);
        if (again) {
          again = false;
          headless.onChange(how);
          launch();
        } else if (!wasLeaving && state === "starting") {
          failed(line ?? ended);
        } else {
          clearTimeout(timer);
          if (state !== "failed") state = "stopped";
          log(`[blender-mcp] Blender without a window is gone${wasLeaving ? "" : ` (${how})`}`);
          headless.onChange(how);
        }
        resolve();
      });
    });
    current = { child, gone };
    timer = setTimeout(() => {
      leave(0);
      failed(lastLine() ?? "it never asked for a command");
    }, startMs);
  }

  // Ends the process: its stdin first, a kill after graceMs.
  function leave(graceMs) {
    const { child } = current;
    clearTimeout(timer);
    clearTimeout(killTimer);
    leaving = true;
    child.stdin?.end();
    killAt = Date.now() + graceMs;
    if (graceMs > 0) killTimer = setTimeout(() => child.kill("SIGKILL"), graceMs);
    else child.kill("SIGKILL");
  }

  /** Start one unless it runs, is starting, or failed to less than retryAfterMs ago. */
  function ensure() {
    if (state === "starting" || state === "running") return;
    if (state === "failed" && Date.now() - failedAt < retryAfterMs) return;
    if (!current) { launch(); return; }
    again = true;
    state = "starting";
    error = null;
  }

  function armIdle() {
    clearTimeout(timer);
    timer = setTimeout(() => stop(), idleMs);
  }

  function polled() {
    if (state !== "starting" || leaving) return;
    state = "running";
    armIdle();
  }

  function worked() {
    if (state === "running") armIdle();
  }

  /** Resolves when it is gone. `graceMs`: how long it may take to quit by itself; 0 kills it now. */
  function stop(graceMs = stopGraceMs) {
    again = false;
    if (state !== "failed") state = "stopped";
    if (!current) return Promise.resolve();
    const { gone } = current;
    if (!leaving) {
      leave(graceMs);
      headless.onChange();
    } else if (Date.now() + graceMs < killAt) {
      leave(graceMs); // the holder closes: no longer than it allows
    }
    return gone;
  }

  return headless;
}
