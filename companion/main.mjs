/**
 * companion/main.mjs
 * The companion program. One copy runs per Windows user: the first takes a named pipe,
 * and a copy that finds it taken logs one line and exits before it touches anything.
 * The one that runs keeps the local broker up (holdBroker) and, when given a port, the
 * Blender bridge (holdBridge); it reports its state to the
 * broker every 2 s and takes the island's requests from the answer (pair, cancel,
 * unpair), and runs the link to the cloud while it is paired.
 *
 * The pipe answers lines: "status" gets one line of JSON, "allow-shell" and "deny-shell"
 * switch the shell tool (shell.mjs) and say so in JSON, "allow-folder" and "remove-folder"
 * with JSON behind them change the folders of cloud sessions (folders.mjs), "stop" gets "ok" and ends the program. The device token is in no report, log line or pipe answer; the log has no
 * pairing code either. Run as `node companion/main.mjs`.
 */
import { createHash } from "node:crypto";
import { appendFileSync, closeSync, mkdirSync, openSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir, userInfo } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { holdBroker, loadOrMintMachineToken, loadOrMintSessionId } from "../server/lib/broker/broker-client.mjs";
import { importCredsEnv } from "../server/lib/assets/open-cloud.mjs";
import { holdBridge } from "../blender/lib/bridge.mjs";
import { createHeadless, headlessFromEnv } from "../blender/lib/headless.mjs";
import { cloudSessionId, startChild } from "./child.mjs";
import { createLink } from "./link.mjs";
import { createPairing } from "./pairing.mjs";
import { DEFAULT_SERVER, defaultFile, openSettings } from "./settings.mjs";
import { createFiles } from "./files.mjs";
import { createFolders } from "./folders.mjs";
import { createShell, shellLog } from "./shell.mjs";
import { createWindows } from "./windows.mjs";

export const VERSION = JSON.parse(readFileSync(new URL("../server/package.json", import.meta.url), "utf8")).version;

const REPORT_MS = 2_000;
const REPORT_SLOW_MS = 10_000; // an older broker without the mailbox, or none
const REPORT_TIMEOUT_MS = 5_000;
const BROKER_ANSWER_MS = 20_000; // it asks Studio itself
const LOG_KEEP_BYTES = 1024 * 1024;
const MAX_PIPE_LINE = 8_000; // a folder and what is left out of it
const SOCKET_END_MS = 1_000; // a pipe client that doesn't close is cut
const TAKEOVER_LOCK_STALE_MS = 10_000; // a takeover lock this old was left by a crash
const REVOKED = "This PC was disconnected on the web. Pair it again from the Cloud row.";
const UNPAIR_FAILED = "Still paired: this PC couldn't change its settings file. Press Disconnect again. Shell access and the folders for cloud sessions are off.";
const BROKER_LINES = {
  ok: "broker: reporting",
  older: "broker: an older local server holds the port, without the companion's mailbox",
  unreachable: "broker: not reachable",
};

/** The pipe that holds the single copy, one per user name (any letters: it is hashed). */
export function defaultPipeName(user = userInfo().username) {
  const hash = createHash("sha256").update(user).digest("hex").slice(0, 16);
  return process.platform === "win32"
    ? `\\\\.\\pipe\\gaxia-rbx-companion-${hash}`
    : join(tmpdir(), `gaxia-rbx-companion-${hash}.sock`);
}

// The broker's settings, as the companion got them from the Windows user environment.
// A child never leads (it only connects), but it reads the same values as the broker.
const BROKER_SETTINGS = ["ROBLOX_MCP_REQUIRE_EXPLICIT_PAIR", "ROBLOX_MCP_ALLOW_TOKENLESS", "ROBLOX_MCP_LEASE_IDLE_MS", "ROBLOX_MCP_BROKER_IDLE_MS"];

/**
 * What a child gets to find this broker: its port always, its token when one was given
 * to the companion (else both read the same token file), and the broker's settings that
 * are set; the Blender bridge's port when one is held. Never the device token.
 */
export function childBrokerEnv(brokerPort, env = process.env, bridgePort) {
  const explicitToken = (env.ROBLOX_MCP_TOKEN || "").trim();
  const passed = Object.fromEntries(BROKER_SETTINGS.filter((name) => env[name] !== undefined).map((name) => [name, env[name]]));
  return {
    ROBLOX_MCP_PORT: String(brokerPort), ...(explicitToken && { ROBLOX_MCP_TOKEN: explicitToken }), ...passed,
    ...(bridgePort !== undefined && { BLENDER_MCP_PORT: String(bridgePort) }),
  };
}

/** A log function appending timestamped lines to `file`; it creates nothing. */
function appendLog(file) {
  return (line) => {
    try { appendFileSync(file, `${new Date().toISOString()} ${line}\n`); } catch {}
  };
}

/** appendLog, with the folder made and the log cut to its last 1 MB first. */
export function openLog(file) {
  try {
    if (statSync(file).size > LOG_KEEP_BYTES) {
      const kept = readFileSync(file).subarray(-LOG_KEEP_BYTES);
      writeFileSync(file, kept.subarray(kept.indexOf(10) + 1));
    }
  } catch {} // no log yet
  try { mkdirSync(dirname(file), { recursive: true }); } catch {}
  return appendLog(file);
}

/**
 * startChild, counting the cloud sessions whose children run (one with Studio and
 * Blender children counts once) and logging a child that ends by itself.
 */
export function watchChildren(log, start = startChild) {
  const running = new Map(); // cloud session (identity) -> its children that run
  function spawnChild(options) {
    const identity = options.identity ?? options.session;
    let gone = false;
    const done = () => {
      if (!gone) {
        const left = running.get(identity) - 1;
        if (left > 0) running.set(identity, left);
        else running.delete(identity);
      }
      gone = true;
    };
    const child = start({
      ...options,
      onExit(exit) {
        done();
        log(`child ${options.session.slice(0, 8)} ended by itself (code ${exit.code ?? exit.signal})`);
        options.onExit(exit);
      },
    });
    running.set(identity, (running.get(identity) ?? 0) + 1);
    return { send: child.send, stop: () => child.stop().finally(done) };
  }
  return { spawnChild, count: () => running.size };
}

function listenOn(pipe, pipeName) {
  return new Promise((resolve, reject) => {
    const failed = (e) => (e.code === "EADDRINUSE" ? resolve(false) : reject(e));
    pipe.once("error", failed);
    pipe.listen(pipeName, () => {
      pipe.off("error", failed);
      resolve(true);
    });
  });
}

const answers = (pipeName) => new Promise((resolve) => {
  const socket = net.connect(pipeName);
  socket.once("connect", () => { socket.destroy(); resolve(true); });
  socket.once("error", () => resolve(false));
});

/**
 * Sends one line to the copy on `pipeName`; resolves with the first line of its answer,
 * or null when no copy answers within `timeoutMs`.
 */
export function askPipe(pipeName, line, timeoutMs = 3_000, late = null) {
  return new Promise((resolve) => {
    const socket = net.connect(pipeName);
    let text = "";
    const done = (answer) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(answer);
    };
    const timer = setTimeout(() => done(late), timeoutMs);
    socket.setEncoding("utf8");
    socket.once("connect", () => socket.write(`${line}\n`));
    socket.on("data", (chunk) => {
      text += chunk;
      const end = text.indexOf("\n");
      if (end >= 0) done(text.slice(0, end));
    });
    socket.once("error", () => done(null));
    socket.once("close", () => done(null));
  });
}

/**
 * Off Windows a socket file outlives a copy that crashed. One nobody answers is removed
 * and taken, under a lock file, so two copies starting at once can't both take it.
 */
async function takeOver(pipe, pipeName) {
  const lock = `${pipeName}.lock`;
  let fd;
  try { fd = openSync(lock, "wx"); } catch (e) {
    if (e.code !== "EEXIST" || Date.now() - statSync(lock).mtimeMs < TAKEOVER_LOCK_STALE_MS) return false;
    rmSync(lock, { force: true });
    fd = openSync(lock, "wx");
  }
  try {
    if (await answers(pipeName)) return false;
    rmSync(pipeName, { force: true });
    return await listenOn(pipe, pipeName);
  } finally {
    closeSync(fd);
    rmSync(lock, { force: true });
  }
}

/** null when this process took the pipe, else the line to log before it exits. */
async function takePipe(pipe, pipeName) {
  const lost = "another copy is running; this one exits";
  try {
    if (await listenOn(pipe, pipeName)) return null;
    if (process.platform === "win32" || (await answers(pipeName))) return lost;
    return (await takeOver(pipe, pipeName)) ? null : lost;
  } catch (e) {
    return `can't take the pipe (${e.code ?? e.message}); this one exits`;
  }
}

/**
 * Runs the companion. Resolves { running: false, ... } when another copy holds `pipeName`;
 * `ended` resolves once a stop (a call, or "stop" on the pipe) is done. onStart() runs
 * once the pipe is taken, before anything else. The Blender bridge is held on
 * `bridgePort` only when one is given, with `addonToken` guarding the add-on's routes.
 * `filesFolder` is for the log and the backups of the `files` tool. `startChild`, `version`
 * and `guarded` (folders that can't be allowed) are for tests.
 */
export async function runCompanion({ settings, brokerPort, bridgePort, addonToken = "", pipeName, shellLogFile, filesFolder, version = VERSION, guarded, fetch = globalThis.fetch, log: write, onStart = () => {}, startChild: start = startChild, idleMs, lostMs }) {
  const log = (line) => {
    try { write(line); } catch {} // a full disk ends no program
  };
  const pipe = net.createServer();
  const lost = await takePipe(pipe, pipeName);
  if (lost) {
    log(lost);
    return { running: false, stop: async () => {}, ended: Promise.resolve() };
  }
  pipe.on("error", (e) => log(`pipe: ${e.message}`));
  onStart();
  log(`started, version ${VERSION}`);

  const machineToken = loadOrMintMachineToken();
  const broker = holdBroker({ port: brokerPort, authToken: machineToken, logRequests: false });
  const blender = bridgePort === undefined ? null : headlessFromEnv();
  const bridge = bridgePort === undefined ? null : holdBridge({
    port: bridgePort, addonToken, machineToken, log,
    headless: blender && createHeadless({ command: blender, port: bridgePort, addonToken, log }),
  });
  const brokerEnv = childBrokerEnv(brokerPort, process.env, bridgePort);
  const children = watchChildren(log, (options) => start({
    ...options,
    // The Open Cloud key goes to Studio's server only, for asset import only.
    env: { ...options.env, ...brokerEnv, ...(options.server === "roblox" && importCredsEnv()) },
  }));
  // Without a file for its log the shell tool runs nothing.
  const shell = createShell({
    settings,
    log: shellLogFile ? shellLog(shellLogFile) : () => { throw new Error("no log file"); },
    offHint: ` In a PowerShell window there: node "$env:USERPROFILE\\.gaxia-rbx-tools\\${VERSION}\\companion\\install.mjs" allow-shell`,
  });
  const windows = createWindows({
    settings, askBroker, log, fetch,
    sessionId: (identity) => loadOrMintSessionId(undefined, cloudSessionId(identity)),
    folder: join(dirname(defaultFile()), "cloud-places"),
  });
  const folders = createFolders({
    settings, guarded,
    offHint: ` In a PowerShell window there: node "$env:USERPROFILE\\.gaxia-rbx-tools\\${VERSION}\\companion\\install.mjs" allow-folder "<folder>"`,
  });
  const files = createFiles({
    settings, folders, backups: join(filesFolder ?? "", "file-backups"),
    log: filesFolder ? shellLog(join(filesFolder, "files.log")) : () => { throw new Error("no log file"); },
  });
  const inThisProgram = { shell, windows, files };
  const spawnChild = (options) => (inThisProgram[options.server] ?? { open: children.spawnChild }).open(options);
  let running = true;
  let link = null;
  let linkState = null;
  let revoked = false;
  let unpairFailed = false; // Disconnect was pressed, but the token is still saved
  let loggedState = null;
  let brokerState = null;
  let settingsError = null;
  let timer = null;
  let stopping = null;
  let ended;
  const endedPromise = new Promise((resolve) => { ended = resolve; });
  const sockets = new Set();

  const pairing = createPairing({ settings, fetch, onPaired: startLink, onChange: changed, log });

  /** The saved settings; {} while they can't be read, and settingsError says why. */
  function saved() {
    try {
      const s = settings.get();
      settingsError = null;
      return s;
    } catch (e) {
      settingsError = `The companion can't read its settings (${e.code ?? e.message}).`;
      return {};
    }
  }

  /** The report, without its version. */
  function current() {
    const p = pairing.report();
    if (p.state === "pairing") return p;
    const { server, device } = saved();
    if (link) return { state: linkState, server, device, ...(unpairFailed && { message: UNPAIR_FAILED }) };
    if (settingsError) return { state: "unpaired", message: settingsError };
    if (revoked) return { state: "revoked", server, message: REVOKED };
    return { ...p, server };
  }

  function changed() {
    if (!running) return;
    const { state } = current();
    if (state === loggedState) return;
    loggedState = state;
    log(`state: ${state}`);
  }

  function startLink() {
    link?.stop();
    link = null;
    unpairFailed = false;
    shell.endAll("off", { forget: true }); // they belong to the pairing before
    revoked = false;
    const { server, token } = saved();
    if (token) {
      const started = createLink({
        server, token, version, fetch, spawnChild, onLost: () => shell.endAll("cloud"), ...(idleMs !== undefined && { idleMs }), ...(lostMs !== undefined && { lostMs }), // both for tests
        onState(state) {
          if (link !== started) return;
          linkState = state;
          if (state === "revoked") {
            link = null;
            revoked = true;
            shell.off();
            folders.off();
            try { settings.clearPairing(); } catch (e) { log(`couldn't forget the revoked token: ${e.message}`); }
          }
          changed();
        },
      });
      link = started;
      linkState = "connecting";
      started.start();
    }
    changed();
  }

  function unpair() {
    shell.off(); // also when the token can't be forgotten
    folders.off();
    let told;
    try {
      told = pairing.unpair();
    } catch (e) { // nothing changed: the token is saved, and its link runs on
      log(`unpair failed: ${e.message}`);
      unpairFailed = true;
      return;
    }
    unpairFailed = false;
    const old = link;
    link = null; // before the cloud revokes it: its "revoked" is no news
    revoked = false;
    changed();
    old?.stop();
    told.then((ok) => log(ok ? "unpaired" : "unpaired here; the cloud didn't confirm"));
  }

  function take(request) {
    const failed = (e) => log(`${request.action} failed: ${e?.message}`);
    if (request?.action === "pair") {
      revoked = false;
      pairing.start(typeof request.server === "string" ? request.server : saved().server ?? DEFAULT_SERVER).catch(failed);
    } else if (request?.action === "cancel") {
      pairing.cancel();
    } else if (request?.action === "unpair") {
      unpair();
    }
  }

  function brokerSays(next) {
    if (next === brokerState) return;
    brokerState = next;
    log(BROKER_LINES[next] ?? `broker: answered ${next}`);
  }

  /** The local broker's answer to a question of windows.mjs, null when it gives none. */
  async function askBroker(path, body) {
    try {
      const res = await fetch(`http://127.0.0.1:${brokerPort}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-mcp-token": machineToken },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(BROKER_ANSWER_MS),
      });
      return res.ok ? await res.json() : null;
    } catch { return null; }
  }

  /** One report. Returns whether the broker took it. */
  async function report() {
    const body = JSON.stringify({ ...current(), version: VERSION });
    let res;
    try {
      res = await fetch(`http://127.0.0.1:${brokerPort}/companion/report`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-mcp-token": machineToken },
        body,
        signal: AbortSignal.timeout(REPORT_TIMEOUT_MS),
      });
    } catch {
      brokerSays("unreachable");
      return false;
    }
    const answer = await res.json().catch(() => null);
    if (res.status === 404) return brokerSays("older"), false;
    if (!res.ok || !Array.isArray(answer?.requests)) return brokerSays(String(res.status)), false;
    brokerSays("ok");
    if (running) for (const request of answer.requests) take(request);
    return true;
  }

  async function reportOn() {
    if (!link && settingsError) startLink(); // read again: a token may be saved
    const took = await report().catch((e) => {
      log(`report failed: ${e.message}`);
      return false;
    });
    if (running) timer = setTimeout(reportOn, took ? REPORT_MS : REPORT_SLOW_MS);
  }

  function status() {
    const { state, server } = current();
    return { state, server, device: saved().device ?? null, version: VERSION, sessions: children.count(), shell: shell.isOn() ? "on" : "off", commands: shell.count(), folders: folders.list(), holdingBroker: broker.holding, holdingBridge: bridge?.holding ?? false, pid: process.pid };
  }

  function switchShell(on) {
    try {
      if (on && !shell.allow()) return { error: "This PC isn't paired with the cloud. Pair it first, from the Cloud row in Studio." };
      if (!on) shell.deny();
      if (on) unpairFailed = false; // this pairing is wanted again
    } catch (e) {
      const why = `can't be saved (${e.code ?? e.message})`;
      return { error: on ? `The setting ${why}.` : `Shell access is off now and its commands are ended, but that ${why}, so it would be on again after a restart. Run deny-shell again.` };
    }
    log(`shell access ${on ? "on" : "off"}`);
    return { shell: on ? "on" : "off" };
  }

  /** allow-folder { folder, except } and remove-folder { folder }; `check: true` only looks what allow would do. */
  function changeFolders(verb, text) {
    try {
      const { folder, except, check } = JSON.parse(text);
      if (verb === "allow-folder" && check === true) return { would: folders.check(folder, except) };
      const now = verb === "allow-folder" ? folders.allow(folder, except) : folders.remove(folder);
      if (!now) return { error: verb === "allow-folder" ? "This PC isn't paired with the cloud. Pair it first, from the Cloud row in Studio." : "This folder isn't on the list. status shows the list." };
      if (verb === "allow-folder") unpairFailed = false; // this pairing is wanted again
      log(`${verb}: cloud sessions have ${now.length} folder${now.length === 1 ? "" : "s"}`);
      return { folders: now };
    } catch (e) { return { error: e.message }; }
  }

  function answer(line) {
    const [, verb, rest] = /^(allow-folder|remove-folder) (.+)$/.exec(line) ?? [];
    if (verb) return changeFolders(verb, rest);
    if (line === "allow-shell" || line === "deny-shell") return switchShell(line === "allow-shell");
    if (line !== "status") return { error: "unknown command" };
    try { return status(); } catch (e) { return { error: `no status: ${e.message}` }; }
  }

  pipe.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    socket.setEncoding("utf8");
    let text = "";
    socket.on("data", (chunk) => {
      text += chunk;
      for (let end = text.indexOf("\n"); end >= 0; end = text.indexOf("\n")) {
        const line = text.slice(0, end).trim();
        text = text.slice(end + 1);
        if (line === "stop") {
          socket.end("ok\n");
          stop().catch((e) => log(`stop failed: ${e.message}`));
          return;
        }
        socket.write(`${JSON.stringify(answer(line))}\n`);
      }
      if (text.length > MAX_PIPE_LINE) socket.destroy();
    });
  });

  function stop() {
    stopping ??= (async () => {
      try {
        running = false;
        clearTimeout(timer);
        pairing.cancel();
        const pipeClosed = new Promise((resolve) => pipe.close(resolve));
        for (const socket of sockets) {
          socket.end();
          setTimeout(() => socket.destroy(), SOCKET_END_MS).unref();
        }
        await Promise.allSettled([link?.stop(), shell.close(), files.close(), broker.stop(), bridge?.stop(), pipeClosed]);
        log("stopped");
      } finally {
        link = null;
        ended();
      }
    })();
    return stopping;
  }

  startLink();
  reportOn();
  return { running: true, stop, ended: endedPromise };
}

/** The program on `folder`: a copy that loses the pipe makes no folder and cuts no log. */
export function runMain({ folder, pipeName, brokerPort, bridgePort }) {
  const file = join(folder, "companion.log");
  return runCompanion({
    settings: openSettings(join(folder, "companion.json")), brokerPort, pipeName,
    bridgePort, addonToken: (process.env.BLENDER_MCP_TOKEN || "").trim(),
    shellLogFile: join(folder, "shell.log"), filesFolder: folder,
    log: appendLog(file), onStart: () => openLog(file),
  });
}

/**
 * Whether `script` (process.argv[1]) is the module at `moduleUrl`. Real paths are compared,
 * so a start through a link or an 8.3 short path counts; on Windows without regard to case.
 */
export function isEntry(script, moduleUrl) {
  if (!script) return false;
  try {
    const started = realpathSync.native(script);
    const module = realpathSync.native(fileURLToPath(moduleUrl));
    return process.platform === "win32" ? started.toLowerCase() === module.toLowerCase() : started === module;
  } catch {
    return false;
  }
}

if (isEntry(process.argv[1], import.meta.url)) {
  const portOf = (value, otherwise) => {
    const port = Number(value);
    return Number.isInteger(port) && port > 0 && port < 65536 ? port : otherwise;
  };
  const companion = await runMain({
    folder: dirname(defaultFile()),
    brokerPort: portOf(process.env.ROBLOX_MCP_PORT, 8765),
    bridgePort: portOf(process.env.BLENDER_MCP_PORT, 8766),
    pipeName: defaultPipeName(),
  });
  if (companion.running) {
    for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => companion.stop().catch(() => {}));
    await companion.ended;
  }
  process.exit(0);
}
