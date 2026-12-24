// Several Blender servers on one bridge port (blender/lib/bridge.mjs
// shareBlenderBridge). Every instance in a test shares one freePort(); a fake
// add-on polls whoever holds the port, one command at a time like the real one.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { shareBlenderBridge, createBlenderBridge, holdBridge } from "../../../blender/lib/bridge.mjs";
import { freePort } from "../helpers/free-port.mjs";

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  while (!(await fn())) {
    if (Date.now() > end) throw new Error("condition not met in time");
    await delay(10);
  }
}

// One HTTP request without keep-alive, so nothing lingers between holders.
function request(port, { method = "GET", path, body, headers = {} }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path, agent: false, headers: { Host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => resolve({ status: res.statusCode, body: data }));
      res.on("error", reject);
    });
    req.on("error", reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

// handle(cmd) returns the result, or a promise of it (the add-on is busy until then).
function fakeAddon(port, handle = (cmd) => ({ ok: true, tag: cmd.payload.tag })) {
  const seen = [];
  let running = 0, maxRunning = 0, stopped = false;
  const loop = (async () => {
    while (!stopped) {
      let cmd;
      try {
        const r = await request(port, { path: "/poll", headers: { "Content-Type": "application/json" } });
        cmd = r.status === 200 ? JSON.parse(r.body || "{}") : {};
      } catch { await delay(20); continue; }
      if (!cmd.id) continue;
      seen.push(cmd);
      running++; maxRunning = Math.max(maxRunning, running);
      const result = await handle(cmd);
      running--;
      try {
        await request(port, { method: "POST", path: `/result/${cmd.id}`, body: JSON.stringify(result), headers: { "Content-Type": "application/json" } });
      } catch {}
    }
  })();
  return {
    seen,
    get maxRunning() { return maxRunning; },
    async stop() { stopped = true; await loop; },
  };
}

function share(port, opts = {}) {
  return shareBlenderBridge({ port, machineToken: "m", ...opts });
}

async function holderAndForwarder(port, opts = {}) {
  const a = share(port);
  await until(() => a.role === "holder");
  const b = share(port, opts);
  await until(() => b.role === "forwarder");
  return { a, b };
}

async function closeAll(...things) {
  for (const t of things) if (t) await (t.stop ? t.stop() : t.close());
}

test("the second server forwards through the first", async () => {
  const port = await freePort();
  const { a, b } = await holderAndForwarder(port);
  const addon = fakeAddon(port);
  try {
    const r = await b.submit("blender_scene", { action: "list", tag: "B" }, 5000);
    assert.deepEqual(r, { ok: true, tag: "B" });
    assert.equal(addon.seen.length, 1);
    assert.equal(addon.seen[0].type, "blender_scene");
  } finally {
    await closeAll(b, a, addon);
  }
});

test("three sessions take turns", async () => {
  const port = await freePort();
  const { a, b } = await holderAndForwarder(port);
  const c = share(port);
  await until(() => c.role === "forwarder");
  const addon = fakeAddon(port, async (cmd) => { await delay(50); return { tag: cmd.payload.tag }; });
  try {
    const results = await Promise.all([
      a.submit("blender_scene", { tag: "A" }, 5000),
      b.submit("blender_scene", { tag: "B" }, 5000),
      c.submit("blender_scene", { tag: "C" }, 5000),
    ]);
    assert.deepEqual(results, [{ tag: "A" }, { tag: "B" }, { tag: "C" }]);
    assert.equal(addon.seen.length, 3);
    assert.equal(addon.maxRunning, 1);
  } finally {
    await closeAll(c, b, a, addon);
  }
});

test("the holder ends: a forwarder takes the port and the add-on follows", async () => {
  const port = await freePort();
  const { a, b } = await holderAndForwarder(port);
  const addon = fakeAddon(port);
  try {
    await a.close();
    await until(() => b.role === "holder", 2000);
    const r = await b.submit("blender_scene", { tag: "after" }, 5000);
    assert.deepEqual(r, { ok: true, tag: "after" });
  } finally {
    await closeAll(b, a, addon);
  }
});

test("the holder ends during a command", async () => {
  const port = await freePort();
  const { a, b } = await holderAndForwarder(port);
  let release;
  const held = new Promise((r) => (release = r));
  const addon = fakeAddon(port, async (cmd) => { if (cmd.payload.tag === "long") await held; return { tag: cmd.payload.tag }; });
  try {
    const pending = b.submit("blender_export", { action: "export", tag: "long" }, 10000);
    await until(() => addon.seen.length === 1);
    await a.close();
    const r = await pending;
    assert.equal(r.code, "OUTCOME_UNKNOWN");
    assert.equal(r.error, `The Blender server that held port ${port} ended during this command. It may have run: blender_scene list before trying again.`);
    await until(() => b.role === "holder", 2000);
    release(); // the add-on's late result goes to B, which drops it
    await delay(100);
    const st = await b.status();
    assert.equal(st.queued, 0);
    assert.equal(st.inFlight, 0);
    assert.equal(addon.seen.length, 1); // never sent again
  } finally {
    release();
    await closeAll(b, a, addon);
  }
});

test("a connection refused is sent once more", async () => {
  const port = await freePort();
  const { a, b } = await holderAndForwarder(port, { watchPort: false });
  const addon = fakeAddon(port);
  try {
    await a.close();
    assert.equal(b.role, "forwarder"); // it didn't notice
    const r = await b.submit("blender_scene", { tag: "once" }, 5000);
    assert.deepEqual(r, { ok: true, tag: "once" });
    assert.equal(b.role, "holder");
    await delay(100);
    assert.equal(addon.seen.filter((c) => c.payload.tag === "once").length, 1);
  } finally {
    await closeAll(b, a, addon);
  }
});

function plainServer(port, handler) {
  const s = http.createServer(handler);
  return new Promise((resolve) => s.listen(port, "127.0.0.1", () => resolve(s)));
}
function stopPlain(s) {
  return new Promise((resolve) => { s.close(() => resolve()); s.closeAllConnections(); });
}

test("another program on the port", async () => {
  const port = await freePort();
  const other = await plainServer(port, (req, res) => { res.writeHead(404); res.end(); });
  const b = share(port);
  try {
    await until(() => b.role === "taken");
    const t0 = Date.now();
    const r = await b.submit("blender_scene", {}, 5000);
    assert.ok(Date.now() - t0 < 100, `took ${Date.now() - t0} ms`);
    assert.deepEqual(r, {
      error: `Port ${port} is used by another program, not a Gaxia Blender server. Close it, or set BLENDER_MCP_PORT for every session and the add-on.`,
      code: "BRIDGE_TAKEN",
    });
    const st = await b.status();
    assert.equal(st.bridge.role, "taken");
    await stopPlain(other);
    await until(() => b.role === "holder", 2000);
  } finally {
    await closeAll(b);
    if (other.listening) await stopPlain(other);
  }
});

test("an older Gaxia server on the port", async () => {
  const notShared = (port) => ({
    error: `Another Blender server holds port ${port} and doesn't share it: an older Gaxia RBX Tools, or one without the machine token. Close the Claude session that started first, or update its plugin; this one takes the port over when it ends.`,
    code: "BRIDGE_NOT_SHARED",
  });
  const port = await freePort();
  const older = await plainServer(port, (req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(req.url === "/health" ? '{"ok":true,"queued":0,"inFlight":0}' : "{}");
  });
  const b = share(port);
  try {
    await until(() => b.role === "not_shared");
    assert.deepEqual(await b.submit("blender_scene", {}, 5000), notShared(port));
  } finally {
    await closeAll(b);
    await stopPlain(older);
  }

  const port2 = await freePort();
  const a = share(port2, { machineToken: "" });
  await until(() => a.role === "holder");
  const c = share(port2);
  try {
    await until(() => c.role === "not_shared");
    assert.deepEqual(await c.submit("blender_scene", {}, 5000), notShared(port2));
  } finally {
    await closeAll(c, a);
  }
});

test("another machine token", async () => {
  const port = await freePort();
  const a = share(port, { machineToken: "m1" });
  await until(() => a.role === "holder");
  const b = share(port, { machineToken: "m2" });
  try {
    await until(() => b.role === "forwarder");
    assert.deepEqual(await b.submit("blender_scene", {}, 5000), {
      error: `The Blender server on port ${port} has another machine token. Give every session the same ROBLOX_MCP_TOKEN, or none.`,
      code: "BRIDGE_TOKEN_MISMATCH",
    });
  } finally {
    await closeAll(b, a);
  }
});

test("a cloud child never takes the port", async () => {
  const port = await freePort();
  const b = share(port, { cloud: true, settleMs: 300 });
  try {
    const r = await b.submit("blender_scene", {}, 5000);
    assert.deepEqual(r, {
      error: `No Blender bridge answers on port ${port}. The companion keeps it up: check that it runs.`,
      code: "BRIDGE_DOWN",
    });
    await delay(200);
    // Nothing listens: this test can bind the port itself.
    const probe = net.createServer();
    await new Promise((resolve, reject) => { probe.once("error", reject); probe.listen(port, "127.0.0.1", resolve); });
    await new Promise((resolve) => probe.close(resolve));
  } finally {
    await closeAll(b);
  }
});

test("a cloud child forwards to a holder", async () => {
  const port = await freePort();
  const a = share(port);
  await until(() => a.role === "holder");
  const b = share(port, { cloud: true });
  const addon = fakeAddon(port);
  try {
    await until(() => b.role === "forwarder");
    assert.deepEqual(await b.submit("blender_scene", { tag: "cloud" }, 5000), { ok: true, tag: "cloud" });
  } finally {
    await closeAll(b, a, addon);
  }
});

test("status from a forwarder", async () => {
  const port = await freePort();
  const token = "machine-token-secret-123";
  const a = share(port, { machineToken: token });
  await until(() => a.role === "holder");
  const b = share(port, { machineToken: token });
  await until(() => b.role === "forwarder");
  const addon = fakeAddon(port);
  try {
    await until(async () => (await b.status()).pluginConnected === true);
    const st = await b.status();
    assert.deepEqual(st.bridge, { role: "forwarder", holder: "session" });
    assert.equal(st.queued, 0);
    assert.ok(!JSON.stringify(st).includes(token));
    const own = await a.status();
    assert.deepEqual(own.bridge, { role: "holder", holder: "session" });
  } finally {
    await closeAll(b, a, addon);
  }
});

test("/submit and /bridge/forward refuse browser requests", async () => {
  const bridge = createBlenderBridge({ port: 0, machineToken: "m" });
  await bridge.listen();
  const port = bridge.httpServer.address().port;
  const body = JSON.stringify({ type: "blender_scene", payload: {} });
  try {
    for (const path of ["/submit", "/bridge/forward"]) {
      const token = path === "/bridge/forward" ? { "x-mcp-token": "m" } : {};
      const plain = await request(port, { method: "POST", path, body, headers: { "Content-Type": "text/plain", ...token } });
      assert.equal(plain.status, 415, `${path} text/plain`);
      const none = await request(port, { method: "POST", path, body, headers: { ...token } });
      assert.equal(none.status, 415, `${path} no content-type`);
      const origin = await request(port, { method: "POST", path, body, headers: { "Content-Type": "application/json", Origin: "https://example.com", ...token } });
      assert.equal(origin.status, 403, `${path} with Origin`);
    }
    assert.equal(bridge.getStatus().queued, 0); // nothing was queued
    // A JSON request without Origin still works (charset allowed).
    const ok = request(port, { method: "POST", path: "/submit", body, headers: { "Content-Type": "application/json; charset=utf-8" } });
    await until(() => bridge.getStatus().queued === 1);
    const r = await request(port, { path: "/poll" });
    const cmd = JSON.parse(r.body);
    await request(port, { method: "POST", path: `/result/${cmd.id}`, body: '{"done":true}', headers: { "Content-Type": "application/json" } });
    assert.deepEqual(JSON.parse((await ok).body), { done: true });
  } finally {
    await bridge.close();
  }
});

test("a holder silent past the forwarder's own time limit: OUTCOME_UNKNOWN, may have run", async () => {
  const port = await freePort();
  // A sharing holder that takes the command and never answers it.
  const silent = await plainServer(port, (req, res) => {
    if (req.url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end('{"ok":true,"role":"blender-bridge","proto":1,"holder":"session","features":["forward"]}');
    }
  });
  const b = share(port, { forwardGraceMs: 100, startWaitMs: 0 });
  try {
    await until(() => b.role === "forwarder");
    const r = await b.submit("blender_scene", { action: "list" }, 100);
    assert.equal(r.code, "OUTCOME_UNKNOWN");
    assert.match(r.error, new RegExp(`port ${port}`));
    assert.match(r.error, /may have run: blender_scene list before trying again/);
  } finally {
    await closeAll(b);
    await stopPlain(silent);
  }
});

test("a bind error other than EADDRINUSE is logged once; EACCES says Windows reserves the port", async (t) => {
  const port = await freePort();
  const lines = [];
  t.mock.method(console, "error", (line) => lines.push(String(line)));
  // Every listen fails as on a port in a Windows excluded range.
  t.mock.method(http.Server.prototype, "listen", function () {
    process.nextTick(() => this.emit("error", Object.assign(new Error("listen EACCES"), { code: "EACCES" })));
    return this;
  });
  const b = share(port, { retryMs: 30 });
  try {
    await until(() => b.role === "taken");
    await delay(300); // several retries
    const bindLines = lines.filter((l) => l.includes("cannot bind"));
    assert.equal(bindLines.length, 1, JSON.stringify(lines));
    assert.match(bindLines[0], /Windows reserves/);
    const r = await b.submit("blender_scene", {}, 5000);
    assert.equal(r.code, "BRIDGE_TAKEN");
    assert.match(r.error, new RegExp(`Windows reserves port ${port}`));
    assert.doesNotMatch(r.error, /another program/);
    assert.equal((await b.status()).bridge.errno, "EACCES");
  } finally {
    await closeAll(b);
  }
});

test("holdBridge: an EACCES bind is logged once and retried", async (t) => {
  const port = await freePort();
  const lines = [];
  t.mock.method(console, "error", (line) => lines.push(String(line)));
  const listen = t.mock.method(http.Server.prototype, "listen", function () {
    process.nextTick(() => this.emit("error", Object.assign(new Error("listen EACCES"), { code: "EACCES" })));
    return this;
  });
  const h = holdBridge({ port, machineToken: "m", retryMs: 30 });
  try {
    await delay(300);
    assert.equal(h.holding, false);
    assert.ok(listen.mock.callCount() >= 3, `${listen.mock.callCount()} binds`);
    const bindLines = lines.filter((l) => l.includes("cannot bind"));
    assert.equal(bindLines.length, 1, JSON.stringify(lines));
    assert.match(bindLines[0], /Windows reserves/);
  } finally {
    await h.stop();
  }
});

test("holdBridge and shareBlenderBridge log through the log they are given", async (t) => {
  const port = await freePort();
  const consoleLines = [];
  t.mock.method(console, "error", (line) => consoleLines.push(String(line)));
  t.mock.method(http.Server.prototype, "listen", function () {
    process.nextTick(() => this.emit("error", Object.assign(new Error("listen EACCES"), { code: "EACCES" })));
    return this;
  });
  const held = [], shared = [];
  const h = holdBridge({ port, machineToken: "m", retryMs: 30, log: (line) => held.push(line) });
  const b = share(port, { retryMs: 30, log: (line) => shared.push(line) });
  try {
    await until(() => b.role === "taken");
    await delay(100);
    assert.equal(held.filter((l) => /Windows reserves/.test(l)).length, 1, JSON.stringify(held));
    assert.equal(shared.filter((l) => /Windows reserves/.test(l)).length, 1, JSON.stringify(shared));
    assert.deepEqual(consoleLines, []);
  } finally {
    await h.stop();
    await closeAll(b);
  }
});
