/**
 * server/test/broker/broker-companion.test.mjs
 * The companion's mailbox in the broker: the companion reports its state and
 * collects the panel's requests; the panel reads the state and leaves requests.
 * Ephemeral port, fake clock; never 8765/8766.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createRegistry } from "../../lib/broker/registry.mjs";
import { createBrokerCore } from "../../lib/broker/broker-core.mjs";

function startCore(opts = {}) {
  let t = 1_000_000;
  const clock = { read: () => t, adv: (d) => (t += d) };
  const registry = createRegistry({ now: clock.read, thresholds: {} });
  const core = createBrokerCore({ registry, now: clock.read, authToken: opts.authToken || "", brandPrefix: "[test-broker]" });
  return new Promise((resolve) => {
    core.httpServer.listen(0, "127.0.0.1", () => {
      const { port } = core.httpServer.address();
      resolve({ port, clock, close: () => core.httpServer.close() });
    });
  });
}

function req(port, { method = "GET", path = "/", headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request(
      { host: "127.0.0.1", port, method, path, headers: { Host: `127.0.0.1:${port}`, ...headers } },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => resolve({ status: res.statusCode, body: data }));
      }
    );
    r.on("error", reject);
    if (body !== undefined) r.write(body);
    r.end();
  });
}
const j = (s) => JSON.parse(s);
const AUTH = { "x-mcp-token": "t" };
const JSON_AUTH = { ...AUTH, "content-type": "application/json" };
const report = (port, b) => req(port, { method: "POST", path: "/companion/report", headers: JSON_AUTH, body: JSON.stringify(b) });
const status = (port) => req(port, { path: "/studio/companion", headers: AUTH });
const ask = (port, b) => req(port, { method: "POST", path: "/studio/companion", headers: JSON_AUTH, body: JSON.stringify(b) });

test("every companion route answers 401 without the token", async () => {
  const { port, close } = await startCore({ authToken: "t" });
  try {
    assert.equal((await req(port, { method: "POST", path: "/companion/report", body: "{}" })).status, 401);
    assert.equal((await req(port, { path: "/studio/companion" })).status, 401);
    assert.equal((await req(port, { method: "POST", path: "/studio/companion", body: "{}" })).status, 401);
  } finally { close(); }
});

test("not running before a report and again 10 s after one", async () => {
  const { port, clock, close } = await startCore({ authToken: "t" });
  try {
    assert.deepEqual(j((await status(port)).body), { ok: true, running: false });
    const r = await report(port, { state: "connected", version: "1.0.0", server: "https://x" });
    assert.equal(r.status, 200);
    const s = j((await status(port)).body);
    assert.equal(s.running, true);
    assert.equal(s.state, "connected");
    assert.equal(s.version, "1.0.0");
    clock.adv(9_999);
    assert.equal(j((await status(port)).body).running, true);
    clock.adv(1);
    assert.deepEqual(j((await status(port)).body), { ok: true, running: false });
  } finally { close(); }
});

test("a request reaches the next report exactly once", async () => {
  const { port, close } = await startCore({ authToken: "t" });
  try {
    await report(port, { state: "unpaired", version: "1" });
    const a = await ask(port, { action: "pair", server: "https://x" });
    assert.equal(a.status, 200);
    assert.deepEqual(j(a.body), { ok: true });
    assert.deepEqual(j((await report(port, { state: "pairing", version: "1" })).body), {
      ok: true,
      requests: [{ action: "pair", server: "https://x" }],
    });
    assert.deepEqual(j((await report(port, { state: "pairing", version: "1" })).body), { ok: true, requests: [] });
  } finally { close(); }
});

test("a request needs a running companion and a known action", async () => {
  const { port, clock, close } = await startCore({ authToken: "t" });
  try {
    const none = await ask(port, { action: "pair" });
    assert.equal(none.status, 409);
    assert.equal(j(none.body).code, "COMPANION_NOT_RUNNING");
    await report(port, { state: "unpaired", version: "1" });
    assert.equal((await ask(port, { action: "format" })).status, 400);
    assert.equal((await ask(port, {})).status, 400);
    clock.adv(10_000);
    assert.equal((await ask(port, { action: "cancel" })).status, 409);
    // the refused request was not kept
    assert.deepEqual(j((await report(port, { state: "offline", version: "1" })).body).requests, []);
  } finally { close(); }
});

test("an unknown state is a 400 and unknown or mistyped report fields are not echoed", async () => {
  const { port, close } = await startCore({ authToken: "t" });
  try {
    assert.equal((await report(port, { state: "bogus", version: "1" })).status, 400);
    assert.equal((await report(port, { version: "1" })).status, 400);
    await report(port, {
      state: "pairing", version: "1", server: "https://x", device: "PC", code: "ABCD", pair_url: "https://x/p",
      expires_at: 123, message: "m".repeat(400), token: "rbp_x", extra: "y",
    });
    const s = j((await status(port)).body);
    assert.equal(s.code, "ABCD");
    assert.equal(s.device, "PC");
    assert.equal(s.pair_url, "https://x/p");
    assert.equal(s.expires_at, 123);
    assert.equal(s.message.length, 300);
    assert.equal("token" in s, false);
    assert.equal("extra" in s, false);
    assert.equal(JSON.stringify(s).includes("rbp_x"), false);
    // a field of the wrong type is dropped, not coerced
    await report(port, { state: "pairing", version: "1", expires_at: "soon", code: 5 });
    const t = j((await status(port)).body);
    assert.equal("expires_at" in t, false);
    assert.equal("code" in t, false);
  } finally { close(); }
});

test("waiting requests are capped at 10, oldest dropped, server cut to 300", async () => {
  const { port, close } = await startCore({ authToken: "t" });
  try {
    await report(port, { state: "unpaired", version: "1" });
    for (let i = 0; i < 12; i++) await ask(port, { action: "pair", server: i === 11 ? "s".repeat(400) : `s${i}` });
    const { requests } = j((await report(port, { state: "unpaired", version: "1" })).body);
    assert.equal(requests.length, 10);
    assert.equal(requests[0].server, "s2");
    assert.equal(requests[9].server.length, 300);
    await ask(port, { action: "cancel" });
    const next = j((await report(port, { state: "unpaired", version: "1" })).body).requests;
    assert.deepEqual(next, [{ action: "cancel" }]);
  } finally { close(); }
});

test("a request queued for a companion that then went quiet is dropped, not handed to a later report", async () => {
  const { port, clock, close } = await startCore({ authToken: "t" });
  try {
    await report(port, { state: "connected", version: "1" });
    await ask(port, { action: "unpair" });
    clock.adv(10_000);
    assert.deepEqual(j((await report(port, { state: "unpaired", version: "1" })).body).requests, []);
    // within the fresh window it is still delivered
    await ask(port, { action: "pair" });
    clock.adv(9_999);
    assert.deepEqual(j((await report(port, { state: "unpaired", version: "1" })).body).requests, [{ action: "pair" }]);
  } finally { close(); }
});

test("a body that is not an object is a 400 on both POST routes and the broker keeps answering", async () => {
  const { port, close } = await startCore({ authToken: "t" });
  try {
    await report(port, { state: "unpaired", version: "1" });
    for (const body of ["null", "[]", "5", '"x"']) {
      assert.equal((await req(port, { method: "POST", path: "/companion/report", headers: JSON_AUTH, body })).status, 400, `report ${body}`);
      assert.equal((await req(port, { method: "POST", path: "/studio/companion", headers: JSON_AUTH, body })).status, 400, `studio ${body}`);
    }
    assert.equal(j((await status(port)).body).running, true);
  } finally { close(); }
});

for (const authToken of ["", "t"]) {
  test(`a POST from a web page (Origin header or not application/json) is refused on both routes (token ${authToken ? "set" : "unset"})`, async () => {
    const { port, close } = await startCore({ authToken });
    try {
      assert.equal((await report(port, { state: "unpaired", version: "1" })).status, 200);
      const body = JSON.stringify({ action: "pair", server: "https://evil.example" });
      const tries = [
        { ...AUTH, "content-type": "text/plain" },
        { ...AUTH },
        { ...JSON_AUTH, origin: "https://evil.example" },
        { ...AUTH, "content-type": "application/x-www-form-urlencoded" },
      ];
      for (const headers of tries) {
        const a = await req(port, { method: "POST", path: "/studio/companion", headers, body });
        assert.equal(a.status, 403, JSON.stringify(headers));
        assert.equal(j(a.body).code, "FORBIDDEN_ORIGIN");
        const r = await req(port, { method: "POST", path: "/companion/report", headers, body: JSON.stringify({ state: "unpaired" }) });
        assert.equal(r.status, 403, JSON.stringify(headers));
      }
      // nothing reached the companion; a JSON body with a charset still works
      const ok = await req(port, { method: "POST", path: "/studio/companion", headers: { ...AUTH, "content-type": "application/json; charset=utf-8" }, body });
      assert.equal(ok.status, 200);
      assert.deepEqual(j((await report(port, { state: "unpaired", version: "1" })).body).requests, [{ action: "pair", server: "https://evil.example" }]);
    } finally { close(); }
  });
}
