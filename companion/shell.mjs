/**
 * companion/shell.mjs
 * The `shell` tool of cloud sessions: PowerShell commands on this PC. The companion runs
 * them itself, so a command outlives the chat that started it, and one place counts them,
 * logs them and ends them (docs/superpowers/specs/2026-12-22-companion-shell-design.md).
 *
 * Off until allow-shell on this PC. The switch holds a hash of the device token it was
 * given for, so another pairing never finds it on.
 */
import { execFile, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve as fullPath } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { fileURLToPath } from "node:url";
import { SHELL_LIMITS, SHELL_TOOLS } from "../server/shell-tool.mjs";
import { steadyClock } from "./clock.mjs";

const HOST = fileURLToPath(new URL("./shell-host.ps1", import.meta.url));
const PICTURE = fileURLToPath(new URL("./shell-picture.ps1", import.meta.url));
const FIRST_LINE_MAX = 2_000;
const PIPES_WAIT_MS = 2_000; // a program outside the job may hold them open
const TICK_MS = 1_000;
const MINUS_ONE = 0xffffffff;
const MINUS_ONE_NOTE = "exit_code is -1. A program gets that too when Select-Object -First or -Index ends it early: tell from the output whether it failed.";
const SAVE_AGAIN_MS = 10_000;
const LIST_TEXT = 200; // of a command and of its folder, in the list of commands
const PATH_MAX = 1_000;
const LOG_HALF_BYTES = 5 * 1024 * 1024; // of the log and of the older half beside it

/** Set for every command, so that install.mjs knows it was started by one. */
export const SHELL_MARK = "GAXIA_SHELL_COMMAND";

/** What allow-shell saves for the pairing that has this device token. */
export const shellGrant = (token) => createHash("sha256").update(`shell:${token}`).digest("hex");

const ENDED_BY = {
  stop: "stopped by a stop call",
  time: "its time limit",
  cloud: "the PC had no contact with the cloud for 2 minutes",
  off: "shell access was turned off",
  companion: "the companion stopped",
};

class Refusal extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** The companion's environment without this program's own keys and tokens. */
export function commandEnv(env = process.env) {
  const kept = Object.entries(env).filter(([name]) => !/^(ROBLOX_OPEN_CLOUD_|ROBLOX_MCP_|BLENDER_MCP_|LUAU_CODE_SEARCH_)/i.test(name));
  return { ...Object.fromEntries(kept), PYTHONIOENCODING: "utf-8", [SHELL_MARK]: "1" };
}

/** Appends one JSON line to `file`, which keeps its newest 5 to 10 MB. Throws when it can't write. */
export function shellLog(file) {
  return (entry) => {
    mkdirSync(dirname(file), { recursive: true });
    let size = 0;
    try { size = statSync(file).size; } catch {} // no log yet
    if (size > LOG_HALF_BYTES) {
      try { renameSync(file, `${file}.old`); } catch {} // held open by a viewer: cut the next time
    }
    appendFileSync(file, `${JSON.stringify({ time: new Date().toISOString(), ...entry })}\n`);
  };
}

const WINDOWS = process.env.SystemRoot || "C:\\Windows";
const POWERSHELL = join(WINDOWS, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const FILE_ARGS = ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"];

function startHost({ cwd }) {
  const args = [...FILE_ARGS, HOST, "-CompanionPid", String(process.pid), "-Folder", cwd];
  // The host goes to `cwd` itself: a network folder that doesn't answer would hold up this whole program.
  return spawn(POWERSHELL, args, { cwd: WINDOWS, env: commandEnv(), windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
}

/** What shell-picture.ps1 says of the file: its facts and the picture in base64, or { problem }. */
function readPicture(path, signal) {
  const { pictureBytes, pictureSide, pictureFileBytes, pictureMs } = SHELL_LIMITS;
  const args = [...FILE_ARGS, PICTURE, "-Path", path, "-MaxBytes", pictureBytes, "-MaxSide", pictureSide, "-MaxFileBytes", pictureFileBytes].map(String);
  return new Promise((resolve, reject) => {
    execFile(POWERSHELL, args, { cwd: WINDOWS, env: commandEnv(), windowsHide: true, timeout: pictureMs, maxBuffer: 16 * 1024 * 1024, signal }, (e, stdout) => {
      if (e) return reject(e);
      const [facts, data] = stdout.split(/\r?\n/);
      try { resolve({ ...JSON.parse(facts), data }); } catch (error) { reject(error); }
    });
  });
}

const PICTURE_PROBLEMS = {
  elevated: ["ELEVATED", "The companion on this PC runs with administrator rights, so it reads no picture. Start it without them."],
  missing: ["NOT_FOUND", "No file is at `path` on the PC, or this Windows user can't read it."],
  "too big": ["PICTURE_TOO_BIG", `The file is too big to show: ${SHELL_LIMITS.pictureFileBytes / 1024 / 1024} MB at most, a WebP ${SHELL_LIMITS.pictureBytes / 1024 / 1024} MB. Make a smaller copy with a command and show that.`],
  "not a picture": ["NOT_A_PICTURE", "The file at `path` isn't a picture that can be shown: PNG, JPEG, GIF, WebP or BMP."],
};

/** Without the half characters that a cut may leave: some JSON readers refuse them. */
const whole = (text) => text.toWellFormed();

/** The text of `text` in one answer: its start and its end when it is too long. */
function cut(text, start) {
  const max = SHELL_LIMITS.answerChars;
  if (text.length <= max) return text;
  const half = max / 2;
  return `${text.slice(0, half)}\n[... ${text.length - max} characters left out; read them with from=${start + half} ...]\n${text.slice(-half)}`;
}

/**
 * `settings` is the companion's; `log(entry)` writes one line of the shell log or throws.
 * `offHint` ends the refusal while shell access is off. The rest is for tests.
 */
export function createShell({ settings, log, offHint = "", start = startHost, read = readPicture, now = Date.now, limits = {}, platform = process.platform }) {
  const { waitMs, keptChars, keepMs, atOnce, keptCommands, keptTotalChars } = { ...SHELL_LIMITS, ...limits };
  const commands = new Map(); // id -> command, running or ended within the hour
  const running = () => [...commands.values()].filter((c) => c.running);
  const ending = new Set(); // forgotten, but their processes still end
  const pictures = new Set(); // being read: what stops each
  const clock = steadyClock(now);
  let closed = false;
  let blocked = false; // turned off in this run, also when that can't be saved
  let savedAt = 0; // the last try to save that
  let listSince = now(); // nothing older is in `commands`, whether or not it ran

  function saved() {
    try { return settings.get(); } catch { return {}; } // unreadable: off
  }
  const isOn = ({ token, shell } = saved()) => !blocked && Boolean(token) && shell === shellGrant(token);

  const ticker = setInterval(tick, TICK_MS);
  ticker.unref();

  // The clock tells, not a timer: time asleep counts.
  function tick() {
    const at = clock();
    if (blocked && at - savedAt > SAVE_AGAIN_MS) {
      savedAt = at;
      if (saved().shell !== undefined) try { settings.set({ shell: undefined }); } catch {} // tried again
    }
    for (const c of commands.values()) {
      if (c.running && at >= c.until) end(c, "time");
      else if (!c.running && at - c.endedAt > keepMs) forget(c);
    }
  }

  function forget(c) {
    commands.delete(c.id);
    listSince = Math.max(listSince, c.startedAt + 1);
  }

  /** The running commands, then those that ended, newest first. */
  function newestFirst() {
    const ended = [...commands.values()].filter((c) => !c.running).sort((a, b) => b.endedAt - a.endedAt);
    return [...running().reverse(), ...ended];
  }

  /** Forget the oldest ended commands once there are too many, or too much output. */
  function prune() {
    let count = 0;
    let chars = 0;
    for (const c of newestFirst()) {
      if (c.running) continue;
      count++;
      chars += c.text.length;
      if (count > keptCommands || chars > keptTotalChars) forget(c);
    }
  }

  function end(c, why) {
    if (!c.running) return;
    c.endedBy ??= why;
    c.child.kill(); // its job ends what it started
  }

  function keep(c, text) {
    c.text += text;
    if (c.text.length > 2 * keptChars) trim(c); // not for each chunk: it copies all that is kept
  }

  function trim(c) {
    const extra = c.text.length - keptChars;
    if (extra <= 0) return;
    c.start += extra;
    c.text = c.text.slice(extra);
  }

  const secondsOf = (c) => Math.round((clock() - c.began) / 100) / 10;

  function begin({ command, cwd, seconds, session, client }) {
    const c = {
      id: randomUUID().slice(0, 8), command, cwd, session, startedAt: now(), began: clock(), until: clock() + seconds * 1000,
      running: true, text: "", start: 0, exitCode: null, endedBy: null, failed: null, endedAt: null, seconds: null,
    };
    try {
      log({ event: "start", id: c.id, session, client, cwd, command });
    } catch (e) {
      throw new Refusal("LOG_FAILED", `The PC's shell log can't be written (${e.code ?? "error"}), so the command didn't run.`);
    }
    let over;
    c.done = new Promise((resolve) => { over = resolve; });
    const finish = (code) => {
      if (!c.running) return;
      if (hello !== null && !c.endedBy) c.failed ??= "PowerShell ended before it could run the command";
      for (const flush of flushes) flush();
      trim(c);
      Object.assign(c, { running: false, exitCode: c.endedBy || c.failed ? null : code, endedAt: clock(), seconds: secondsOf(c) });
      ending.delete(c);
      prune();
      try { log({ event: "end", id: c.id, exit_code: c.exitCode, ...(c.endedBy && { ended_by: ENDED_BY[c.endedBy] }), ...(c.failed && { failed: c.failed }), seconds: c.seconds }); } catch {}
      over();
    };
    let hello = ""; // the host's first line, null once it is read
    const flushes = [];
    const reader = (stream, first) => {
      const decoder = new StringDecoder("utf8");
      stream.on("data", (chunk) => {
        // One chunk a turn: a program that writes without end must not keep `stop` and the limits waiting.
        stream.pause();
        setImmediate(() => stream.resume());
        let text = decoder.write(chunk);
        if (first && hello !== null) {
          hello += text;
          const line = hello.indexOf("\n");
          if (line < 0 && hello.length < FIRST_LINE_MAX) return;
          const said = hello.slice(0, line < 0 ? undefined : line).trim();
          text = line < 0 ? "" : hello.slice(line + 1);
          hello = null;
          if (said === "elevated") c.failed = "ELEVATED";
          else if (said === "no folder") c.failed = "NO_FOLDER";
          else if (said !== "ready") c.failed = said.replace(/^failed: /, "").slice(0, 300);
          if (c.failed) end(c, null);
        }
        keep(c, text);
      });
      stream.on("error", () => {});
      flushes.push(() => {
        keep(c, decoder.end());
        stream.destroy(); // a program outside the job may still write to it
      });
    };
    try { c.child = start({ cwd }); } catch (e) {
      c.child = null;
      c.failed = `PowerShell didn't start (${e.code ?? e.message})`;
      finish(null);
      commands.set(c.id, c);
      return c;
    }
    reader(c.child.stdout, true);
    reader(c.child.stderr, false);
    c.child.stdin.on("error", () => {}); // it ended: "close" tells
    c.child.on("error", (e) => {
      c.failed ??= `PowerShell didn't start (${e.code ?? e.message})`;
      if (c.child.pid === undefined) finish(null);
    });
    c.child.on("exit", (code) => setTimeout(() => finish(code), PIPES_WAIT_MS).unref());
    c.child.on("close", (code) => finish(code));
    c.child.stdin.end(command, "utf8");
    commands.set(c.id, c);
    return c;
  }

  // ── the actions ──

  function report(c, from = 0) {
    if (c.failed === "ELEVATED") throw new Refusal("ELEVATED", "The companion on this PC runs with administrator rights, so it runs no command. Start it without them.");
    if (c.failed === "NO_FOLDER") throw new Refusal("BAD_ARGUMENT", "The command didn't run: `cwd` must be a folder that exists on the PC.");
    if (c.failed) throw new Refusal("SHELL_FAILED", `The command didn't run: ${c.failed}.`);
    const first = Math.min(Math.max(from, c.start), c.start + c.text.length);
    return {
      id: c.id, running: c.running,
      ...(!c.running && { exit_code: c.exitCode }), ...(c.exitCode === MINUS_ONE && { note: MINUS_ONE_NOTE }), ...(c.endedBy && { ended_by: ENDED_BY[c.endedBy] }),
      seconds: c.seconds ?? secondsOf(c),
      ...(first > from && { lost_before: first }),
      output: whole(cut(c.text.slice(first - c.start), first)), next: c.start + c.text.length,
    };
  }

  async function run(args, { session, client }) {
    const { command, cwd: folder = homedir(), timeout_s: seconds = SHELL_LIMITS.defaultSeconds } = args;
    if (typeof command !== "string" || !command.trim()) throw new Refusal("BAD_ARGUMENT", "run needs `command`.");
    if (command.length > SHELL_LIMITS.commandChars) throw new Refusal("BAD_ARGUMENT", `\`command\` is ${SHELL_LIMITS.commandChars} characters at most.`);
    if (typeof folder !== "string" || !isAbsolute(folder) || folder.length > PATH_MAX) throw new Refusal("BAD_ARGUMENT", "`cwd` must be the full path of a folder on the PC.");
    const cwd = fullPath(folder);
    if (!Number.isFinite(seconds) || seconds < 1 || seconds > SHELL_LIMITS.maxSeconds) throw new Refusal("BAD_ARGUMENT", `\`timeout_s\` is 1 to ${SHELL_LIMITS.maxSeconds}.`);
    if (running().length + ending.size >= atOnce) {
      throw new Refusal("SHELL_BUSY", `This PC already runs ${atOnce} commands (${running().map((c) => c.id).join(", ")}). Wait for one or stop it.`);
    }
    const c = begin({ command, cwd, seconds, session, client });
    let timer;
    await Promise.race([c.done, new Promise((resolve) => { timer = setTimeout(resolve, waitMs); })]);
    clearTimeout(timer);
    return reportEnded(c);
  }

  /** The answer after a wait: access may have been turned off meanwhile, and its output deleted. */
  function reportEnded(c) {
    if (commands.has(c.id)) return report(c);
    throw new Refusal("OUTCOME_UNKNOWN", "Shell access was turned off while this command ran. It was ended partway and may have changed things; its output is deleted.");
  }

  function find(id) {
    const c = typeof id === "string" ? commands.get(id) : undefined;
    if (!c) throw new Refusal("NOT_FOUND", "No command with this `id` runs, and none that ended is still kept. `output` without an id lists them.");
    return c;
  }

  function output({ id, from = 0 }) {
    if (id === undefined) {
      const all = newestFirst();
      const listed = [];
      let room = SHELL_LIMITS.answerChars;
      for (const c of all) {
        const row = {
          id: c.id, command: whole(c.command.slice(0, LIST_TEXT)), cwd: whole(c.cwd.slice(0, LIST_TEXT)), running: c.running,
          started: new Date(c.startedAt).toISOString(), ...(!c.running && { exit_code: c.exitCode }), ...(c.endedBy && { ended_by: ENDED_BY[c.endedBy] }),
          ...(c.failed && { failed: true }),
        };
        room -= JSON.stringify(row).length;
        if (room < 0) break;
        listed.push(row);
      }
      return { since: new Date(listSince).toISOString(), commands: listed, ...(listed.length < all.length && { older_not_listed: all.length - listed.length }) };
    }
    if (!Number.isSafeInteger(from) || from < 0) throw new Refusal("BAD_ARGUMENT", "`from` is a position that an earlier answer gave as `next`.");
    return report(find(id), from);
  }

  async function stopOne({ id }) {
    const c = find(id);
    end(c, "stop");
    await c.done;
    return reportEnded(c);
  }

  async function picture({ path }, { session, client }) {
    if (typeof path !== "string" || !isAbsolute(path) || path.length > PATH_MAX) throw new Refusal("BAD_ARGUMENT", "picture needs `path`, the full path of a file on the PC.");
    if (pictures.size >= atOnce) throw new Refusal("SHELL_BUSY", `This PC already reads ${atOnce} pictures. Try again in a moment.`);
    const file = fullPath(path);
    try {
      log({ event: "picture", session, client, path: file });
    } catch (e) {
      throw new Refusal("LOG_FAILED", `The PC's shell log can't be written (${e.code ?? "error"}), so the picture wasn't read.`);
    }
    const stopper = new AbortController();
    pictures.add(stopper);
    let found;
    try { found = await read(file, stopper.signal); } catch {
      if (!stopper.signal.aborted) throw new Refusal("SHELL_FAILED", "The picture couldn't be read.");
    } finally { pictures.delete(stopper); }
    if (stopper.signal.aborted) throw refusedOff();
    const { problem, data, type, smaller, shown_width, shown_height, ...facts } = found;
    if (problem) throw new Refusal(...PICTURE_PROBLEMS[problem]);
    return {
      info: { path: file, ...facts, ...(smaller && { note: `This is a smaller JPEG copy, ${shown_width}x${shown_height}. The file is as it was.` }) },
      block: { type: "image", data, mimeType: type },
    };
  }

  const refusedOff = () => new Refusal("SHELL_OFF", `Shell access is off on this PC. Only the person at the PC can turn it on.${offHint}`);

  /** One tools/call, as an MCP result. Never throws. */
  async function call(params, caller) {
    const settled = saved();
    const pc = settled.device || undefined;
    const answer = (body, isError) => ({ content: [{ type: "text", text: JSON.stringify({ ...body, pc }) }], ...(isError && { isError }) });
    try {
      if (closed || !isOn(settled)) throw refusedOff();
      if (platform !== "win32") throw new Refusal("SHELL_OFF", "Shell access works on Windows only.");
      const args = params?.arguments ?? {};
      if (args.action === "run") return answer(await run(args, caller));
      if (args.action === "output") return answer(output(args));
      if (args.action === "stop") return answer(await stopOne(args));
      if (args.action === "picture") {
        const { info, block } = await picture(args, caller);
        const said = answer(info);
        return { ...said, content: [...said.content, block] };
      }
      throw new Refusal("ACTION_UNKNOWN", "This is not a known action.");
    } catch (e) {
      if (!(e instanceof Refusal)) return answer({ error: "The shell tool failed on the PC.", code: "SHELL_FAILED" }, true);
      return answer({ error: e.message, code: e.code }, true);
    }
  }

  /** What the other requests get. The cloud may send anything, so nothing of `params` is trusted. */
  function answerTo(method, params) {
    if (method === "initialize") {
      const asked = params?.protocolVersion;
      return { result: { protocolVersion: typeof asked === "string" ? asked : "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "gaxia-shell", version: "1" } } };
    }
    if (method === "ping") return { result: {} };
    if (method === "tools/list") return { result: { tools: SHELL_TOOLS } };
    return { error: { code: -32601, message: "Method not found" } };
  }

  /** End every running command; resolves when they are gone. `forget`: delete the kept output too. */
  function endAll(why, { forget = false } = {}) {
    const live = running();
    for (const c of live) end(c, why);
    if (forget) {
      for (const p of pictures) p.abort();
      for (const c of live) ending.add(c);
      commands.clear();
      listSince = now();
    }
    return Promise.all(live.map((c) => c.done));
  }

  function off() {
    blocked = true;
    endAll("off", { forget: true });
  }

  return {
    isOn: () => isOn(),
    count: () => running().length + ending.size,
    endAll,

    /** Turn it on for the pairing of now. Returns whether there is one. */
    allow() {
      const { token } = settings.get();
      if (!token) return false;
      settings.set({ shell: shellGrant(token) });
      blocked = false;
      return true;
    },

    /** Off at once, whatever becomes of the settings: only allow() turns it on again. */
    off,
    deny() {
      off();
      settings.set({ shell: undefined });
    },

    async close() {
      closed = true;
      clearInterval(ticker);
      await endAll("companion", { forget: true });
    },

    /** One channel of the link, in the place of a child process (child.mjs startChild). */
    open({ session, identity, client, onMessage }) {
      let gone = false;
      const say = (id, body) => { if (!gone) onMessage({ jsonrpc: "2.0", id, ...body }); };
      const caller = { session: (identity ?? session).slice(0, 80), client: typeof client === "string" ? client.slice(0, 80) : undefined };
      return {
        send({ id, method, params }) {
          if (id === undefined || method === undefined) return; // a cancelled run keeps running: `output` finds it
          if (method === "tools/call") return void call(params, caller).then((result) => say(id, { result }));
          const body = answerTo(method, params);
          queueMicrotask(() => say(id, body));
        },
        async stop() { gone = true; },
      };
    },
  };
}
