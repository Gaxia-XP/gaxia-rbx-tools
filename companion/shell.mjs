/**
 * companion/shell.mjs
 * The `shell` tool of cloud sessions: PowerShell commands on this PC. The companion runs
 * them itself, so a command outlives the chat that started it, and one place counts them,
 * logs them and ends them (docs/superpowers/specs/2026-12-22-companion-shell-design.md).
 *
 * Off until allow-shell on this PC. The switch holds a hash of the device token it was
 * given for, so another pairing never finds it on.
 */
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { fileURLToPath } from "node:url";
import { SHELL_LIMITS, SHELL_TOOLS } from "../server/shell-tool.mjs";

const HOST = fileURLToPath(new URL("./shell-host.ps1", import.meta.url));
const FIRST_LINE_MAX = 2_000;
const PIPES_WAIT_MS = 2_000; // a program outside the job may hold them open
const TICK_MS = 1_000;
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

/** The companion's environment without our keys and tokens. */
export function commandEnv(env = process.env) {
  const kept = Object.entries(env).filter(([name]) => !/^(ROBLOX_OPEN_CLOUD_|ROBLOX_MCP_|BLENDER_MCP_)/i.test(name));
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

function startHost({ cwd }) {
  const exe = join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const args = ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", HOST, "-CompanionPid", String(process.pid)];
  return spawn(exe, args, { cwd, env: commandEnv(), windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
}

function isFolder(path) {
  try { return statSync(path).isDirectory(); } catch { return false; }
}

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
export function createShell({ settings, log, offHint = "", start = startHost, now = Date.now, limits = {}, platform = process.platform }) {
  const { waitMs, keptChars, keepMs, atOnce } = { ...SHELL_LIMITS, ...limits };
  const commands = new Map(); // id -> command, running or ended within the hour
  const running = () => [...commands.values()].filter((c) => c.running);
  const ending = new Set(); // forgotten, but their processes still end
  let closed = false;

  function saved() {
    try { return settings.get(); } catch { return {}; } // unreadable: off
  }
  const isOn = ({ token, shell } = saved()) => Boolean(token) && shell === shellGrant(token);

  const ticker = setInterval(tick, TICK_MS);
  ticker.unref();

  // The clock tells, not a timer: time asleep counts.
  function tick() {
    for (const c of commands.values()) {
      if (c.running && now() >= c.until) end(c, "time");
      else if (!c.running && now() - c.endedAt > keepMs) commands.delete(c.id);
    }
  }

  function end(c, why) {
    if (!c.running) return;
    c.endedBy ??= why;
    c.child.kill(); // its job ends what it started
  }

  function keep(c, text) {
    c.text += text;
    if (c.text.length > keptChars) {
      c.start += c.text.length - keptChars;
      c.text = c.text.slice(-keptChars);
    }
  }

  function begin({ command, cwd, seconds, session, client }) {
    const c = {
      id: randomUUID().slice(0, 8), command, cwd, session, startedAt: now(), until: now() + seconds * 1000,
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
      for (const flush of flushes) keep(c, flush());
      Object.assign(c, { running: false, exitCode: c.endedBy || c.failed ? null : code, endedAt: now(), seconds: Math.round((now() - c.startedAt) / 100) / 10 });
      ending.delete(c);
      try { log({ event: "end", id: c.id, exit_code: c.exitCode, ...(c.endedBy && { ended_by: ENDED_BY[c.endedBy] }), ...(c.failed && { failed: c.failed }), seconds: c.seconds }); } catch {}
      over();
    };
    let hello = ""; // the host's first line, null once it is read
    const flushes = [];
    const reader = (stream, first) => {
      const decoder = new StringDecoder("utf8");
      stream.on("data", (chunk) => {
        let text = decoder.write(chunk);
        if (first && hello !== null) {
          hello += text;
          const line = hello.indexOf("\n");
          if (line < 0 && hello.length < FIRST_LINE_MAX) return;
          const said = hello.slice(0, line < 0 ? undefined : line).trim();
          text = line < 0 ? "" : hello.slice(line + 1);
          hello = null;
          if (said === "elevated") c.failed = "ELEVATED";
          else if (said !== "ready") c.failed = said.replace(/^failed: /, "").slice(0, 300);
          if (c.failed) end(c, null);
        }
        keep(c, text);
      });
      stream.on("error", () => {});
      flushes.push(() => decoder.end());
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
    if (c.failed) throw new Refusal("SHELL_FAILED", `The command didn't run: ${c.failed}.`);
    const first = Math.min(Math.max(from, c.start), c.start + c.text.length);
    return {
      id: c.id, running: c.running,
      ...(!c.running && { exit_code: c.exitCode }), ...(c.endedBy && { ended_by: ENDED_BY[c.endedBy] }),
      seconds: c.seconds ?? Math.round((now() - c.startedAt) / 100) / 10,
      ...(first > from && { lost_before: first }),
      output: cut(c.text.slice(first - c.start), first), next: c.start + c.text.length,
    };
  }

  async function run(args, { session, client }) {
    const { command, cwd = homedir(), timeout_s: seconds = SHELL_LIMITS.defaultSeconds } = args;
    if (typeof command !== "string" || !command.trim()) throw new Refusal("BAD_ARGUMENT", "run needs `command`.");
    if (command.length > SHELL_LIMITS.commandChars) throw new Refusal("BAD_ARGUMENT", `\`command\` is ${SHELL_LIMITS.commandChars} characters at most.`);
    if (typeof cwd !== "string" || !isAbsolute(cwd) || !isFolder(cwd)) throw new Refusal("BAD_ARGUMENT", "`cwd` must be the full path of a folder that exists on the PC.");
    if (!Number.isFinite(seconds) || seconds < 1 || seconds > SHELL_LIMITS.maxSeconds) throw new Refusal("BAD_ARGUMENT", `\`timeout_s\` is 1 to ${SHELL_LIMITS.maxSeconds}.`);
    if (running().length + ending.size >= atOnce) {
      throw new Refusal("SHELL_BUSY", `This PC already runs ${atOnce} commands (${running().map((c) => c.id).join(", ")}). Wait for one or stop it.`);
    }
    const c = begin({ command, cwd, seconds, session, client });
    let timer;
    await Promise.race([c.done, new Promise((resolve) => { timer = setTimeout(resolve, waitMs); })]);
    clearTimeout(timer);
    if (!commands.has(c.id)) throw off(); // turned off meanwhile: its output is deleted
    return report(c);
  }

  function find(id) {
    const c = typeof id === "string" ? commands.get(id) : undefined;
    if (!c) throw new Refusal("NOT_FOUND", "No command with this `id` runs or ended within the last hour. `output` without an id lists them.");
    return c;
  }

  function output({ id, from = 0 }) {
    if (id === undefined) {
      return { commands: [...commands.values()].map((c) => ({
        id: c.id, command: c.command.slice(0, 200), cwd: c.cwd, running: c.running,
        started: new Date(c.startedAt).toISOString(), ...(!c.running && { exit_code: c.exitCode }), ...(c.endedBy && { ended_by: ENDED_BY[c.endedBy] }),
      })) };
    }
    if (!Number.isSafeInteger(from) || from < 0) throw new Refusal("BAD_ARGUMENT", "`from` is a position that an earlier answer gave as `next`.");
    return report(find(id), from);
  }

  async function stopOne({ id }) {
    const c = find(id);
    end(c, "stop");
    await c.done;
    return report(c);
  }

  const off = () => new Refusal("SHELL_OFF", `Shell access is off on this PC. Only the person at the PC can turn it on.${offHint}`);

  /** One tools/call, as an MCP result. Never throws. */
  async function call(params, caller) {
    const settled = saved();
    const pc = settled.device || undefined;
    const answer = (body, isError) => ({ content: [{ type: "text", text: JSON.stringify({ ...body, pc }) }], ...(isError && { isError }) });
    try {
      if (closed || !isOn(settled)) throw off();
      if (platform !== "win32") throw new Refusal("SHELL_OFF", "Shell access works on Windows only.");
      const args = params?.arguments ?? {};
      if (args.action === "run") return answer(await run(args, caller));
      if (args.action === "output") return answer(output(args));
      if (args.action === "stop") return answer(await stopOne(args));
      throw new Refusal("ACTION_UNKNOWN", "This is not a known action.");
    } catch (e) {
      if (!(e instanceof Refusal)) return answer({ error: "The shell tool failed on the PC.", code: "SHELL_FAILED" }, true);
      return answer({ error: e.message, code: e.code }, true);
    }
  }

  /** End every running command; resolves when they are gone. `forget`: delete the kept output too. */
  function endAll(why, { forget = false } = {}) {
    const live = running();
    for (const c of live) end(c, why);
    if (forget) {
      for (const c of live) ending.add(c);
      commands.clear();
    }
    return Promise.all(live.map((c) => c.done));
  }

  return {
    isOn: () => isOn(),
    count: () => running().length + ending.size,
    endAll,

    /** Turn it on for the pairing of now. Returns whether there is one. */
    allow() {
      const { token } = settings.get();
      if (token) settings.set({ shell: shellGrant(token) });
      return Boolean(token);
    },
    deny() {
      const gone = endAll("off", { forget: true }); // before the write, which may fail
      settings.set({ shell: undefined });
      return gone;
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
          queueMicrotask(() => {
            if (method === "initialize") say(id, { result: { protocolVersion: String(params?.protocolVersion), capabilities: { tools: {} }, serverInfo: { name: "gaxia-shell", version: "1" } } });
            else if (method === "ping") say(id, { result: {} });
            else if (method === "tools/list") say(id, { result: { tools: SHELL_TOOLS } });
            else say(id, { error: { code: -32601, message: "Method not found" } });
          });
        },
        async stop() { gone = true; },
      };
    },
  };
}
