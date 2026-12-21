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
          console.error(`late result for ${id}, op may have completed plugin-side`);
        }
        sendJson(res, 200, '{"ok":true}');
      }, { maxBodyBytes, bodyTimeoutMs });
      return;
    }

    if (req.method === "POST" && url.pathname === "/submit") {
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
      if (!bridgeAuth(req, res)) return;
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
        console.error(`${brandPrefix} bridge on ${host}:${httpServer.address().port} (${holder}) — Host-checked${addonToken ? ", add-on token set" : ""}${machineToken ? ", shared" : ", not shared"}.`);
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
