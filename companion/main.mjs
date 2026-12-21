/**
 * companion/main.mjs
 * The companion program. One copy runs per Windows user: the first takes a named pipe,
 * and a copy that finds it taken logs one line and exits before it touches anything.
 * The one that runs keeps the local broker up (holdBroker), reports its state to the
 * broker every 2 s and takes the island's requests from the answer (pair, cancel,
 * unpair), and runs the link to the cloud while it is paired.
 *
 * The pipe answers lines: "status" gets one line of JSON, "stop" gets "ok" and ends the
 * program. The device token is in no report, log line or pipe answer; the log has no
 * pairing code either. Run as `node companion/main.mjs`.
 */
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir, userInfo } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { holdBroker, loadOrMintMachineToken } from "../server/lib/broker-client.mjs";
import { startChild } from "./child.mjs";
import { createLink } from "./link.mjs";
import { createPairing } from "./pairing.mjs";
import { defaultFile, openSettings } from "./settings.mjs";

export const VERSION = JSON.parse(readFileSync(new URL("../server/package.json", import.meta.url), "utf8")).version;

const REPORT_MS = 2_000;
const REPORT_SLOW_MS = 10_000; // an older broker without the mailbox, or none
const REPORT_TIMEOUT_MS = 5_000;
const LOG_KEEP_BYTES = 1024 * 1024;
const MAX_PIPE_LINE = 64;
const REVOKED = "This PC was disconnected on the web. Pair it again from the Cloud row.";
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

/** A log function writing timestamped lines to `file`, cut to its last 1 MB first. */
export function openLog(file) {
  try {
    if (statSync(file).size > LOG_KEEP_BYTES) {
      const kept = readFileSync(file).subarray(-LOG_KEEP_BYTES);
      writeFileSync(file, kept.subarray(kept.indexOf(10) + 1));
    }
  } catch {} // no log yet
  try { mkdirSync(dirname(file), { recursive: true }); } catch {}
  return (line) => {
    try { appendFileSync(file, `${new Date().toISOString()} ${line}\n`); } catch {}
  };
}

/** startChild, counting the children that run and logging one that ends by itself. */
export function watchChildren(log, start = startChild) {
  let running = 0;
  function spawnChild(options) {
    running++;
    let gone = false;
    const done = () => {
      if (!gone) running--;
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
    return { send: child.send, stop: () => child.stop().finally(done) };
  }
  return { spawnChild, count: () => running };
}

/** Resolves whether this process took the pipe: false when another copy has it. */
function takePipe(pipe, pipeName) {
  return new Promise((resolve, reject) => {
    pipe.once("error", (e) => (e.code === "EADDRINUSE" ? resolve(false) : reject(e)));
    pipe.listen(pipeName, () => resolve(true));
  });
}

/**
 * Runs the companion. Resolves { running: false, ... } when another copy holds `pipeName`;
 * `ended` resolves once a stop (a call, or "stop" on the pipe) is done.
 */
export async function runCompanion({ settings, brokerPort, pipeName, fetch = globalThis.fetch, log }) {
  const pipe = net.createServer();
  if (!(await takePipe(pipe, pipeName))) {
    log("another copy is running; this one exits");
    return { running: false, stop: async () => {}, ended: Promise.resolve() };
  }
  log(`started, version ${VERSION}`);

  const machineToken = loadOrMintMachineToken();
  const broker = holdBroker({ port: brokerPort, authToken: machineToken });
  const children = watchChildren(log);
  let running = true;
  let link = null;
  let linkState = null;
  let revoked = false;
  let loggedState = null;
  let brokerState = null;
  let timer = null;
  let stopping = null;
  let ended;
  const endedPromise = new Promise((resolve) => { ended = resolve; });
  const sockets = new Set();

  const pairing = createPairing({ settings, fetch, onPaired: startLink, onChange: changed });

  /** The report, without its version. */
  function current() {
    const p = pairing.report();
    if (p.state === "pairing") return p;
    const { server, device } = settings.get();
    if (link) return { state: linkState, server, device };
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
    revoked = false;
    const { server, token } = settings.get();
    if (token) {
      const started = createLink({
        server, token, version: VERSION, fetch, spawnChild: children.spawnChild,
        onState(state) {
          if (link !== started) return;
          linkState = state;
          if (state === "revoked") {
            link = null;
            revoked = true;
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

  async function unpair() {
    const stopped = link;
    link = null;
    revoked = false;
    await stopped?.stop();
    const told = await pairing.unpair();
    log(told ? "unpaired" : "unpaired here; the cloud didn't confirm");
  }

  function take(request) {
    const failed = (e) => log(`${request.action} failed: ${e?.message}`);
    if (request?.action === "pair") {
      revoked = false;
      pairing.start(typeof request.server === "string" ? request.server : settings.get().server).catch(failed);
    } else if (request?.action === "cancel") {
      pairing.cancel();
    } else if (request?.action === "unpair") {
      unpair().catch(failed);
    }
  }

  function brokerSays(next) {
    if (next === brokerState) return;
    brokerState = next;
    log(BROKER_LINES[next] ?? `broker: answered ${next}`);
  }

  /** One report. Returns whether the broker took it. */
  async function report() {
    let res;
    try {
      res = await fetch(`http://127.0.0.1:${brokerPort}/companion/report`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-mcp-token": machineToken },
        body: JSON.stringify({ ...current(), version: VERSION }),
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
    const took = await report().catch(() => false);
    if (running) timer = setTimeout(reportOn, took ? REPORT_MS : REPORT_SLOW_MS);
  }

  function status() {
    const { state, server } = current();
    return { state, server, device: settings.get().device ?? null, version: VERSION, sessions: children.count(), holdingBroker: broker.holding };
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
          stop();
          return;
        }
        socket.write(line === "status" ? `${JSON.stringify(status())}\n` : `${JSON.stringify({ error: "unknown command" })}\n`);
      }
      if (text.length > MAX_PIPE_LINE) socket.destroy();
    });
  });

  function stop() {
    stopping ??= (async () => {
      running = false;
      clearTimeout(timer);
      pairing.cancel();
      const pipeClosed = new Promise((resolve) => pipe.close(resolve));
      for (const socket of sockets) socket.end(() => socket.destroy());
      await Promise.all([link?.stop(), broker.stop(), pipeClosed]);
      link = null;
      log("stopped");
      ended();
    })();
    return stopping;
  }

  startLink();
  reportOn();
  return { running: true, stop, ended: endedPromise };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = defaultFile();
  const port = Number(process.env.ROBLOX_MCP_PORT);
  const companion = await runCompanion({
    settings: openSettings(file),
    brokerPort: Number.isInteger(port) && port > 0 && port < 65536 ? port : 8765,
    pipeName: defaultPipeName(),
    log: openLog(join(dirname(file), "companion.log")),
  });
  if (companion.running) {
    for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => companion.stop());
    await companion.ended;
  }
  process.exit(0);
}
