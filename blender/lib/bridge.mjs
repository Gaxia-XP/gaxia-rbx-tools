/**
 * blender/lib/bridge.mjs
 * The Blender bridge on 127.0.0.1:8766 (BLENDER_MCP_PORT), shared by every
 * Gaxia Blender server on the machine. The add-on keeps its routes (/poll,
 * /result/<id>, /submit, /connection_status) exactly as createBridge serves
 * them; other servers send commands through POST /bridge/forward with the
 * machine token. Commands run one at a time in arrival order. A listen error
 * is returned to the caller, never fatal. The holder starts a Blender without a
 * window (blender/lib/headless.mjs) for a command that finds no add-on; a
 * Blender window always goes before it. That Blender has one command at a time and
 * is stopped when it passes its limit; one in a window is never stopped.
 */
import http from "node:http";
import net from "node:net";
import { randomUUID } from "node:crypto";
import {
  createCommandQueue, readBody, makeHostSet, hostAllowed, attachClientError, tokenGuarded, watchdogBudget,
} from "../../server/lib/broker/http-bridge.mjs";
import { HEADLESS_START_MS } from "./headless.mjs";

export const FORWARD_MAX_MS = 180_000;
// The add-on in an open window pauses 2.5 s between tries while no bridge answers (and a
// refused connection takes Windows 2 s): a new bridge waits this long before it decides
// that no window is there.
const ADDON_RETURN_MS = 5_000;
const CLOSE_GRACE_MS = 3_000; // closing: a windowless Blender's work is lost anyway

/** The time limit a holder gives a forwarded command: 1 s to 180 s, 30 s when not a number. */
export function forwardTimeout(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return 30_000;
  return Math.min(Math.max(ms, 1000), FORWARD_MAX_MS);
}

const OUTCOME_UNKNOWN = {
  error: "The Blender bridge closed during this command. It may have run: blender_scene list before trying again.",
  code: "OUTCOME_UNKNOWN",
};

// /submit and /bridge/forward run commands: refuse what a web page can send
// without a preflight (an Origin header, or a body that isn't JSON).
function jsonPostOnly(req, res) {
  if (req.headers.origin !== undefined) {
    sendJson(res, 403, '{"error":"forbidden: requests from a web page are refused"}');
    return false;
  }
  const type = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
  if (type !== "application/json") {
    sendJson(res, 415, '{"error":"content-type must be application/json"}');
    return false;
  }
  return true;
}

function sendJson(res, status, obj) {
  try {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(typeof obj === "string" ? obj : JSON.stringify(obj));
  } catch {}
}

export function createBlenderBridge({
  port,
  host = "127.0.0.1",
  addonToken = "",
  machineToken = "",
  holder = "session",
  brandPrefix = "[blender-mcp]",
  log = console.error, // where its lines go (the companion passes its own log)
  pollTimeoutMs = 10_000,
  addonStaleMs = 12_000,
  maxBodyBytes = 8 * 1024 * 1024,
  bodyTimeoutMs = 30_000,
  startWaitMs = HEADLESS_START_MS, // what waiting for starts may add to a command's limit
  headless = null, // createHeadless(): started for a command that finds no add-on
  addonReturnMs = ADDON_RETURN_MS,
  windowOwesMs = 10 * 60_000, // how long a window may still be busy with a command that timed out
} = {}) {
  const queue = createCommandQueue();
  // id -> { type, resolve, timeout, delivered: false | "window" | "background", startClock, waitForStart, runClock }
  const inFlight = new Map();
  const lastPoll = { window: 0, background: 0 }; // by x-blender-mode; a poll without it is a window's
  // Commands that timed out here and may still run in a window: id -> when to give it up.
  const owedByWindow = new Map();
  const parkedBackground = new Set(); // answers each parked background poll with "no command"
  let hosts = makeHostSet(host, port);
  let workedInOurs = false; // the windowless Blender ran a command; a window's scene is another one
  let openedAt = 0;
  let startTimer = null; // the next checkPending, when it isn't sure yet that no window is there

  const polledRecently = (mode) => lastPoll[mode] !== 0 && Date.now() - lastPoll[mode] < addonStaleMs;

  function addonPolledRecently() {
    return polledRecently("window") || polledRecently("background");
  }

  function holdsCommand(mode) {
    for (const h of inFlight.values()) if (h.delivered === mode) return true;
    return false;
  }

  // When the window stops owing the result of a command that timed out; 0 when it owes none.
  function windowOwesUntil() {
    const now = Date.now();
    for (const [id, until] of owedByWindow) if (until <= now) owedByWindow.delete(id);
    return Math.max(0, ...owedByWindow.values());
  }

  // A window in a long command may not poll until it is done, also past the command's time
  // limit: it is still there, and commands meant for its scene must not run in another.
  const windowThere = () => polledRecently("window") || holdsCommand("window") || windowOwesUntil() > 0;

  // Ours gets its next command when the last one is answered: the add-on asks for one while
  // it still works, and a command that waits in it would pass its limit there.
  const oursBusy = (mode) => mode === "background" && headless !== null && holdsCommand("background");

  // The next command for a Blender that asks. Ours gets none that has less than half of its
  // limit left: it would be stopped soon after it started.
  function takePending(mode) {
    while (queue.pending.length > 0) {
      const cmd = queue.pending.shift();
      const h = inFlight.get(cmd.id);
      if (mode === "window" || !headless || !h?.tooLate()) return cmd;
      settle(cmd.id, h.waited());
    }
    return null;
  }

  // The Blender that ran `id` answered: one that was busy is there, and may take the next.
  function answered(id, mode, result) {
    owedByWindow.delete(id);
    const h = inFlight.get(id);
    if (mode === "window" && workedInOurs && h && h.type !== "__info" && result && typeof result === "object") {
      workedInOurs = false;
      result.scene = "window";
    }
    if (h) settle(id, result);
    else log(`late result for ${id}, op may have completed plugin-side`);
    // A long command may have kept the window from polling: it is there.
    if (mode === "window") lastPoll.window = Date.now();
    retireBackground();
    checkPending();
  }

  function releaseBackground() {
    for (const release of parkedBackground) release();
  }

  // A window is there: the windowless Blender ends once it has answered its commands.
  function retireBackground() {
    if (!windowThere()) return;
    releaseBackground();
    if (headless && !holdsCommand("background")) headless.stop();
  }

  function settle(id, result) {
    const h = inFlight.get(id);
    if (!h) return;
    clearTimeout(h.timeout);
    inFlight.delete(id);
    h.resolve(result);
  }

  function failPending() {
    for (const { id } of queue.pending.splice(0)) settle(id, { error: headless.error, code: "BLENDER_START_FAILED" });
  }

  // The windowless Blender is leaving, gone, or failed to start: it takes no more commands.
  // Gone (`how` says how it ended), it answers none either: those it had may have run and
  // are never sent again. A queued one never reached it and may start the next Blender, which
  // takes a command with its first poll or is a failed start: a crash loop ends.
  function headlessChanged(how) {
    lastPoll.background = 0;
    releaseBackground();
    if (how !== undefined) {
      const lost = [...inFlight].filter(([, h]) => h.delivered === "background");
      for (const [id] of lost) {
        settle(id, { error: `Blender without a window ended during this command (${how}). It may have run: blender_scene list before trying again.`, code: "OUTCOME_UNKNOWN" });
      }
    }
    if (headless.state === "failed" && !windowThere()) failPending();
    else checkPending();
  }

  // Start the windowless Blender for commands that wait while no add-on is there. A window
  // counts as there until its last poll is stale, and while it holds or owes a command.
  function checkPending() {
    clearTimeout(startTimer);
    startTimer = null;
    if (!headless || queue.pending.length === 0 || headless.state === "running" || holdsCommand("window")) return;
    const now = Date.now();
    const windowMs = Math.max(polledRecently("window") ? lastPoll.window + addonStaleMs - now : 0, windowOwesUntil() - now);
    if (windowMs <= 0) for (const { id } of queue.pending) inFlight.get(id)?.waitForStart();
    const waitMs = Math.max(windowMs, openedAt + addonReturnMs - now);
    if (waitMs > 0) {
      startTimer = setTimeout(checkPending, waitMs);
      return;
    }
    headless.ensure();
    if (headless.state === "failed") failPending();
  }

  function addonBusy() {
    for (const h of inFlight.values()) if (h.delivered) return true;
    return false;
  }

  // Queue a command; returns its id and a promise of its result. With no add-on there a
  // windowless Blender is started, and the command's time limit begins at the first poll
  // (or once the start has had its time). Waiting for starts adds HEADLESS_START_MS at most,
  // also after a crash: a forwarder waits no longer.
  function enqueue(type, payload, timeoutMs) {
    payload = watchdogBudget(payload, timeoutMs);
    const id = randomUUID();
    const promise = new Promise((resolve) => {
      const expire = () => {
        inFlight.delete(id);
        if (h.delivered === "window") owedByWindow.set(id, Date.now() + windowOwesMs);
        const queued = queue.removePending(id);
        if (h.delivered === "background" && headless) {
          resolve({ error: `Stopped after ${Number((limitMs / 1000).toFixed(1))} s. The command either finished and was saved, or was taken back: check with blender_scene list before trying again, in smaller steps.`, code: "OUTCOME_UNKNOWN" });
          headless.stop(0); // its scene is on disk; the checkPending below starts the next one
        } else if (queued && windowOwesUntil() > 0) {
          resolve({ error: `Waited ${Number((timeoutMs / 1000).toFixed(1))} s: the Blender window is still busy with an earlier command, or stopped answering during it. Nothing ran. If it hangs, close Blender and open it again.`, code: "QUEUE_TIMEOUT" });
        // Still queued with the add-on there: it is busy with other commands.
        } else if (queued && (addonPolledRecently() || addonBusy())) {
          resolve(h.waited());
        } else {
          resolve({ error: `timeout after ${timeoutMs}ms — is the ${brandPrefix} plugin/addon connected?` });
        }
        retireBackground();
        checkPending();
      };
      const queuedAt = Date.now();
      const lastMs = queuedAt + timeoutMs + startWaitMs;
      let limitMs = timeoutMs;
      const h = { type, resolve, delivered: false, timeout: setTimeout(expire, timeoutMs), startClock: null };
      const startClock = () => {
        clearTimeout(h.timeout);
        h.startClock = null;
        limitMs = Math.min(timeoutMs, lastMs - Date.now());
        h.timeout = setTimeout(expire, limitMs);
      };
      h.tooLate = () => lastMs - Date.now() < timeoutMs / 2;
      h.waited = () => ({ error: `Waited ${Number(((Date.now() - queuedAt) / 1000).toFixed(1))} s behind other Blender commands; nothing ran.`, code: "QUEUE_TIMEOUT" });
      h.runClock = startClock; // from here on it is the command that takes the time, not the wait
      h.waitForStart = () => {
        if (h.startClock) return;
        clearTimeout(h.timeout);
        h.startClock = startClock;
        h.timeout = setTimeout(startClock, Math.min(startWaitMs, lastMs - Date.now()));
      };
      inFlight.set(id, h);
    });
    queue.deliverOrQueue({ id, type, payload });
    checkPending();
    return { id, promise };
  }

  function submit(type, payload, timeoutMs = 30_000) {
    return enqueue(type, payload, timeoutMs).promise;
  }

  // Drop a command that is still queued; false once it reached the add-on.
  function dropQueued(id) {
    if (!queue.removePending(id)) return false;
    const h = inFlight.get(id);
    if (h) { clearTimeout(h.timeout); inFlight.delete(id); }
    return true;
  }

  function markDelivered(cmd, mode) {
    const h = inFlight.get(cmd.id);
    if (h) h.delivered = mode;
    if (mode === "background" && headless) {
      if (h && h.type !== "__info") workedInOurs = true;
      h?.runClock();
      headless.worked();
    }
  }

  function getStatus() {
    const lastPollAt = Math.max(lastPoll.window, lastPoll.background);
    const sinceLastPoll = lastPollAt === 0 ? null : Date.now() - lastPollAt;
    const pluginConnected = lastPollAt !== 0 && sinceLastPoll < addonStaleMs;
    return {
      pluginConnected,
      ready: pluginConnected && inFlight.size === 0 && queue.pending.length === 0 && windowOwesUntil() === 0,
      msSinceLastPoll: sinceLastPoll,
      queued: queue.pending.length,
      inFlight: inFlight.size,
      headless: headless ? headless.state : "off",
      addonMode: windowThere() ? "window" : polledRecently("background") ? "background" : null,
    };
  }

  // /bridge/*: the machine token, never the add-on token. No machine token: not shared.
  function bridgeAuth(req, res) {
    if (!machineToken) { sendJson(res, 403, { error: "This Blender bridge is not shared.", code: "NOT_SHARED" }); return false; }
    if (req.headers["x-mcp-token"] !== machineToken) { sendJson(res, 401, '{"error":"unauthorized"}'); return false; }
    return true;
  }

  const httpServer = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");

    if (!hostAllowed(req.headers.host, hosts)) {
      sendJson(res, 403, '{"error":"forbidden host"}');
      return;
    }

    if (addonToken && tokenGuarded(url.pathname) && req.headers["x-mcp-token"] !== addonToken) {
      sendJson(res, 401, '{"error":"unauthorized"}');
      return;
    }

    // The add-on sends neither header; a web page's browser does. A poll takes a command and
    // passes for a window, also when the page can't read the answer.
    if ((url.pathname === "/poll" || url.pathname.startsWith("/result/")) && (req.headers.origin !== undefined || req.headers["sec-fetch-site"] !== undefined)) {
      sendJson(res, 403, '{"error":"forbidden origin"}');
      return;
    }

    if (req.method === "GET" && url.pathname === "/poll") {
      const mode = req.headers["x-blender-mode"] === "background" ? "background" : "window";
      // A window goes first, a windowless Blender that is quitting would lose a command, and
      // while ours doesn't run another's background Blender gets none. A bridge that starts
      // none (headless null) serves any background Blender that polls.
      const ours = !headless || (["starting", "running"].includes(headless.state) && !headless.leaving);
      if (mode === "background" && (windowThere() || !ours)) {
        sendJson(res, 200, "{}");
        return;
      }
      lastPoll[mode] = Date.now();
      if (mode === "background") headless?.polled();
      else { owedByWindow.clear(); retireBackground(); }
      for (const h of inFlight.values()) h.startClock?.();
      if (queue.pending.length > 0) {
        if (oursBusy(mode)) { sendJson(res, 200, "{}"); return; }
        const cmd = takePending(mode);
        if (cmd) {
          markDelivered(cmd, mode);
          sendJson(res, 200, cmd);
          return;
        }
      }
      let sent = false;
      let unpark;
      const noCommand = () => {
        if (sent) return;
        sent = true;
        clearTimeout(timer);
        parkedBackground.delete(noCommand);
        if (unpark) unpark();
        sendJson(res, 200, "{}");
      };
      const timer = setTimeout(noCommand, pollTimeoutMs);
      const waiter = (cmd) => {
        if (oursBusy(mode)) noCommand();
        if (sent) return false;
        sent = true;
        clearTimeout(timer);
        parkedBackground.delete(noCommand);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(cmd));
        markDelivered(cmd, mode);
        return true;
      };
      unpark = queue.parkWaiter(waiter, req, () => { clearTimeout(timer); parkedBackground.delete(noCommand); });
      if (mode === "background") parkedBackground.add(noCommand);
      return;
    }

    if (req.method === "POST" && url.pathname.startsWith("/result/")) {
      const id = url.pathname.slice("/result/".length);
      const mode = req.headers["x-blender-mode"] === "background" ? "background" : "window";
      readBody(req, res, (body) => {
        let result;
        try { result = JSON.parse(body || "{}"); }
        catch { result = { error: "invalid JSON from plugin" }; }
        sendJson(res, 200, '{"ok":true}');
        answered(id, mode, result);
      }, {
        maxBodyBytes, bodyTimeoutMs,
        onTooLarge: () => answered(id, mode, { error: "The command ran, but its result was too large to send. Ask for less at a time.", code: "RESULT_TOO_LARGE" }),
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/submit") {
      if (!jsonPostOnly(req, res)) return;
      readBody(req, res, async (body) => {
        try {
          const { type, payload } = JSON.parse(body);
          sendJson(res, 200, await submit(type, payload));
        } catch {
          sendJson(res, 400, '{"error":"bad request"}');
        }
      }, { maxBodyBytes, bodyTimeoutMs });
      return;
    }

    if (req.method === "GET" && url.pathname === "/health") {
      sendJson(res, 200, {
        ok: true, role: "blender-bridge", proto: 1, holder,
        features: machineToken ? ["forward"] : [],
        queued: queue.pending.length, inFlight: inFlight.size,
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/connection_status") {
      sendJson(res, 200, getStatus());
      return;
    }

    if (req.method === "POST" && url.pathname === "/bridge/forward") {
      if (!jsonPostOnly(req, res) || !bridgeAuth(req, res)) return;
      readBody(req, res, async (body) => {
        let msg;
        try { msg = JSON.parse(body); } catch {}
        if (!msg || typeof msg !== "object" || typeof msg.type !== "string") {
          sendJson(res, 400, '{"error":"bad request: needs a string type"}');
          return;
        }
        const { id, promise } = enqueue(msg.type, msg.payload, forwardTimeout(msg.timeout_ms));
        // A caller that hangs up before its command reaches the add-on: the
        // command never runs. (req 'close' fires once the body is read; the
        // response's 'close' is the hang-up.)
        const onClose = () => { if (!res.writableFinished) dropQueued(id); };
        res.on("close", onClose);
        const result = await promise;
        res.removeListener("close", onClose);
        if (!res.destroyed) sendJson(res, 200, result);
      }, { maxBodyBytes, bodyTimeoutMs });
      return;
    }

    if (req.method === "GET" && url.pathname === "/bridge/status") {
      if (!bridgeAuth(req, res)) return;
      sendJson(res, 200, { ...getStatus(), holder });
      return;
    }

    res.writeHead(404);
    res.end();
  });

  attachClientError(httpServer);

  function listen() {
    return new Promise((resolve) => {
      const onError = (err) => {
        httpServer.removeListener("listening", onListening);
        resolve({ won: false, errno: err.code || String(err.message) });
      };
      const onListening = () => {
        httpServer.removeListener("error", onError);
        if (port === 0) hosts = makeHostSet(host, httpServer.address().port);
        if (headless) headless.onChange = headlessChanged;
        openedAt = Date.now();
        log(`${brandPrefix} bridge on ${host}:${httpServer.address().port} (${holder}) — Host-checked${addonToken ? ", add-on token set" : ""}${machineToken ? ", shared" : ", not shared"}.`);
        resolve({ won: true });
      };
      httpServer.once("error", onError);
      httpServer.once("listening", onListening);
      httpServer.listen(port, host);
    });
  }

  function close() {
    clearTimeout(startTimer);
    for (const [id, h] of inFlight) {
      clearTimeout(h.timeout);
      inFlight.delete(id);
      h.resolve({ ...OUTCOME_UNKNOWN });
    }
    queue.pending.length = 0;
    if (!httpServer.listening) return Promise.resolve();
    const freed = new Promise((resolve) => {
      httpServer.close(() => resolve());
      httpServer.closeAllConnections();
    });
    return Promise.all([freed, headless?.stop(CLOSE_GRACE_MS)]).then(() => {});
  }

  return { listen, submit, getStatus, close, httpServer };
}

/** The log line of a failed bind; EACCES on Windows is a reserved port, not a program. */
function bindFailure(errno, host, port, brandPrefix) {
  return errno === "EACCES"
    ? `${brandPrefix} cannot bind ${host}:${port}: Windows reserves this port (EACCES), e.g. in a Hyper-V excluded port range (netsh interface ipv4 show excludedportrange protocol=tcp). Set BLENDER_MCP_PORT to another port for every session and the add-on.`
    : `${brandPrefix} cannot bind ${host}:${port}: ${errno}`;
}

/**
 * The text of each sharing code, with the port filled in. `errno` is the bind error
 * that made the port "taken", when it was one (EACCES has its own text).
 */
export function bridgeMessage(code, port, errno) {
  const text = {
    BRIDGE_TAKEN: errno === "EACCES"
      ? `Windows reserves port ${port} (EACCES), e.g. in a Hyper-V excluded port range, so no program can use it. Set BLENDER_MCP_PORT to a free port for every session and the add-on.`
      : `Port ${port} is used by another program, not a Gaxia Blender server. Close it, or set BLENDER_MCP_PORT for every session and the add-on.`,
    BRIDGE_NOT_SHARED: `Another Blender server holds port ${port} and doesn't share it: an older Gaxia RBX Tools, or one without the machine token. Close the Claude session that started first, or update its plugin; this one takes the port over when it ends.`,
    BRIDGE_TOKEN_MISMATCH: `The Blender server on port ${port} has another machine token. Give every session the same ROBLOX_MCP_TOKEN, or none.`,
    OUTCOME_UNKNOWN: `The Blender server that held port ${port} ended during this command. It may have run: blender_scene list before trying again.`,
    BRIDGE_DOWN: `No Blender bridge answers on port ${port}. The companion keeps it up: check that it runs.`,
  }[code];
  return { error: text, code };
}

// One request to whoever holds the port. Resolves { status, json, sent } or
// { error, sent }: sent is false only when the connection never opened, so
// nothing reached the holder.
function bridgeRequest({ port, host, method = "GET", path, headers = {}, body, timeoutMs, track }) {
  return new Promise((resolve) => {
    let sent = false, done = false;
    const finish = (v) => { if (!done) { done = true; clearTimeout(timer); track?.delete(req); resolve(v); } };
    const req = http.request({
      host, port, method, path, agent: false,
      headers: { Host: `${host}:${port}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
    }, (res) => {
      let data = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (data += c));
      res.on("end", () => {
        let json = null;
        try { json = data ? JSON.parse(data) : {}; } catch {}
        finish({ status: res.statusCode, json, sent: true });
      });
      res.on("error", (err) => finish({ error: err, sent: true }));
      res.on("close", () => finish({ error: new Error("connection closed"), sent: true }));
    });
    req.on("socket", (s) => {
      if (!s.connecting) sent = true;
      else s.once("connect", () => { sent = true; });
    });
    req.on("error", (err) => finish({ error: err, sent }));
    const timer = setTimeout(() => { const e = new Error("timeout"); e.code = "TIMEOUT"; req.destroy(e); }, timeoutMs);
    track?.add(req);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

/**
 * The Blender bridge, shared by every Gaxia Blender server on the machine.
 * Whoever binds the port is the holder and runs commands itself; the others
 * forward them over POST /bridge/forward with the machine token, and take the
 * port over when the holder ends. A server never exits because the port is
 * taken: it answers BRIDGE_TAKEN / BRIDGE_NOT_SHARED and keeps trying.
 * A cloud child (cloud: true) never binds: it only forwards. `headless` is the
 * holder's to use: a forwarder starts no Blender.
 */
export function shareBlenderBridge({
  port,
  host = "127.0.0.1",
  addonToken = "",
  machineToken = "",
  cloud = false,
  brandPrefix = "[blender-mcp]",
  log = console.error, // where its lines go
  retryMs = 5_000,
  jitterMs = [200, 700],
  settleMs = 5_000,
  probeTimeoutMs = 2_000,
  // A forward's own time limit is its command's plus this, plus the time the holder's
  // Blender may take to start.
  forwardGraceMs = 10_000,
  startWaitMs = HEADLESS_START_MS,
  watchPort = true,
  headless = null,
  addonReturnMs = ADDON_RETURN_MS,
} = {}) {
  let role = "starting";
  let bindErrno = null; // the bind error that made the port "taken", when one did
  const loggedBindErrors = new Set(); // each logged once, not at every retry
  let holderKind; // the holder's kind ("session" | "companion") while forwarding
  let bridge = null; // our own createBlenderBridge while holder
  let electing = null;
  let closed = false;
  let timer = null;
  let watch = null;
  const roleWaiters = new Set();
  const requests = new Set(); // open probes and forwards, cut on close
  const sleepers = new Set(); // election waits, ended by close

  const sleep = (ms) => new Promise((resolve) => {
    const done = () => { clearTimeout(t); sleepers.delete(done); resolve(); };
    const t = setTimeout(done, ms);
    sleepers.add(done);
  });

  const jitter = () => jitterMs[0] + Math.random() * Math.max(0, jitterMs[1] - jitterMs[0]);

  function setRole(r, errno = null) {
    role = r;
    bindErrno = errno;
    if (r !== "starting") for (const w of roleWaiters) w();
  }

  function waitForRole(ms) {
    if (role !== "starting" || closed) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => { clearTimeout(t); roleWaiters.delete(done); resolve(); };
      const t = setTimeout(done, ms);
      roleWaiters.add(done);
    });
  }

  async function probe() {
    const r = await bridgeRequest({ port, host, path: "/health", timeoutMs: probeTimeoutMs, track: requests });
    if (r.error || r.status === 403) return { kind: "unreachable" }; // 403: a just-bound holder
    const h = r.json;
    if (r.status !== 200 || !h || typeof h !== "object") return { kind: "taken" };
    if (h.ok === true && h.role === "blender-bridge") {
      const features = Array.isArray(h.features) ? h.features : [];
      return features.includes("forward") ? { kind: "forwarder", holder: h.holder } : { kind: "not_shared" };
    }
    // v8.7's bridge: { ok, queued, inFlight } and no role.
    if (h.ok === true && h.role === undefined && ("queued" in h || "inFlight" in h)) return { kind: "not_shared" };
    return { kind: "taken" };
  }

  // Keep a bare connection to the holder: it closes when the holder ends.
  function watchHolder() {
    if (!watchPort || closed) return;
    const socket = net.connect({ port, host });
    let connected = false;
    socket.on("connect", () => { connected = true; });
    socket.on("error", () => {});
    socket.on("close", () => {
      if (watch !== socket) return;
      watch = null;
      if (closed) return;
      // One that never connected waits for the retry timer (no tight loop).
      if (connected) {
        if (role === "forwarder") setRole("starting");
        clearTimeout(timer);
        timer = setTimeout(reelect, jitter());
      }
    });
    watch = socket;
  }

  function stopWatching() {
    clearTimeout(timer);
    timer = null;
    const w = watch;
    watch = null;
    w?.destroy();
  }

  async function tryBind() {
    const b = createBlenderBridge({ port, host, addonToken, machineToken, brandPrefix, log, headless, addonReturnMs });
    const r = await b.listen();
    if (r.won && !closed) { bridge = b; return { won: true }; }
    await b.close();
    return { won: false, errno: r.errno };
  }

  async function elect() {
    stopWatching();
    for (let i = 0; !closed; i++) {
      if (!cloud) {
        const b = await tryBind();
        if (b.won) { holderKind = undefined; setRole("holder"); return; }
        if (closed) return;
        if (b.errno !== "EADDRINUSE") {
          if (!loggedBindErrors.has(b.errno)) {
            loggedBindErrors.add(b.errno);
            log(bindFailure(b.errno, host, port, brandPrefix));
          }
          setRole("taken", b.errno);
          break;
        }
      }
      const p = await probe();
      if (closed) return;
      if (p.kind === "forwarder") { holderKind = p.holder; setRole("forwarder"); watchHolder(); return; }
      if (p.kind === "not_shared" || p.kind === "taken") { setRole(p.kind); break; }
      // Nobody answers: the holder is going or not up yet. Try again after a short wait.
      if (!cloud && i >= 5) { setRole("taken"); break; }
      await sleep(cloud ? Math.min(100 * 2 ** i, retryMs) : jitter());
    }
    if (closed) return;
    // taken / not_shared: retry every retryMs, and at once when the port frees.
    timer = setTimeout(reelect, retryMs);
    watchHolder();
  }

  function reelect() {
    if (closed) return Promise.resolve();
    electing ??= elect().finally(() => { electing = null; });
    return electing;
  }

  async function forwardOnce(type, payload, timeoutMs) {
    const limitMs = timeoutMs + forwardGraceMs + startWaitMs;
    const r = await bridgeRequest({
      port, host, method: "POST", path: "/bridge/forward",
      headers: { "x-mcp-token": machineToken },
      body: JSON.stringify({ type, payload, timeout_ms: timeoutMs }),
      timeoutMs: limitMs,
      track: requests,
    });
    if (r.error) {
      if (!r.sent) return { refused: true };
      if (r.error.code === "TIMEOUT") {
        const s = Number((limitMs / 1000).toFixed(1));
        return { result: { error: `The Blender server on port ${port} didn't answer within ${s} s. It may have run: blender_scene list before trying again.`, code: "OUTCOME_UNKNOWN" } };
      }
      if (!closed && role === "forwarder") { setRole("starting"); clearTimeout(timer); timer = setTimeout(reelect, jitter()); }
      return { result: bridgeMessage("OUTCOME_UNKNOWN", port) };
    }
    if (r.status === 401) return { result: bridgeMessage("BRIDGE_TOKEN_MISMATCH", port) };
    if (r.status === 403 && r.json && r.json.code === "NOT_SHARED") return { result: bridgeMessage("BRIDGE_NOT_SHARED", port) };
    if (r.status !== 200 || !r.json) return { result: { error: `The Blender server on port ${port} answered HTTP ${r.status}.` } };
    return { result: r.json };
  }

  async function submit(type, payload, timeoutMs = 30_000) {
    // A refused connection sent nothing: re-elect and send again (twice at most).
    for (let attempt = 0; attempt < 3; attempt++) {
      await waitForRole(settleMs);
      if (closed) return { ...OUTCOME_UNKNOWN };
      if (role === "holder") return bridge.submit(type, payload, timeoutMs);
      if (role === "taken") return bridgeMessage("BRIDGE_TAKEN", port, bindErrno);
      if (role === "not_shared") return bridgeMessage("BRIDGE_NOT_SHARED", port);
      if (role === "starting") break;
      const out = await forwardOnce(type, payload, timeoutMs);
      if (!out.refused) return out.result;
      if (role === "forwarder") setRole("starting");
      reelect();
    }
    return cloud
      ? bridgeMessage("BRIDGE_DOWN", port)
      : { error: `No Blender bridge answers on port ${port} yet. Try again in a few seconds.`, code: "BRIDGE_DOWN" };
  }

  async function status() {
    const idle = { pluginConnected: false, ready: false, msSinceLastPoll: null, queued: 0, inFlight: 0 };
    if (role === "holder" && bridge) return { ...bridge.getStatus(), bridge: { role, holder: "session" } };
    if (role === "forwarder") {
      const r = await bridgeRequest({ port, host, path: "/bridge/status", headers: { "x-mcp-token": machineToken }, timeoutMs: probeTimeoutMs });
      if (!r.error && r.status === 200 && r.json) {
        const { holder, ...s } = r.json;
        return { ...s, bridge: { role, holder: holder ?? holderKind } };
      }
      return { ...idle, bridge: { role, holder: holderKind } };
    }
    return { ...idle, bridge: { role, ...(bindErrno && { errno: bindErrno }) } };
  }

  async function close() {
    if (closed) return;
    closed = true;
    stopWatching();
    for (const w of roleWaiters) w();
    for (const w of sleepers) w();
    for (const req of requests) req.destroy();
    await electing;
    if (bridge) { const b = bridge; bridge = null; await b.close(); }
  }

  reelect();

  return {
    submit,
    status,
    get role() { return role; },
    close,
  };
}

/**
 * The companion's hold on the bridge port (holder "companion"). While another
 * holds it, the port is bound 50 ms after that one closes (a bare connection
 * to it tells), and every retryMs; it never forwards. stop() frees the port.
 * Its lines go to `log` (the companion's own log; console.error by default).
 * `headless`: the windowless Blender to start while it holds the port.
 */
export function holdBridge({ port, host = "127.0.0.1", addonToken = "", machineToken, retryMs = 5_000, brandPrefix = "[blender-mcp]", log = console.error, headless = null, addonReturnMs = ADDON_RETURN_MS } = {}) {
  let held = null, timer = null, stopped = false, binding = null, stopping = null, watch = null;
  const logged = new Set(["EADDRINUSE"]);
  const retry = () => {
    clearTimeout(timer);
    watch?.destroy();
    watch = null;
    if (!stopped) binding = bind();
  };
  const bind = async () => {
    const b = createBlenderBridge({ port, host, addonToken, machineToken, holder: "companion", brandPrefix, log, headless, addonReturnMs });
    const r = await b.listen();
    if (r.won && !stopped) { held = b; return; }
    await b.close();
    if (stopped) return;
    if (!logged.has(r.errno)) {
      logged.add(r.errno);
      log(bindFailure(r.errno, host, port, brandPrefix));
    }
    timer = setTimeout(retry, retryMs);
    if (r.errno === "EADDRINUSE") {
      const socket = net.connect({ port, host });
      let connected = false; // one that never connected waits for the timer: no tight loop
      socket.on("connect", () => { connected = true; });
      socket.on("error", () => {});
      socket.on("close", () => { if (watch === socket && connected) setTimeout(() => { if (watch === socket) retry(); }, 50); });
      watch = socket;
    }
  };
  binding = bind();
  return {
    get holding() { return held !== null; },
    stop() {
      stopping ??= (async () => {
        stopped = true;
        clearTimeout(timer);
        watch?.destroy();
        watch = null;
        await binding;
        if (!held) return;
        const b = held;
        held = null;
        await b.close();
      })();
      return stopping;
    },
  };
}
