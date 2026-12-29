/**
 * companion/install.mjs
 * Installs the companion for this Windows user, so it starts at sign-in:
 *
 *   node companion/install.mjs install    copy, start at sign-in, start now
 *   node companion/install.mjs status     the running copy's status and the sign-in entry
 *   node companion/install.mjs stop       stop the running copy
 *   node companion/install.mjs uninstall  stop, unpair, remove the sign-in entry and the folders
 *   node companion/install.mjs allow-shell, deny-shell  let cloud sessions run commands here, or stop that
 *   node companion/install.mjs allow-folder <folder> [--except <name>]...  let them read and change files in it
 *   node companion/install.mjs remove-folder <folder>  stop that
 *
 * The copy goes to %USERPROFILE%\.gaxia-rbx-tools\<version>, and the sign-in entry is the
 * value GaxiaRbxCompanion under HKCU\Software\Microsoft\Windows\CurrentVersion\Run.
 * Run it in the user's own PowerShell: programs started by the Claude app can see a private
 * copy of the registry, so an entry written from there may never start anything.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { askPipe, defaultPipeName, isEntry } from "./main.mjs";
import { createPairing } from "./pairing.mjs";
import { createFolders } from "./folders.mjs";
import { openSettings } from "./settings.mjs";
import { SHELL_MARK } from "./shell.mjs";

const RUN_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const RUN_NAME = "GaxiaRbxCompanion";
const INSTALL_DIR = ".gaxia-rbx-tools";
const COPIED = ["companion", "luau-lsp", "launch.mjs"];
// Of server/ and blender/: the tests don't run on the PC, and dependencies are installed fresh
// (launch.mjs's install marker sits in node_modules, its lock beside it).
const LEFT_OUT = ["test", "node_modules", ".gaxia-rbx-tools-installed", ".gaxia-rbx-tools-install.lock"];
// Nor does the cloud server.
const LEFT_OUT_OF = { server: new Set(["cloud", ...LEFT_OUT]), blender: new Set(LEFT_OUT) };
const START_WAIT_MS = 15_000;
const STOP_WAIT_MS = 10_000;
const POLL_MS = 250;
const RENAME_TRIES = 10;
const RENAME_WAIT_MS = 200;
const KILL_WAIT_MS = 5_000;

const SOURCE = fileURLToPath(new URL("..", import.meta.url));

/**
 * What an install does: `copy` lists the paths under `source` to copy, `target` is the
 * version's folder, `runValue` the command that starts it at sign-in.
 */
export function installPlan({ source, home, node, version }) {
  const kept = Object.entries(LEFT_OUT_OF).flatMap(([dir, left]) =>
    readdirSync(join(source, dir)).filter((name) => !left.has(name)).map((name) => join(dir, name)));
  const target = join(home, INSTALL_DIR, version);
  return {
    copy: [...kept, ...COPIED],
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
        rmSync(folder, { recursive: true, force: true, maxRetries: RENAME_TRIES, retryDelay: RENAME_WAIT_MS });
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

/** Whether a process with this pid runs (EPERM: one of another user does). */
function processAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

/**
 * Stops the running copy, if one answers, and waits until it is gone: its pipe closes
 * first, and its process (the pid its status gives) exits after its children and broker.
 */
async function stopRunning({ ask, now, sleep, alive = processAlive }) {
  const pid = (await readStatus(ask))?.pid;
  if ((await ask("stop")) === null) return false;
  const deadline = now() + STOP_WAIT_MS;
  const stopped = async () => (await ask("status")) === null && !(Number.isSafeInteger(pid) && pid > 0 && alive(pid));
  while (!(await stopped())) {
    if (now() >= deadline) throw new Error(`The running companion didn't stop within ${STOP_WAIT_MS / 1000} s.`);
    await sleep(POLL_MS);
  }
  return true;
}

/** The servers whose dependencies an install puts in: children run them without launch.mjs. */
export const DEPENDENCY_ENTRIES = ["server/server.mjs", "blender/server.mjs"];

/** `node launch.mjs <entry> --install-only` in the new copy, for each entry; stops at the first that fails. */
function installDependencies(target, node) {
  for (const entry of DEPENDENCY_ENTRIES) {
    const r = spawnSync(node, [join(target, "launch.mjs"), entry, "--install-only"], { stdio: "inherit", windowsHide: true });
    if (r.status !== 0) throw new Error(`Installing ${entry}'s dependencies failed (exit ${r.status ?? r.error?.message}).`);
  }
}

/**
 * Runs a PowerShell script with `env` added to its environment; its output, trimmed.
 * Values go in by environment variable, so no path is ever quoted into a command line.
 */
function powershell(script, env, run = execFileSync) {
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  return String(run("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded], {
    env: { ...process.env, ...env }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
  })).trim();
}

const START_SCRIPT = [
  "$p = Start-Process -FilePath conhost.exe -ArgumentList $env:GAXIA_ARGS -WorkingDirectory $env:GAXIA_CWD -WindowStyle Hidden -PassThru",
  "[Console]::Out.Write(\"$($p.Id) $($p.StartTime.ToFileTimeUtc())\")",
].join("\n");
const START_TIME_SCRIPT = "[Console]::Out.Write((Get-Process -Id $env:GAXIA_PID -ErrorAction Stop).StartTime.ToFileTimeUtc())";
const EXIT_POLL_MS = 250;

/**
 * Starts a copy as the sign-in entry does: conhost started by Start-Process, as Explorer
 * starts the Run value (conhost started straight from Node exits without starting node).
 * It runs in its own folder (two above main.mjs), so it holds no other folder open.
 * Returns its process: `pid`, `startTime` (to tell it from a later process given the same
 * pid) and `exited`, which resolves once no process has that pid.
 */
export function startCopy({ node, script }, run = execFileSync) {
  const out = powershell(START_SCRIPT, { GAXIA_ARGS: `--headless "${node}" "${script}"`, GAXIA_CWD: dirname(dirname(script)) }, run);
  const [pid, startTime] = out.split(" ");
  const id = Number(pid);
  const exited = new Promise((resolve) => {
    const poll = () => {
      try {
        process.kill(id, 0);
        setTimeout(poll, EXIT_POLL_MS).unref();
      } catch (e) {
        if (e.code === "EPERM") setTimeout(poll, EXIT_POLL_MS).unref();
        else resolve();
      }
    };
    poll();
  });
  return { pid: id, startTime, exited };
}

/**
 * Ends a copy and its children (node under conhost), only while its pid still belongs to
 * it: the start time must match, or the pid went to another process and is left alone.
 */
export function killCopy({ pid, startTime }, run = execFileSync) {
  let now;
  try { now = powershell(START_TIME_SCRIPT, { GAXIA_PID: String(pid) }, run); } catch { return; } // gone
  if (!startTime || now !== startTime) return;
  run("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "pipe", windowsHide: true });
}

/** The node and main.mjs of a run value this installer wrote, or null. */
export function parseRunValue(value) {
  const m = /^conhost\.exe --headless "([^"]+)" "([^"]+)"$/.exec(value ?? "");
  return m ? { node: m[1], script: m[2] } : null;
}

/** Whether `path` is `folder` or inside it (without regard to case on Windows). */
function inside(path, folder) {
  const fold = (p) => (process.platform === "win32" ? resolve(p).toLowerCase() : resolve(p));
  const rel = relative(fold(folder), fold(path));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

const defaults = (options) => ({
  source: SOURCE,
  home: homedir(),
  node: process.execPath,
  version: JSON.parse(readFileSync(join(SOURCE, "server", "package.json"), "utf8")).version,
  entry: runEntry(),
  ask: (line, ...rest) => askPipe(defaultPipeName(), line, ...rest),
  install: installDependencies,
  start: startCopy,
  kill: killCopy,
  rename: renameSync,
  rm: (path) => rmSync(path, { recursive: true, force: true, maxRetries: RENAME_TRIES, retryDelay: RENAME_WAIT_MS }),
  now: Date.now,
  sleep: sleeper,
  alive: processAlive,
  log: (line) => console.log(line),
  ...options,
});

/**
 * Copies and installs the dependencies in a folder beside the target, stops the running
 * copy, moves the new folder in (the old one of the same version aside), sets the sign-in
 * entry and starts the new copy. Once it answers `status` the other version folders are
 * removed. A failure after the stop ends the new copy, puts the folder and the entry back,
 * and starts the copy that ran before again only once the new one is gone; the error says
 * what runs now.
 */
export async function install(options = {}) {
  const { source, home, node, version, entry, ask, install: installDeps, start, kill, rename, rm, now, sleep, log, alive } = defaults(options);
  const root = join(home, INSTALL_DIR);
  if (inside(source, root)) {
    throw new Error(`Run install from the plugin's folder, not from an installed copy (${source}). Nothing changed.`);
  }
  const plan = installPlan({ source, home, node, version });
  const old = entry.get(); // before anything stops: a registry it can't read changes nothing
  const wasRunning = (await readStatus(ask)) !== null;

  /** Waits up to 15 s for a copy whose status passes `ok`. */
  async function answers(ok) {
    const deadline = now() + START_WAIT_MS;
    for (;;) {
      const status = await readStatus(ask);
      if (status && ok(status)) return status;
      if (now() >= deadline) return null;
      await sleep(POLL_MS);
    }
  }

  /** rename, tried again while Windows still holds a file of a copy that just ended. */
  async function move(from, to) {
    for (let tries = 1; ; tries++) {
      try { return rename(from, to); } catch (e) {
        if (tries === RENAME_TRIES || !["EPERM", "EACCES", "EBUSY"].includes(e.code)) throw e;
        await sleep(RENAME_WAIT_MS);
      }
    }
  }

  /** A started process, with `ended` set once its `exited` resolves. */
  function watch(copy) {
    if (!copy?.pid) return null; // it never started
    const watched = { pid: copy.pid, startTime: copy.startTime, ended: false };
    copy.exited.then(() => { watched.ended = true; });
    return watched;
  }

  /** Whether `copy` (from watch) ends within `ms`. */
  async function endsWithin(copy, ms) {
    const deadline = now() + ms;
    for (;;) {
      if (copy.ended) return true;
      if (now() >= deadline) return false;
      await sleep(POLL_MS);
    }
  }

  /**
   * Ends the new copy: `stop` on the pipe, else taskkill. Whether it is gone. One that has
   * exited is left alone: Windows may have given its pid to another process by now.
   */
  async function endNew(copy) {
    if (!copy || copy.ended) return true;
    if ((await ask("stop")) !== null && (await endsWithin(copy, STOP_WAIT_MS))) return true;
    if (copy.ended) return true;
    try { kill(copy); } catch {} // it may have ended meanwhile: the wait tells
    return endsWithin(copy, KILL_WAIT_MS);
  }

  // The new copy is made beside the target: the running copy keeps its files until it stops.
  const staging = `${plan.target}.installing`;
  const previous = `${plan.target}.previous`;
  const failed = `${plan.target}.failed`;
  const keptPrevious = existsSync(plan.target) && existsSync(previous);
  const before = wasRunning ? parseRunValue(old) : null;
  try {
    // A crash between the two renames left the old copy aside: put it back first.
    if (!existsSync(plan.target) && existsSync(previous)) {
      await move(previous, plan.target);
      log(`put back ${plan.target}, left aside by an install that was cut short`);
    }
    // .previous is deleted only after an install that worked: one beside the target was left
    // by a failed install whose new copy couldn't be moved out, and is the old copy.
    if (keptPrevious) log(`keeping ${previous}, the old copy a failed install left aside`);
    rm(staging);
    try { rm(failed); } catch {} // a leftover of a failed install; the end of this one tries again
    for (const path of plan.copy) cpSync(join(source, path), join(staging, path), { recursive: true, force: true });
    installDeps(staging, node);
    if (await stopRunning({ ask, now, sleep, alive })) log("stopped the running companion");
  } catch (e) {
    try { rm(staging); } catch {}
    const still = wasRunning && (await readStatus(ask)) !== null ? " The companion that ran before still runs." : "";
    throw new Error(`${e.message} Nothing changed.${still}`);
  }

  let movedAside = keptPrevious; // .previous holds the old copy
  let movedIn = false;
  let entrySet = false;
  let started = null;
  try {
    if (keptPrevious) { // the target holds the failed copy of the last install
      rm(failed);
      await move(plan.target, failed);
      try { rm(failed); } catch {} // the rollback and the end of this install try again
    } else if (existsSync(plan.target)) {
      await move(plan.target, previous);
      movedAside = true;
    }
    await move(staging, plan.target);
    movedIn = true;
    entrySet = true; // a write that fails halfway is put back too
    entry.set(plan.runValue);
    started = watch(start({ node, script: join(plan.target, "companion", "main.mjs") }));
    if (!(await answers((status) => status.version === version))) {
      throw new Error(`The new companion didn't answer within ${START_WAIT_MS / 1000} s; its log is %LOCALAPPDATA%\\Roblox-MCP\\companion.log.`);
    }
  } catch (e) {
    const notes = [e.message];
    const newGone = await endNew(started);
    if (!newGone) notes.push(`The new copy (process ${started.pid}) couldn't be ended.`);

    // The failed new folder goes aside (deleting it can fail on a file still held), the
    // old one comes back in a step of its own, then the failed one is deleted.
    let targetFree = !existsSync(plan.target);
    if (movedIn) {
      try {
        rm(failed);
        await move(plan.target, failed);
        targetFree = true;
      } catch (f) {
        notes.push(`Couldn't move the new folder ${plan.target} aside (${f.code ?? f.message}).`);
      }
    }
    let oldBack = !movedAside;
    if (movedAside && targetFree) {
      try {
        await move(previous, plan.target);
        oldBack = true;
      } catch (f) {
        notes.push(`Couldn't move the old folder back (${f.code ?? f.message}).`);
      }
    }
    const getOldBack = `To get the old copy back: end the companion (node.exe in Task Manager), delete ${plan.target}, then rename ${previous} to ${plan.target} and sign out and in. Running install again keeps ${previous}.`;
    if (movedAside && !oldBack) notes.push(`The old copy is in ${previous}.`);
    for (const leftover of [failed, staging]) {
      try { rm(leftover); } catch (f) { notes.push(`${leftover} is left (${f.code ?? f.message}); the next install removes it.`); }
    }
    if (entrySet) {
      try {
        if (old === null) entry.remove();
        else entry.set(old);
        notes.push("The start-at-sign-in entry is back as it was.");
      } catch (f) {
        notes.push(`Couldn't put the start-at-sign-in entry back (${f.message}).`);
      }
    }

    if (!newGone) {
      notes.push(`The new copy may still be running, so ${before ? "the old one isn't started again" : "nothing else is started"}: end node.exe in Task Manager${movedAside && !oldBack ? `. ${getOldBack}` : ", then sign out and in (or run install again)."}`);
    } else if (movedAside && !oldBack) {
      notes.push(`The companion is not running now. ${getOldBack}`);
    } else if (before) {
      let runs = null;
      try {
        start(before);
        runs = await answers(() => true);
      } catch {}
      notes.push(runs
        ? `The companion that ran before (${runs.version}) runs again.`
        : "The companion that ran before was started again but doesn't answer, so it is not running now: see its log, then sign out and in (or run install again).");
    } else if (wasRunning || old !== null) {
      notes.push(`The companion is not running now: fix the problem above and run install again${old !== null ? ", or sign out and in to start the old one" : ""}.`);
    } else {
      notes.push("No companion ran before, and none runs now.");
    }
    throw new Error(notes.join(" "));
  }

  for (const folder of readdirSync(root, { withFileTypes: true })) {
    if (!folder.isDirectory() || folder.name === version) continue;
    try {
      rm(join(root, folder.name));
    } catch (e) {
      log(`couldn't remove ${join(root, folder.name)}: ${e.code ?? e.message}`);
    }
  }
  log(`installed ${version}: the companion runs now and starts at sign-in`);
}

/** Stops the running copy, unpairs this PC, removes the sign-in entry and the folders. */
export async function uninstall(options = {}) {
  const { home, entry, ask, rm, now, sleep, log, alive, unpair = () => createPairing({ settings: openSettings() }).unpair() } = defaults(options);
  if (await stopRunning({ ask, now, sleep, alive })) log("stopped the running companion");
  try {
    log((await unpair()) ? "unpaired" : "unpaired here, but the cloud didn't confirm: unpair this PC on the website too");
  } catch (e) {
    log(`couldn't unpair (${e.code ?? e.message}): unpair this PC on the website`);
  }
  entry.remove();
  rm(join(home, INSTALL_DIR));
  log("uninstalled; the logs stay in %LOCALAPPDATA%\\Roblox-MCP (shell.log has the commands of cloud sessions, files.log the files, file-backups the old text of those they changed)");
}

const SHELL_WARNING = `
Shell access lets cloud Claude sessions of the paired account run commands on this PC, without a question each time.
While it is on:
 - A command can do anything you can: read your files, keys and saved sign-ins and send them away; delete, publish, buy.
 - Whoever gets into that account, or into the cloud server, controls this PC's files.
 - A web page or file that Claude reads can trick it into running something harmful.
 - Turning it off later doesn't undo what was done.
Every command is written to %LOCALAPPDATA%\\Roblox-MCP\\shell.log. Turn it off with deny-shell.

การเปิด shell ให้ Claude บน cloud ของบัญชีที่จับคู่ไว้รันคำสั่งบนเครื่องนี้ได้โดยไม่ถามทีละครั้ง ระหว่างที่เปิดอยู่
 - คำสั่งทำได้ทุกอย่างที่คุณทำได้ เช่น อ่านไฟล์ key และข้อมูลล็อกอินแล้วส่งออกไป ลบไฟล์ เผยแพร่งาน หรือซื้อของ
 - ใครเข้าบัญชีนั้นหรือเซิร์ฟเวอร์ cloud ได้ ก็คุมไฟล์ในเครื่องนี้ได้
 - หน้าเว็บหรือไฟล์ที่ Claude อ่านอาจหลอกให้รันคำสั่งอันตราย
 - การปิดทีหลังไม่ย้อนสิ่งที่เกิดขึ้นไปแล้ว
`;

/** The person's typed answer; null when there is no real console to type in. */
export async function askPerson(question) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return null;
  const lines = createInterface({ input: process.stdin, output: process.stdout });
  try { return await lines.question(question); } finally { lines.close(); }
}

const LATE = ""; // it runs, but gave no answer in time
const parsed = (line) => { try { return JSON.parse(line) ?? {}; } catch { return {}; } };

/** Lets cloud sessions run commands, once the person at the PC typed yes. */
export async function allowShell(options = {}) {
  const { ask, log, person = askPerson } = { ...defaults(options), ...options };
  const status = await readStatus(ask);
  if (!status) throw new Error("The companion isn't running. Install or start it first. Shell access stays as it was.");
  if (status.shell === undefined) throw new Error("The running companion is too old for shell access. Run install first.");
  log(SHELL_WARNING);
  const typed = await person("Type yes to turn it on / พิมพ์ yes เพื่อเปิด: ");
  if (typed === null) throw new Error("allow-shell needs a person at a real console: open PowerShell and run it there. Nothing changed.");
  if (typed.trim().toLowerCase() !== "yes") return log("Nothing changed.");
  const { shell, error } = parsed(await ask("allow-shell"));
  if (shell !== "on") throw new Error(error ?? "The companion didn't confirm. Check with status.");
  log("shell access is on for this pairing");
}

/** Turns it off and ends what runs; with no companion running it changes the file itself. */
export async function denyShell(options = {}) {
  const { ask, log, settings = openSettings() } = { ...defaults(options), ...options };
  const line = await ask("deny-shell", 15_000, LATE);
  if (line === LATE) {
    settings.set({ shell: undefined });
    throw new Error("The companion doesn't answer. Shell access is off for new commands, but running ones may go on: restart the PC to end them.");
  }
  if (line === null) settings.set({ shell: undefined }); // none runs
  else {
    const { shell, error } = parsed(line);
    if (error === "unknown command") settings.set({ shell: undefined }); // one from before shell access
    else if (shell !== "off") throw new Error(error ?? "The companion didn't confirm. Check with status.");
  }
  log("shell access is off");
}

const FOLDER_WARNING = ({ path, except }) => `
Cloud Claude sessions of the paired account will be able to read and change the files in
  ${path}${except.length > 0 ? `\nbut not in\n  ${except.join("\n  ")}` : ""}
without a question each time. They can't delete, and the old text is kept before each change
(%LOCALAPPDATA%\\Roblox-MCP\\file-backups). Every file they open is written to files.log beside it.
 - Files with names like passwords or keys are refused, but a key inside an ordinary file is not noticed.
 - Code they change runs when you or a program run it.
 - While shell access is on, commands still reach the whole PC.
Stop it with remove-folder.

แชต Claude บน cloud ของบัญชีที่จับคู่ไว้จะอ่านและแก้ไฟล์ในโฟลเดอร์ข้างบนได้โดยไม่ถามทีละครั้ง
 - ลบไฟล์ไม่ได้ และเก็บสำเนาเดิมไว้ก่อนแก้ทุกครั้ง
 - ไฟล์ที่ชื่อเหมือนรหัสผ่านหรือ key ถูกกันไว้ แต่ key ที่อยู่ในไฟล์ธรรมดาจะไม่ถูกกัน
 - โค้ดที่ถูกแก้จะทำงานเมื่อคุณหรือโปรแกรมอื่นรันมัน
 - ถ้าเปิด shell อยู่ คำสั่ง shell ยังเข้าถึงได้ทั้งเครื่อง
`;

/** `args` of allow-folder: { folder, except }. */
export function folderArgs(args) {
  const rest = [...args];
  const except = [];
  let folder;
  while (rest.length > 0) {
    const arg = rest.shift();
    if (arg === "--except" && rest.length > 0) except.push(rest.shift());
    else if (folder === undefined && !arg.startsWith("--")) folder = arg;
    else throw new Error("usage: node companion/install.mjs allow-folder \"C:\\dev\\Roblox\" --except private");
  }
  if (folder === undefined) throw new Error("allow-folder needs a folder, such as \"C:\\dev\\Roblox\".");
  return { folder, except };
}

const listed = (folders) => (folders.length > 0
  ? `cloud sessions may use: ${folders.map((f) => `${f.path}${f.except.length > 0 ? ` (not ${f.except.join(", ")})` : ""}`).join("; ")}`
  : "cloud sessions may use no folder");

/** Lets cloud sessions use a folder, once the person at the PC typed yes. */
export async function allowFolder(args, options = {}) {
  const { ask, log, person = askPerson } = { ...defaults(options), ...options };
  const wanted = folderArgs(args);
  const status = await readStatus(ask);
  if (!status) throw new Error("The companion isn't running. Install or start it first. Nothing changed.");
  if (status.folders === undefined) throw new Error("The running companion is too old for this. Run install first.");
  const { would, error: refused } = parsed(await ask(`allow-folder ${JSON.stringify({ ...wanted, check: true })}`));
  if (!would) throw new Error(refused ?? "The companion didn't answer. Nothing changed.");
  log(FOLDER_WARNING(would));
  const typed = await person("Type yes to allow it / พิมพ์ yes เพื่ออนุญาต: ");
  if (typed === null) throw new Error("allow-folder needs a person at a real console: open PowerShell and run it there. Nothing changed.");
  if (typed.trim().toLowerCase() !== "yes") return log("Nothing changed.");
  const { folders, error } = parsed(await ask(`allow-folder ${JSON.stringify(wanted)}`));
  if (!folders) throw new Error(error ?? "The companion didn't confirm. Check with status.");
  log(listed(folders));
}

/** Takes a folder off the list; with no companion running it changes the file itself. */
export async function removeFolder(args, options = {}) {
  const { ask, log, settings = openSettings() } = { ...defaults(options), ...options };
  const { folder } = folderArgs(args);
  const line = await ask(`remove-folder ${JSON.stringify({ folder })}`);
  const { folders, error } = line === null ? { folders: createFolders({ settings }).remove(folder), error: "This folder isn't on the list." } : parsed(line);
  if (!folders) throw new Error(error ?? "The companion didn't confirm. Check with status.");
  log(listed(folders));
}

async function main(command, args) {
  // They stop the companion, which ends its commands: this one halfway, with the PC left offline.
  if (process.env[SHELL_MARK] && ["install", "stop", "uninstall", "allow-shell", "allow-folder"].includes(command)) {
    throw new Error(`${command} can't run from a cloud session's shell command: the person at the PC runs it in PowerShell. Nothing changed.`);
  }
  if (process.platform !== "win32") throw new Error("The companion installs on Windows only.");
  const { ask, entry, now, sleep, log } = defaults({});
  if (command === "install") return install();
  if (command === "uninstall") return uninstall();
  if (command === "stop") return log((await stopRunning({ ask, now, sleep })) ? "stopped" : "not running");
  if (command === "allow-shell") return allowShell();
  if (command === "deny-shell") return denyShell();
  if (command === "allow-folder") return allowFolder(args);
  if (command === "remove-folder") return removeFolder(args);
  if (command === "status") {
    const status = await readStatus(ask);
    log(status ? JSON.stringify(status) : "not running");
    return log(`starts at sign-in: ${entry.get() ?? "no"}`);
  }
  throw new Error("usage: node companion/install.mjs install|status|stop|uninstall|allow-shell|deny-shell|allow-folder|remove-folder");
}

if (isEntry(process.argv[1], import.meta.url)) {
  try {
    await main(process.argv[2], process.argv.slice(3));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
