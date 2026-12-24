// The Blender bridge that other Gaxia Blender servers can send commands
// through (blender/lib/bridge.mjs). A fake add-on polls /poll and posts
// /result/<id>, one command at a time like the real one. Port 0 only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createBlenderBridge, forwardTimeout, FORWARD_MAX_MS } from "../../../blender/lib/bridge.mjs";

async function start(opts = {}) {
  const bridge = createBlenderBridge({ port: 0, ...opts });
  const r = await bridge.listen();
  assert.deepEqual(r, { won: true });
  return { bridge, base: `http://127.0.0.1:${bridge.httpServer.address().port}` };
}

async function poll(base, token) {
  const r = await fetch(`${base}/poll`, { headers: token ? { "x-mcp-token": token } : {} });
  return { status: r.status, body: await r.json() };
}

async function postResult(base, id, result, token) {
  const r = await fetch(`${base}/result/${id}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { "x-mcp-token": token } : {}) },
    body: JSON.stringify(result),
  });
  assert.equal(r.status, 200);
  await r.text();
}

function forward(base, body, token, signal) {
  return fetch(`${base}/bridge/forward`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token !== undefined ? { "x-mcp-token": token } : {}) },
    body: JSON.stringify(body),
    signal,
  });
}

async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error("condition not met in time");
    await new Promise((r) => setTimeout(r, 10));
  }
}

test("the add-on routes work as before", async () => {
  const { bridge, base } = await start({ addonToken: "a" });
  try {
    const denied = await poll(base);
    assert.equal(denied.status, 401);

    const pending = bridge.submit("blender_scene", { action: "list" }, 5000);
    const { status, body: cmd } = await poll(base, "a");
    assert.equal(status, 200);
    assert.equal(typeof cmd.id, "string");
    assert.equal(cmd.type, "blender_scene");
    assert.equal(cmd.payload.action, "list");
    assert.equal(typeof cmd.payload.timeout_s, "number");
    await postResult(base, cmd.id, { objects: [] }, "a");
    assert.deepEqual(await pending, { objects: [] });

    const st = await (await fetch(`${base}/connection_status`)).json();
    assert.equal(st.pluginConnected, true);
    assert.equal(st.queued, 0);
    assert.equal(st.inFlight, 0);
  } finally {
    await bridge.close();
  }
});

test("health says who holds the port", async () => {
  const { bridge, base } = await start({ holder: "companion", machineToken: "m", addonToken: "a" });
  try {
    const r = await fetch(`${base}/health`);
    assert.equal(r.status, 200);
    const h = await r.json();
    assert.deepEqual(h, { ok: true, role: "blender-bridge", proto: 1, holder: "companion", features: ["forward"], queued: 0, inFlight: 0 });
  } finally {
    await bridge.close();
  }
  const b2 = await start({ machineToken: "" });
  try {
    const h = await (await fetch(`${b2.base}/health`)).json();
    assert.equal(h.holder, "session");
    assert.deepEqual(h.features, []);
  } finally {
    await b2.bridge.close();
  }
});

test("forward needs the machine token", async () => {
  const { bridge, base } = await start({ machineToken: "m", addonToken: "a" });
  try {
    const body = { type: "blender_scene", payload: { action: "list" }, timeout_ms: 1000 };
    for (const token of [undefined, "wrong", "a"]) {
      const r = await forward(base, body, token);
      assert.equal(r.status, 401, `token ${token}`);
      await r.text();
    }
    const bad = await forward(base, { payload: {} }, "m");
    assert.equal(bad.status, 400);
    await bad.text();
    const st = await fetch(`${base}/bridge/status`);
    assert.equal(st.status, 401);
    await st.text();
    const ok = await (await fetch(`${base}/bridge/status`, { headers: { "x-mcp-token": "m" } })).json();
    assert.equal(ok.holder, "session");
    assert.equal(ok.queued, 0);
  } finally {
    await bridge.close();
  }
  const b2 = await start({ machineToken: "" });
  try {
    const r = await forward(b2.base, { type: "blender_scene", payload: {} }, "");
    assert.equal(r.status, 403);
    assert.equal((await r.json()).code, "NOT_SHARED");
  } finally {
    await b2.bridge.close();
  }
});

test("forward runs a command and answers its result", async () => {
  assert.equal(FORWARD_MAX_MS, 180_000);
  assert.equal(forwardTimeout(999999), 180000);
  assert.equal(forwardTimeout(10), 1000);
  assert.equal(forwardTimeout("x"), 30000);
  assert.equal(forwardTimeout(undefined), 30000);
  assert.equal(forwardTimeout(5000), 5000);

  const { bridge, base } = await start({ machineToken: "m", addonToken: "a" });
  try {
    const res = forward(base, { type: "blender_model", payload: { action: "create" }, timeout_ms: 5000 }, "m");
    const { body: cmd } = await poll(base, "a");
    assert.equal(cmd.type, "blender_model");
    assert.equal(cmd.payload.action, "create");
    assert.equal(typeof cmd.payload.timeout_s, "number");
    await postResult(base, cmd.id, { name: "Cube" }, "a");
    const r = await res;
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { name: "Cube" });
  } finally {
    await bridge.close();
  }
});

test("commands run one at a time in arrival order", async () => {
  const { bridge, base } = await start({ machineToken: "m" });
  try {
    const a = bridge.submit("blender_scene", { tag: "A" }, 5000);
    await until(() => bridge.getStatus().queued === 1);
    const b = forward(base, { type: "blender_scene", payload: { tag: "B" }, timeout_ms: 5000 }, "m");
    await until(() => bridge.getStatus().queued === 2);
    const c = forward(base, { type: "blender_scene", payload: { tag: "C" }, timeout_ms: 5000 }, "m");
    await until(() => bridge.getStatus().queued === 3);

    const seen = [];
    for (let i = 0; i < 3; i++) {
      const { body: cmd } = await poll(base);
      seen.push(cmd.payload.tag);
      assert.equal(bridge.getStatus().inFlight, 3 - i);
      await postResult(base, cmd.id, { tag: cmd.payload.tag });
    }
    assert.deepEqual(seen, ["A", "B", "C"]);
    assert.deepEqual(await a, { tag: "A" });
    assert.deepEqual(await (await b).json(), { tag: "B" });
    assert.deepEqual(await (await c).json(), { tag: "C" });
  } finally {
    await bridge.close();
  }
});

test("a queued forward whose caller hangs up never runs", async () => {
  const { bridge, base } = await start({ machineToken: "m", pollTimeoutMs: 100 });
  try {
    const a = bridge.submit("blender_scene", { tag: "A" }, 5000);
    const { body: cmdA } = await poll(base); // the add-on holds A
    assert.equal(cmdA.payload.tag, "A");

    const ac = new AbortController();
    const b = forward(base, { type: "blender_scene", payload: { tag: "B" }, timeout_ms: 5000 }, "m", ac.signal);
    await until(() => bridge.getStatus().queued === 1);
    ac.abort();
    await assert.rejects(b);
    await until(() => bridge.getStatus().queued === 0 && bridge.getStatus().inFlight === 1);

    await postResult(base, cmdA.id, { tag: "A" });
    assert.deepEqual(await a, { tag: "A" });
    const next = await poll(base);
    assert.deepEqual(next.body, {});
  } finally {
    await bridge.close();
  }
});

test("waiting behind another command is QUEUE_TIMEOUT", async () => {
  const { bridge, base } = await start({ pollTimeoutMs: 100 });
  try {
    const a = bridge.submit("blender_scene", { tag: "A" }, 5000);
    const { body: cmdA } = await poll(base); // the add-on holds A
    const b = await bridge.submit("blender_scene", { tag: "B" }, 100);
    assert.equal(b.code, "QUEUE_TIMEOUT");
    assert.equal(b.error, "Waited 0.1 s behind other Blender commands; nothing ran.");
    await postResult(base, cmdA.id, { tag: "A" });
    assert.deepEqual(await a, { tag: "A" });
    assert.deepEqual((await poll(base)).body, {});
  } finally {
    await bridge.close();
  }
  const b2 = await start();
  try {
    const r = await b2.bridge.submit("blender_scene", {}, 100);
    assert.deepEqual(r, { error: "timeout after 100ms — is the [blender-mcp] plugin/addon connected?" });
    assert.equal(b2.bridge.getStatus().queued, 0);
  } finally {
    await b2.bridge.close();
  }
});

test("a taken port is reported, not fatal", async () => {
  const { bridge } = await start();
  const second = createBlenderBridge({ port: bridge.httpServer.address().port });
  try {
    assert.deepEqual(await second.listen(), { won: false, errno: "EADDRINUSE" });
  } finally {
    await second.close();
    await bridge.close();
  }
});

test("close settles waiting callers", async () => {
  const { bridge, base } = await start();
  const port = bridge.httpServer.address().port;
  const a = bridge.submit("blender_export", { action: "export" }, 5000);
  const { body: cmd } = await poll(base); // delivered, never answered
  assert.equal(cmd.type, "blender_export");
  await bridge.close();
  assert.deepEqual(await a, {
    error: "The Blender bridge closed during this command. It may have run: blender_scene list before trying again.",
    code: "OUTCOME_UNKNOWN",
  });
  const again = createBlenderBridge({ port });
  try {
    assert.deepEqual(await again.listen(), { won: true });
  } finally {
    await again.close();
  }
});
