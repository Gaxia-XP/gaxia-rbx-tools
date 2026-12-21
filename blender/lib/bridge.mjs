/**
 * blender/lib/bridge.mjs
 * The Blender bridge on 127.0.0.1:8766 (BLENDER_MCP_PORT), shared by every
 * Gaxia Blender server on the machine. The add-on keeps its routes (/poll,
 * /result/<id>, /submit, /connection_status) exactly as createBridge serves
 * them; other servers send commands through POST /bridge/forward with the
 * machine token. Commands run one at a time in arrival order. A listen error
 * is returned to the caller, never fatal.
 */
import http from "node:http";
import net from "node:net";
import { randomUUID } from "node:crypto";
import {
  createCommandQueue, readBody, makeHostSet, hostAllowed, attachClientError, tokenGuarded, watchdogBudget,
} from "../../server/lib/http-bridge.mjs";

export const FORWARD_MAX_MS = 180_000;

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
} = {}) {
  const queue = createCommandQueue();
  const inFlight = new Map(); // id -> { resolve, timeout, delivered }
  let lastPollAt = 0;
  let hosts = makeHostSet(host, port);

  function addonPolledRecently() {
    return lastPollAt !== 0 && Date.now() - lastPollAt < addonStaleMs;
  }

  function addonBusy() {
    for (const h of inFlight.values()) if (h.delivered) return true;
    return false;
  }

  // Queue a command; returns its id and a promise of its result.
  function enqueue(type, payload, timeoutMs) {
    payload = watchdogBudget(payload, timeoutMs);
    const id = randomUUID();
    const promise = new Promise((resolve) => {
      const timeout = setTimeout(() => {
        inFlight.delete(id);
        // Still queued with the add-on there: it is busy with other commands.
        if (queue.removePending(id) && (addonPolledRecently() || addonBusy())) {
          resolve({ error: `Waited ${Number((timeoutMs / 1000).toFixed(1))} s behind other Blender commands; nothing ran.`, code: "QUEUE_TIMEOUT" });
        } else {
          resolve({ error: `timeout after ${timeoutMs}ms — is the ${brandPrefix} plugin/addon connected?` });
        }
      }, timeoutMs);
      inFlight.set(id, { resolve, timeout, delivered: false });
    });
    queue.deliverOrQueue({ id, type, payload });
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

  function markDelivered(cmd) {
    const h = inFlight.get(cmd.id);
    if (h) h.delivered = true;
  }

  function getStatus() {
    const sinceLastPoll = lastPollAt === 0 ? null : Date.now() - lastPollAt;
    const pluginConnected = lastPollAt !== 0 && sinceLastPoll < addonStaleMs;
    return {
      pluginConnected,
      ready: pluginConnected && inFlight.size === 0 && queue.pending.length === 0,
      msSinceLastPoll: sinceLastPoll,
      queued: queue.pending.length,
      inFlight: inFlight.size,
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

    if (req.method === "GET" && url.pathname === "/poll") {
      lastPollAt = Date.now();
      if (queue.pending.length > 0) {
        const cmd = queue.pending.shift();
        markDelivered(cmd);
        sendJson(res, 200, cmd);
        return;
      }
      let sent = false;
      let unpark;
      const timer = setTimeout(() => {
        if (sent) return;
        sent = true;
        if (unpark) unpark();
        sendJson(res, 200, "{}");
      }, pollTimeoutMs);
      const waiter = (cmd) => {
        if (sent) return false;
        sent = true;
        clearTimeout(timer);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(cmd));
        markDelivered(cmd);
        return true;
      };
      unpark = queue.parkWaiter(waiter, req, () => clearTimeout(timer));
      return;
    }

    if (req.method === "POST" && url.pathname.startsWith("/result/")) {
      const id = url.pathname.slice("/result/".length);
      readBody(req, res, (body) => {
        const handler = inFlight.get(id);
        if (handler) {
          clearTimeout(handler.timeout);
          inFlight.delete(id);
          try { handler.resolve(JSON.parse(body || "{}")); }
          catch { handler.resolve({ error: "invalid JSON from plugin" }); }
        } else {
          log(`late result for ${id}, op may have completed plugin-side`);
        }
        sendJson(res, 200, '{"ok":true}');
      }, { maxBodyBytes, bodyTimeoutMs });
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
        log(`${brandPrefix} bridge on ${host}:${httpServer.address().port} (${holder}) — Host-checked${addonToken ? ", add-on token set" : ""}${machineToken ? ", shared" : ", not shared"}.`);
        resolve({ won: true });
      };
      httpServer.once("error", onError);
      httpServer.once("listening", onListening);
      httpServer.listen(port, host);
    });
  }

  function close() {
    for (const [id, h] of inFlight) {
      clearTimeout(h.timeout);
      inFlight.delete(id);
      h.resolve({ ...OUTCOME_UNKNOWN });
    }
    queue.pending.length = 0;
    return new Promise((resolve) => {
      if (!httpServer.listening) { resolve(); return; }
      httpServer.close(() => resolve());
      httpServer.closeAllConnections();
    });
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
 * A cloud child (cloud: true) never binds: it only forwards.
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
  forwardGraceMs = 10_000, // a forward's own time limit is its command's plus this
  watchPort = true,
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
  const forwards = new Set(); // open /bridge/forward requests, cut on close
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
    const r = await bridgeRequest({ port, host, path: "/health", timeoutMs: probeTimeoutMs });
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
    const b = createBlenderBridge({ port, host, addonToken, machineToken, brandPrefix, log });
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
    const r = await bridgeRequest({
      port, host, method: "POST", path: "/bridge/forward",
      headers: { "x-mcp-token": machineToken },
      body: JSON.stringify({ type, payload, timeout_ms: timeoutMs }),
      timeoutMs: timeoutMs + forwardGraceMs,
      track: forwards,
    });
    if (r.error) {
      if (!r.sent) return { refused: true };
      if (r.error.code === "TIMEOUT") {
        const s = Number(((timeoutMs + forwardGraceMs) / 1000).toFixed(1));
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
    for (const req of forwards) req.destroy();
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
 */
export function holdBridge({ port, host = "127.0.0.1", addonToken = "", machineToken, retryMs = 5_000, brandPrefix = "[blender-mcp]", log = console.error } = {}) {
  let held = null, timer = null, stopped = false, binding = null, stopping = null, watch = null;
  const logged = new Set(["EADDRINUSE"]);
  const retry = () => {
    clearTimeout(timer);
    watch?.destroy();
    watch = null;
    if (!stopped) binding = bind();
  };
  const bind = async () => {
    const b = createBlenderBridge({ port, host, addonToken, machineToken, holder: "companion", brandPrefix, log });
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
