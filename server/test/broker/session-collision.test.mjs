// Two Claude Code sessions in one folder load the same persisted session id.
// Registering the second must not take the first one's token: the broker
// answers 409 with a fresh id instead, unless the first process is gone.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createRegistry } from "../../lib/broker/registry.mjs";
import { createBrokerCore } from "../../lib/broker/broker-core.mjs";

const SID = "c011c0de-0000-4000-8000-000000000001";

function startBroker(coreOpts = {}) {
  const registry = createRegistry({ now: Date.now, thresholds: {} });
  const core = createBrokerCore({ registry, now: Date.now, brandPrefix: "[collision]", ...coreOpts });
  return new Promise((resolve) => {
    core.httpServer.listen(0, "127.0.0.1", () => {
      resolve({ port: core.httpServer.address().port, close: () => core.httpServer.close() });
    });
  });
}

function post(port, path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({
      host: "127.0.0.1", port, method: "POST", path,
      headers: { Host: `127.0.0.1:${port}`, "Content-Type": "application/json", "x-session-id": SID, ...headers },
    }, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => resolve({ status: res.statusCode, json: data ? JSON.parse(data) : null }));
    });
    r.on("error", reject);
    r.end(JSON.stringify(body));
  });
}

const register = (port, pid, sessionId = SID) =>
  post(port, "/fe/register", { session_id: sessionId, kind: "roblox", label: "same folder", pid, cwd: "C:\\proj" });
const heartbeat = (port, token) =>
  post(port, "/fe/heartbeat", { session_id: SID }, { "x-session-token": token });

test("a second live process with the same session id gets 409 and a new id; the first keeps its token", async () => {
  const { port, close } = await startBroker({ pidAlive: (pid) => pid === 111 || pid === 222 });
  try {
    const a = await register(port, 111);
    assert.equal(a.status, 200);
    const b = await register(port, 222);
    assert.equal(b.status, 409);
    assert.match(b.json.suggested, /^[0-9a-f-]{36}$/);
    assert.notEqual(b.json.suggested, SID);
    assert.equal((await heartbeat(port, a.json.session_token)).status, 200);
    const b2 = await register(port, 222, b.json.suggested);
    assert.equal(b2.status, 200);
    assert.equal((await heartbeat(port, a.json.session_token)).status, 200);
  } finally {
    close();
  }
});

test("the same process registering again keeps its session id", async () => {
  const { port, close } = await startBroker({ pidAlive: () => true });
  try {
    assert.equal((await register(port, 111)).status, 200);
    const again = await register(port, 111);
    assert.equal(again.status, 200);
    assert.equal((await heartbeat(port, again.json.session_token)).status, 200);
  } finally {
    close();
  }
});

test("a restarted session takes over the id when the old process has exited", async () => {
  const { port, close } = await startBroker({ pidAlive: (pid) => pid === 222 });
  try {
    assert.equal((await register(port, 111)).status, 200);
    const restarted = await register(port, 222);
    assert.equal(restarted.status, 200);
    assert.equal((await heartbeat(port, restarted.json.session_token)).status, 200);
  } finally {
    close();
  }
});
