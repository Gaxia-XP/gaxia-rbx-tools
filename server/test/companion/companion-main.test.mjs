// The companion program (companion/main.mjs, pairing.mjs): pairing from the island through
// the broker's mailbox, the single copy held by a pipe, the reports, the log; and the cloud's
// side of it (POST /companion/unpair, revoke-all, stored GIFs). A real cloud app and broker
// on free ports, a pipe name and a temporary folder per test; never 8765/8766.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createCloudApp, createGifShelf } from "../../cloud/app.mjs";
import { createSigner, randomSecret, sha256Hex } from "../../cloud/crypto.mjs";
import { createMemoryStore } from "../../cloud/store-memory.mjs";
import { createRegistry } from "../../lib/broker/registry.mjs";
import { createBrokerCore } from "../../lib/broker/broker-core.mjs";
import { holdBroker } from "../../lib/broker/broker-client.mjs";
import { openSettings } from "../../../companion/settings.mjs";
import { createPairing } from "../../../companion/pairing.mjs";
import { childBrokerEnv, openLog, runCompanion, runMain, VERSION, watchChildren } from "../../../companion/main.mjs";
import { CHILD_SCRIPTS, startChild } from "../../../companion/child.mjs";
import { createBlenderBridge } from "../../../blender/lib/bridge.mjs";

const MACHINE_TOKEN = "machine-token-for-tests";
process.env.ROBLOX_MCP_TOKEN = MACHINE_TOKEN; // loadOrMintMachineToken reads it: no token file is touched
process.env.BLENDER_HEADLESS = "off"; // no test starts a real Blender
for (const name of ["API_KEY", "CREATOR_ID", "CREATOR_TYPE"]) delete process.env[`ROBLOX_OPEN_CLOUD_${name}`]; // no test gets this PC's key

const OWNER = "1001";
const COOKIE_SECRET = "c".repeat(40);
const EXPIRED = "The code expired. Ask for a new one.";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Resolves with what `check` gives once it is truthy. */
async function until(check, what, ms = 20_000) {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > deadline) assert.fail(`timed out waiting for ${what}`);
    await sleep(200);
  }
}

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), "companion-main-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return dir;
}

const newPipe = () => (process.platform === "win32"
  ? `\\\\.\\pipe\\gaxia-companion-test-${randomUUID()}`
  : join(tmpdir(), `gaxia-companion-test-${randomUUID()}.sock`));

/** Send one line on the pipe; resolves with the first line of the answer. */
function ask(pipeName, line) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(pipeName);
    let text = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk) => {
      text += chunk;
      if (text.includes("\n")) {
        socket.end();
        resolve(text.slice(0, text.indexOf("\n")));
      }
    });
    socket.on("error", reject);
    socket.write(`${line}\n`);
  });
}

async function listen(server) {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return server.address().port;
}

async function close(server) {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
}

// ── the pieces ──

async function startCloud(clock = { ahead: 0 }) {
  const store = createMemoryStore();
  await store.upsertUser({ id: OWNER, name: "Maker" }, Date.now());
  const server = http.createServer((req, res) => app.handle(req, res));
  const base = `http://127.0.0.1:${await listen(server)}`;
  const app = createCloudApp({
    store, publicUrl: base, cookieSecret: COOKIE_SECRET, roblox: {}, allowedUserIds: new Set([OWNER]),
    now: () => Date.now() + clock.ahead, log: () => {},
    companionOptions: { pollHoldMs: 100 },
  });
  return { app, base, clock, store, close: async () => { await app.close(); await close(server); } };
}

async function startBroker() {
  const registry = createRegistry({ now: Date.now, thresholds: {} });
  const core = createBrokerCore({ registry, now: Date.now, authToken: MACHINE_TOKEN, brandPrefix: "[test-broker]" });
  const port = await listen(core.httpServer);
  const call = async (method, body) => {
    const res = await fetch(`http://127.0.0.1:${port}/studio/companion`, {
      method, headers: { "x-mcp-token": MACHINE_TOKEN, "content-type": "application/json" },
      body: body && JSON.stringify(body),
    });
    return res.json();
  };
  return {
    port,
    read: () => call("GET"),
    ask: (request) => call("POST", request),
    close: () => close(core.httpServer),
  };
}

/** Everything a test runs, stopped and closed after it in this order: companions first. */
function harness(t) {
  const companions = [];
  const servers = [];
  t.after(async () => {
    for (const c of companions) await c.stop();
    for (const s of servers) await s.close();
  });
  return {
    async cloud(clock) { const c = await startCloud(clock); servers.push(c); return c; },
    async broker() { const b = await startBroker(); servers.push(b); return b; },
    async run(options) {
      const logs = [];
      const companion = await runCompanion({ log: (line) => logs.push(line), ...options });
      companions.push(companion);
      return { companion, logs };
    },
    async main(options) {
      const companion = await runMain(options);
      companions.push(companion);
      return companion;
    },
  };
}

/** A paired device of `kind`, made in the store: { id, token }. */
async function pairInStore(store, kind) {
  const token = randomSecret("rbp");
  const code = sha256Hex(token + "code");
  await store.putPending({ token_hash: sha256Hex(token), code_hash: code, label: "", kind, expires_at: Date.now() + 60_000 });
  const { id } = await store.approvePending(code, OWNER, kind === "companion" ? "Home PC" : "Studio", Date.now());
  return { id, token };
}

/** Post a form as the signed-in owner. */
async function postForm({ base }, path, fields) {
  const cookie = `rbx_s=${createSigner(COOKIE_SECRET).sign({ t: "s", uid: OWNER, name: "Maker", sid: "web" }, Date.now() + 60_000)}`;
  const page = await (await fetch(`${base}/pair`, { headers: { cookie } })).text();
  const csrf = /name="csrf" value="([^"]+)"/.exec(page)[1];
  const res = await fetch(base + path, {
    method: "POST", redirect: "manual", headers: { cookie, origin: base, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ csrf, ...fields }).toString(),
  });
  await res.text();
  return res;
}

async function companionPost({ base }, path, token, body = {}) {
  const res = await fetch(`${base}${path}`, {
    method: "POST", headers: { "content-type": "application/json", ...(token && { "x-mcp-token": token }) }, body: JSON.stringify(body),
  });
  await res.text();
  return res.status;
}

const firstPoll = (token, cloud) => companionPost(cloud, "/companion/poll", token, { boot: "boot-1", poll: 1, ack: 0, version: VERSION });

// ── pairing and the program ──

test("pairs from the island, connects, keeps the token out of reports, log and pipe, and unpairs", async (t) => {
  const h = harness(t);
  const cloud = await h.cloud();
  const broker = await h.broker();
  const settings = openSettings(join(tempDir(t), "companion.json"));
  const reports = [];
  const watched = (url, init) => {
    if (String(url).endsWith("/companion/report")) reports.push(String(init.body));
    return fetch(url, init);
  };
  const pipeName = newPipe();
  const { logs } = await h.run({ settings, brokerPort: broker.port, pipeName, fetch: watched });

  await until(async () => (await broker.read()).state === "unpaired", "the first report");
  assert.deepEqual(await broker.ask({ action: "pair", server: cloud.base }), { ok: true });
  const pairing = await until(async () => {
    const r = await broker.read();
    return r.state === "pairing" && r;
  }, "a code");
  assert.equal(pairing.server, cloud.base);
  assert.equal(pairing.pair_url, `${cloud.base}/pair?code=${pairing.code}`);
  assert.ok(pairing.expires_at > Date.now() && pairing.expires_at <= Date.now() + 10 * 60_000);

  assert.equal((await postForm(cloud, "/pair", { code: pairing.code, name: "Home PC" })).status, 200);
  const connected = await until(async () => {
    const r = await broker.read();
    return r.state === "connected" && r;
  }, "connected");
  assert.equal(connected.device, "Home PC");
  assert.equal(connected.version, VERSION);
  const { token, device } = settings.get();
  assert.match(token, /^rbp_/);
  assert.equal(device, "Home PC");

  const status = JSON.parse(await ask(pipeName, "status"));
  assert.deepEqual(status, { state: "connected", server: cloud.base, device: "Home PC", version: VERSION, sessions: 0, shell: "off", commands: 0, folders: [], holdingBroker: false, holdingBridge: false, pid: process.pid });

  for (const text of [...reports, ...logs, JSON.stringify(status)]) assert.ok(!text.includes(token), `the token leaked: ${text}`);
  for (const line of logs) assert.ok(!line.includes(pairing.code), `the code is in the log: ${line}`);
  assert.equal(logs.filter((line) => line === "state: connected").length, 1);

  assert.deepEqual(await broker.ask({ action: "unpair" }), { ok: true });
  await until(() => logs.includes("unpaired"), "the unpair");
  assert.equal(settings.get().token, undefined);
  assert.equal(await firstPoll(token, cloud), 401);
  await until(async () => (await broker.read()).state === "unpaired", "unpaired in the report");
});

test("pairing again while paired revokes the old device on the old cloud once the new token is saved", async (t) => {
  const h = harness(t);
  const cloud = await h.cloud();
  const broker = await h.broker();
  // the old pairing: this PC's companion on another cloud address
  const oldCloud = await h.cloud();
  const { token: oldToken } = await pairInStore(oldCloud.store, "companion");
  const settings = openSettings(join(tempDir(t), "companion.json"));
  settings.set({ server: oldCloud.base, token: oldToken, device: "Old PC" });
  const { logs } = await h.run({ settings, brokerPort: broker.port, pipeName: newPipe() });

  await until(async () => (await broker.read()).state === "connected", "connected with the old token");
  await broker.ask({ action: "pair", server: cloud.base });
  const pairing = await until(async () => {
    const r = await broker.read();
    return r.state === "pairing" && r;
  }, "a code");
  assert.equal((await postForm(cloud, "/pair", { code: pairing.code, name: "Home PC" })).status, 200);
  await until(async () => (await broker.read()).device === "Home PC", "connected with the new token");
  assert.notEqual(settings.get().token, oldToken);
  await until(async () => (await firstPoll(oldToken, oldCloud)) === 401, "the old device revoked");
  await until(() => logs.includes("the old pairing was revoked"), "the log line");
});

test("an expired code leaves the companion unpaired, with a message", async (t) => {
  const h = harness(t);
  const cloud = await h.cloud();
  const broker = await h.broker();
  const settings = openSettings(join(tempDir(t), "companion.json"));
  await h.run({ settings, brokerPort: broker.port, pipeName: newPipe() });

  await until(async () => (await broker.read()).running, "the first report");
  await broker.ask({ action: "pair", server: cloud.base });
  await until(async () => (await broker.read()).state === "pairing", "a code");
  cloud.clock.ahead = 11 * 60_000;
  const after = await until(async () => {
    const r = await broker.read();
    return r.state === "unpaired" && r;
  }, "the code to expire");
  assert.equal(after.message, EXPIRED);
  assert.equal(after.code, undefined);
  assert.equal(settings.get().token, undefined);
});

test("a paired companion connects at start, and a revoke on the web leaves it revoked", async (t) => {
  const h = harness(t);
  const cloud = await h.cloud();
  const broker = await h.broker();
  const device = await pairInStore(cloud.store, "companion");
  const settings = openSettings(join(tempDir(t), "companion.json"));
  settings.set({ server: cloud.base, token: device.token, device: "Home PC" });
  const { logs } = await h.run({ settings, brokerPort: broker.port, pipeName: newPipe() });
  await until(async () => (await broker.read()).state === "connected", "connected");
  assert.equal((await postForm(cloud, "/devices/revoke", { id: device.id })).status, 302);
  const after = await until(async () => {
    const r = await broker.read();
    return r.state === "revoked" && r;
  }, "revoked");
  assert.match(after.message, /disconnected on the web/);
  assert.equal(settings.get().token, undefined);
  assert.deepEqual(logs.filter((line) => line.startsWith("state:")), ["state: connecting", "state: connected", "state: revoked"]);
});

test("pairing takes https, and http only on this PC", async () => {
  const settings = { get: () => ({}), set: () => assert.fail("nothing is saved"), clearPairing() {} };
  const asked = [];
  const pairing = createPairing({
    settings,
    fetch: async (url) => { asked.push(String(url)); throw new Error("offline"); },
  });
  for (const bad of ["http://example.com", "https://example.com/path", "https://user:pw@example.com", "ftp://example.com", "not a url"]) {
    await pairing.start(bad);
    assert.equal(pairing.report().state, "unpaired", bad);
    assert.match(pairing.report().message, /https:\/\/host/, bad);
  }
  assert.deepEqual(asked, []);
  await pairing.start("http://localhost:4000");
  await pairing.start("https://example.com:8443/");
  assert.deepEqual(asked, ["http://localhost:4000/studio/pair/start", "https://example.com:8443/studio/pair/start"]);
  pairing.cancel();
});

test("a second copy on the same pipe exits and touches nothing; the first still answers, and stop ends it", async (t) => {
  const h = harness(t);
  const broker = await h.broker();
  const pipeName = newPipe();
  const settings = openSettings(join(tempDir(t), "companion.json"));
  const { companion: first } = await h.run({ settings, brokerPort: broker.port, pipeName });
  assert.equal(first.running, true);

  const untouchable = new Proxy({}, { get: () => () => assert.fail("the second copy read the settings") });
  const { companion: second, logs } = await h.run({
    settings: untouchable, brokerPort: broker.port, pipeName, fetch: () => assert.fail("the second copy called out"),
  });
  assert.equal(second.running, false);
  assert.deepEqual(logs, ["another copy is running; this one exits"]);

  const status = JSON.parse(await ask(pipeName, "status"));
  assert.equal(status.state, "unpaired");
  assert.equal(status.version, VERSION);

  assert.equal(await ask(pipeName, "stop"), "ok");
  await first.ended;
  const { companion: third } = await h.run({ settings, brokerPort: broker.port, pipeName });
  assert.equal(third.running, true, "the pipe is free once the first has stopped");
});

test("a broker without the companion routes is logged once and asked less often", async (t) => {
  const h = harness(t);
  const asked = [];
  const old = http.createServer((req, res) => {
    asked.push(req.url);
    req.resume();
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found");
  });
  const port = await listen(old);
  t.after(() => close(old));
  const settings = openSettings(join(tempDir(t), "companion.json"));
  const { logs } = await h.run({ settings, brokerPort: port, pipeName: newPipe() });
  await sleep(3_000);
  const brokerLines = logs.filter((line) => line.startsWith("broker"));
  assert.equal(brokerLines.length, 1, JSON.stringify(logs));
  assert.match(brokerLines[0], /older/);
  assert.deepEqual(asked, ["/companion/report"]);
});

test("a child that ends by itself is logged once with its short id and exit code", async (t) => {
  const dir = tempDir(t);
  const exits = writeScript(dir, "exits.mjs", "process.exit(3);");
  const waits = writeScript(dir, "waits.mjs", "process.stdin.resume();");
  const logs = [];
  const children = watchChildren((line) => logs.push(line));
  const ended = [];
  children.spawnChild({ server: "roblox", session: "abcdefgh-1234-5678", client: "x", onMessage() {}, onExit: (e) => ended.push(e), script: exits });
  assert.equal(children.count(), 1);
  await until(() => ended.length === 1, "the child to end");
  assert.equal(ended[0].code, 3);
  assert.deepEqual(logs, ["child abcdefgh ended by itself (code 3)"]);
  assert.equal(children.count(), 0);

  const child = children.spawnChild({ server: "roblox", session: "zyxwvuts-1234", client: "x", onMessage() {}, onExit: () => assert.fail("stopped, not ended"), script: waits });
  assert.equal(children.count(), 1);
  await child.stop();
  assert.equal(children.count(), 0);
  assert.equal(logs.length, 1);
});

test("a child finds the companion's broker on its port, with its token; the device token stays out", async (t) => {
  const h = harness(t);
  const cloud = await h.cloud();
  const broker = await h.broker();
  const dir = tempDir(t);
  const out = join(dir, "env.json");
  // A child that writes down the environment it got, then waits for its stdin to end.
  const script = writeScript(dir, "env.mjs", `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(out)}, JSON.stringify(process.env));\nprocess.stdin.resume();`);
  const device = await pairInStore(cloud.store, "companion");
  const settings = openSettings(join(dir, "companion.json"));
  settings.set({ server: cloud.base, token: device.token, device: "Home PC" });
  await h.run({ settings, brokerPort: broker.port, pipeName: newPipe(), startChild: (options) => startChild({ ...options, script }) });
  await until(() => cloud.app.companionRelay.online(device.id), "the companion's first poll");

  // A cloud MCP session whose call starts a child; the call itself never gets an answer.
  await cloud.store.addClient({ client_id: "test", secret_hash: "x", name: "Claude", redirect_uris: [] }, Date.now());
  const access = randomSecret("rba");
  await cloud.store.putTokens([{ token_hash: sha256Hex(access), kind: "access", client_id: "test", user_id: OWNER, family_id: "f", expires_at: Date.now() + 3_600_000 }]);
  const client = new Client({ name: "Claude Test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${cloud.base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${access}` } } }));
  t.after(() => client.close().catch(() => {}));
  const stopCall = new AbortController();
  client.callTool({ name: "explore", arguments: { action: "tree" } }, undefined, { signal: stopCall.signal }).catch(() => {});
  t.after(() => stopCall.abort());

  const env = await until(() => existsSync(out) && JSON.parse(readFileSync(out, "utf8")), "the child's environment");
  assert.equal(env.ROBLOX_MCP_PORT, String(broker.port));
  assert.equal(env.ROBLOX_MCP_TOKEN, MACHINE_TOKEN);
  assert.equal(env.ROBLOX_MCP_SESSION_KIND, "cloud");
  for (const [name, value] of Object.entries(env)) assert.ok(!value.includes(device.token), `the device token is in ${name}`);
});

function writeScript(dir, name, text) {
  const file = join(dir, name);
  writeFileSync(file, text);
  return file;
}

test("the log is cut to its last 1 MB when it opens", (t) => {
  const file = join(tempDir(t), "companion.log");
  const line = `${"x".repeat(99)}\n`;
  writeFileSync(file, `first\n${line.repeat(15_000)}`); // 1.5 MB
  const log = openLog(file);
  const size = statSync(file).size;
  assert.ok(size <= 1024 * 1024 && size > 1024 * 1024 - 200, String(size));
  assert.ok(readFileSync(file, "utf8").startsWith("x"), "cut at a line's start");
  log("hello");
  assert.match(readFileSync(file, "utf8"), /\n\d{4}-\d\d-\d\dT[\d:.]+Z hello\n$/);
});

// ── the cloud's side ──

test("POST /companion/unpair revokes the calling companion only", async (t) => {
  const h = harness(t);
  const cloud = await h.cloud();
  const companion = await pairInStore(cloud.store, "companion");
  const studio = await pairInStore(cloud.store, "studio");
  assert.equal(await companionPost(cloud, "/companion/unpair", null), 401);
  assert.equal(await companionPost(cloud, "/companion/unpair", randomSecret("rbp")), 401);
  assert.equal(await companionPost(cloud, "/companion/unpair", studio.token), 403);
  assert.equal(await firstPoll(companion.token, cloud), 200); // its token is now cached
  assert.equal(await companionPost(cloud, "/companion/unpair", companion.token), 200);
  assert.equal(await firstPoll(companion.token, cloud), 401);
  assert.deepEqual(await cloud.store.companionsOf(OWNER), []);
  assert.ok(await cloud.store.deviceByToken(sha256Hex(studio.token)), "the Studio stays paired");
  assert.ok(cloud.store.audit.some((row) => row.kind === "revoke_device" && row.device_id === companion.id));
});

test("revoking every device returns their ids, and the cloud forgets each", async (t) => {
  const h = harness(t);
  const cloud = await h.cloud();
  const companion = await pairInStore(cloud.store, "companion");
  const studio = await pairInStore(cloud.store, "studio");
  const ids = await cloud.store.revokeAllDevices("someone else", Date.now());
  assert.deepEqual(ids, []);

  const other = await startCloud();
  t.after(other.close);
  const a = await pairInStore(other.store, "companion");
  const b = await pairInStore(other.store, "studio");
  assert.deepEqual((await other.store.revokeAllDevices(OWNER, Date.now())).sort(), [a.id, b.id].sort());

  assert.equal(await firstPoll(companion.token, cloud), 200); // cached
  assert.equal((await postForm(cloud, "/devices/revoke-all", {})).status, 302);
  assert.equal(await firstPoll(companion.token, cloud), 401);
  assert.equal(await cloud.store.deviceByToken(sha256Hex(studio.token)), null);
});

test("stored GIFs keep at most 40 and 64 MiB, dropping the oldest", () => {
  const shelf = createGifShelf({ now: Date.now });
  const big = Array.from({ length: 9 }, () => shelf.put(Buffer.alloc(8 * 1024 * 1024)));
  assert.equal(shelf.get(big[0]), null);
  for (const id of big.slice(1)) assert.ok(shelf.get(id));

  const small = Array.from({ length: 41 }, () => shelf.put(Buffer.from("GIF89a")));
  assert.equal(shelf.get(small[0]), null);
  for (const id of small.slice(1)) assert.ok(shelf.get(id));
  for (const id of big) assert.equal(shelf.get(id), null);
});

test("a stored GIF is gone after an hour", () => {
  let t = 0;
  const shelf = createGifShelf({ now: () => t });
  const id = shelf.put(Buffer.from("GIF89a"));
  t = 60 * 60_000 - 1;
  assert.ok(shelf.get(id));
  t = 60 * 60_000;
  assert.equal(shelf.get(id), null);
});

// ── fix round 1: nothing at sign-in may crash or hang the program ──

/** Lines written to console.error while `run` runs. */
async function stderrOf(run) {
  const lines = [];
  const original = console.error;
  console.error = (...args) => lines.push(args.join(" "));
  try { await run(); } finally { console.error = original; }
  return lines;
}

async function freePort() {
  const server = http.createServer();
  const port = await listen(server);
  await new Promise((r) => server.close(r));
  return port;
}

const unreadable = () => {
  const e = new Error("EACCES: permission denied, open 'companion.json'");
  e.code = "EACCES";
  throw e;
};

test("the program's losing copy leaves the log and folder alone; the first cuts its log", async (t) => {
  const h = harness(t);
  const broker = await h.broker();
  const pipeName = newPipe();
  const dir = tempDir(t);
  const first = join(dir, "first");
  mkdirSync(first);
  writeFileSync(join(first, "companion.log"), `old\n${"x".repeat(99)}\n`.repeat(8_000)); // 1.6 MB
  assert.equal((await h.main({ folder: first, pipeName, brokerPort: broker.port })).running, true);
  assert.ok(statSync(join(first, "companion.log")).size < 1024 * 1024 + 1000);
  assert.match(readFileSync(join(first, "companion.log"), "utf8"), /started, version/);

  const big = join(dir, "big");
  mkdirSync(big);
  const text = `old\n${"x".repeat(99)}\n`.repeat(8_000);
  writeFileSync(join(big, "companion.log"), text);
  assert.equal((await h.main({ folder: big, pipeName, brokerPort: broker.port })).running, false);
  const after = readFileSync(join(big, "companion.log"), "utf8");
  assert.ok(after.startsWith(text), "not cut");
  assert.match(after.slice(text.length), /^\S+ another copy is running; this one exits\n$/);

  const none = join(dir, "none");
  assert.equal((await h.main({ folder: none, pipeName, brokerPort: broker.port })).running, false);
  assert.equal(existsSync(none), false);
});

test("the broker the companion holds logs no request lines; others still do", async (t) => {
  const h = harness(t);
  const port = await freePort();
  const settings = openSettings(join(tempDir(t), "companion.json"));
  const pipeName = newPipe();
  const quiet = await stderrOf(async () => {
    await h.run({ settings, brokerPort: port, pipeName });
    await until(async () => JSON.parse(await ask(pipeName, "status")).holdingBroker, "the broker");
    await sleep(2_500); // a report or two
  });
  assert.deepEqual(quiet.filter((line) => line.includes("/companion/report")), []);
  const status = JSON.parse(await ask(pipeName, "status"));
  assert.equal(status.holdingBroker, true);

  const other = await freePort();
  const held = holdBroker({ port: other, authToken: MACHINE_TOKEN, logRequests: false });
  t.after(() => held.stop());
  const loud = createBrokerCore({ registry: createRegistry({ now: Date.now, thresholds: {} }), authToken: MACHINE_TOKEN, brandPrefix: "[loud]" });
  const loudPort = await listen(loud.httpServer);
  t.after(() => close(loud.httpServer));
  await until(() => held.holding, "holding");
  const lines = await stderrOf(async () => {
    for (const p of [other, loudPort]) await (await fetch(`http://127.0.0.1:${p}/studio/companion`, { headers: { "x-mcp-token": MACHINE_TOKEN } })).text();
  });
  assert.equal(lines.filter((line) => line.includes("/studio/companion")).length, 1);
  assert.match(lines.find((line) => line.includes("/studio/companion")), /^\[loud\]/);
});

test("settings that can't be read end nothing: the pipe, the report and pairing say so", async (t) => {
  const h = harness(t);
  const cloud = await h.cloud();
  const broker = await h.broker();
  const saved = [];
  const settings = { get: unreadable, set: (patch) => saved.push(patch), clearPairing: unreadable };
  const pipeName = newPipe();
  const { logs } = await h.run({ settings, brokerPort: broker.port, pipeName });

  const status = JSON.parse(await ask(pipeName, "status"));
  assert.equal(status.state, "unpaired");
  const first = await until(async () => {
    const r = await broker.read();
    return r.running && r;
  }, "a report");
  assert.match(first.message, /can't read its settings \(EACCES\)/);
  assert.ok(!logs.some((line) => line.includes("not reachable")), JSON.stringify(logs));

  await broker.ask({ action: "pair", server: cloud.base });
  const pairing = await until(async () => {
    const r = await broker.read();
    return r.state === "pairing" && r;
  }, "a code");
  assert.equal((await postForm(cloud, "/pair", { code: pairing.code, name: "Home PC" })).status, 200);
  await until(() => saved.length === 1, "the token saved");
  const after = await until(async () => {
    const r = await broker.read();
    return r.state === "unpaired" && r;
  }, "unpaired again");
  assert.match(after.message, /can't read its settings/);
  assert.equal(JSON.parse(await ask(pipeName, "status")).state, "unpaired");
});

test("a stop always ends, even when the log throws", async (t) => {
  const h = harness(t);
  const broker = await h.broker();
  const pipeName = newPipe();
  let broken = false;
  const log = () => { if (broken) throw new Error("the disk is full"); };
  const { companion } = await h.run({ settings: openSettings(join(tempDir(t), "companion.json")), brokerPort: broker.port, pipeName, log });
  broken = true;
  assert.equal(await ask(pipeName, "stop"), "ok");
  await companion.ended;
});

test("a socket file left by a crashed copy is taken over", { skip: process.platform === "win32" && "Windows removes a pipe with its process" }, async (t) => {
  const h = harness(t);
  const broker = await h.broker();
  const pipeName = newPipe();
  const crashed = spawn(process.execPath, ["-e", `require("net").createServer().listen(${JSON.stringify(pipeName)}, () => console.log("up"))`]);
  await new Promise((resolve) => crashed.stdout.once("data", resolve));
  crashed.kill("SIGKILL");
  await new Promise((resolve) => crashed.once("close", resolve));
  assert.ok(existsSync(pipeName), "the socket file stays");
  const { companion } = await h.run({ settings: openSettings(join(tempDir(t), "companion.json")), brokerPort: broker.port, pipeName });
  assert.equal(companion.running, true);
  assert.equal(JSON.parse(await ask(pipeName, "status")).state, "unpaired");
});

test("a pair_url on another origin is replaced by one on the chosen server", async () => {
  const pairing = createPairing({
    settings: { get: () => ({}), set() {}, clearPairing() {} },
    fetch: async () => new Response(JSON.stringify({ code: "ABCD2345", token: "rbp_x", expires_in: 600, pair_url: "https://evil.example/pair?code=ABCD2345" })),
  });
  await pairing.start("https://rbx.example");
  assert.equal(pairing.report().pair_url, "https://rbx.example/pair?code=ABCD2345");
  pairing.cancel();
});

test("an unpair that can't forget the token stays paired", async (t) => {
  const h = harness(t);
  const cloud = await h.cloud();
  const broker = await h.broker();
  const device = await pairInStore(cloud.store, "companion");
  let grant;
  const settings = { get: () => ({ server: cloud.base, token: device.token, device: "Home PC", shell: grant }), set(patch) { grant = patch.shell; }, clearPairing: unreadable };
  const pipeName = newPipe();
  const { logs } = await h.run({ settings, brokerPort: broker.port, pipeName });
  await until(async () => (await broker.read()).state === "connected", "connected");
  await broker.ask({ action: "unpair" });
  await until(() => logs.some((line) => line.startsWith("unpair failed: EACCES")), "the failure");
  await until(async () => (await broker.read()).state === "connected", "connected again");
  await until(async () => /^Still paired: /.test((await broker.read()).message), "the message for the person");
  assert.ok(!logs.includes("state: unpaired"), JSON.stringify(logs));
  assert.equal(JSON.parse(await ask(pipeName, "allow-shell")).shell, "on");
  await until(async () => (await broker.read()).message === undefined, "the message to go");
  assert.equal(await firstPoll(device.token, cloud), 200, "the cloud kept it");
});

// ── fix round 2: a failed unpair matches the disk; a newer pair wins ──

/** Settings in memory whose reads fail while `failing` is set. */
function flakySettings(saved) {
  const s = {
    failing: false,
    get: () => (s.failing ? unreadable() : { ...saved }),
    set: (patch) => { if (s.failing) unreadable(); Object.assign(saved, patch); },
    clearPairing: () => { if (s.failing) unreadable(); delete saved.token; delete saved.device; },
    saved,
  };
  return s;
}

test("an unpair whose settings read fails keeps the link, and the cloud keeps the token", async (t) => {
  const h = harness(t);
  const cloud = await h.cloud();
  const broker = await h.broker();
  const device = await pairInStore(cloud.store, "companion");
  const settings = flakySettings({ server: cloud.base, token: device.token, device: "Home PC" });
  const { logs } = await h.run({ settings, brokerPort: broker.port, pipeName: newPipe() });
  await until(async () => (await broker.read()).state === "connected", "connected");
  settings.failing = true;
  await broker.ask({ action: "unpair" });
  await until(() => logs.some((line) => line.startsWith("unpair failed: EACCES")), "the failure");
  settings.failing = false;
  await sleep(2_500); // a report or two
  assert.equal((await broker.read()).state, "connected");
  assert.ok(!logs.includes("state: unpaired"), JSON.stringify(logs));
  assert.equal(settings.saved.token, device.token);
  assert.ok(cloud.app.companionRelay.online(device.id), "it still polls");
  assert.ok(await cloud.store.deviceByToken(sha256Hex(device.token)), "the cloud accepts the token");
});

test("settings unreadable at start are read again, and the link starts once they are", async (t) => {
  const h = harness(t);
  const cloud = await h.cloud();
  const broker = await h.broker();
  const device = await pairInStore(cloud.store, "companion");
  const settings = flakySettings({ server: cloud.base, token: device.token, device: "Home PC" });
  settings.failing = true;
  await h.run({ settings, brokerPort: broker.port, pipeName: newPipe() });
  await until(async () => /can't read its settings/.test((await broker.read()).message ?? ""), "the message");
  settings.failing = false;
  await until(async () => (await broker.read()).state === "connected", "connected");
});

test("a pair asked right after an unpair wins: its code pairs this PC", async (t) => {
  const h = harness(t);
  const cloud = await h.cloud();
  const broker = await h.broker();
  const device = await pairInStore(cloud.store, "companion");
  const settings = flakySettings({ server: cloud.base, token: device.token, device: "Old PC" });
  const { logs } = await h.run({ settings, brokerPort: broker.port, pipeName: newPipe() });
  await until(async () => (await broker.read()).state === "connected", "connected");
  await broker.ask({ action: "unpair" });
  await broker.ask({ action: "pair", server: cloud.base }); // the same report brings both
  const pairing = await until(async () => {
    const r = await broker.read();
    return r.state === "pairing" && r;
  }, "a code");
  await until(() => logs.includes("unpaired"), "the unpair");
  assert.equal((await postForm(cloud, "/pair", { code: pairing.code, name: "New PC" })).status, 200);
  await until(async () => (await broker.read()).state === "connected", "connected again");
  assert.equal(settings.saved.device, "New PC");
  assert.notEqual(settings.saved.token, device.token);
  assert.equal(await cloud.store.deviceByToken(sha256Hex(device.token)), null, "the old token is revoked");
});

test("a cancel while a new code is asked for is reported once", async () => {
  let changes = 0;
  const answers = [
    async () => new Response(JSON.stringify({ code: "ABCD2345", token: "rbp_x", expires_in: 600, pair_url: "" })),
    () => new Promise(() => {}), // the second start waits on the cloud
  ];
  const pairing = createPairing({ settings: { get: () => ({}), set() {}, clearPairing() {} }, fetch: () => answers.shift()(), onChange: () => changes++ });
  await pairing.start("https://rbx.example");
  assert.equal(pairing.report().state, "pairing");
  const before = changes;
  pairing.start("https://rbx.example");
  pairing.cancel();
  assert.equal(pairing.report().state, "unpaired");
  assert.equal(changes, before + 1);
});

test("two copies starting at once on a stale socket file: one takes it", { skip: process.platform === "win32" && "Windows removes a pipe with its process" }, async (t) => {
  const h = harness(t);
  const broker = await h.broker();
  const pipeName = newPipe();
  const crashed = spawn(process.execPath, ["-e", `require("net").createServer().listen(${JSON.stringify(pipeName)}, () => console.log("up"))`]);
  await new Promise((resolve) => crashed.stdout.once("data", resolve));
  crashed.kill("SIGKILL");
  await new Promise((resolve) => crashed.once("close", resolve));
  const dir = tempDir(t);
  const runs = await Promise.all([1, 2, 3].map((n) => h.run({ settings: openSettings(join(dir, `c${n}.json`)), brokerPort: broker.port, pipeName })));
  assert.equal(runs.filter(({ companion }) => companion.running).length, 1);
  assert.equal(JSON.parse(await ask(pipeName, "status")).state, "unpaired");
  assert.equal(existsSync(`${pipeName}.lock`), false);
});

test("a child gets the broker's port, an explicit token and the broker settings that are set, nothing else", () => {
  assert.deepEqual(childBrokerEnv(9001, { PATH: "x", ROBLOX_MCP_TOKEN: "  " }), { ROBLOX_MCP_PORT: "9001" });
  assert.deepEqual(childBrokerEnv(9001, {
    ROBLOX_MCP_TOKEN: " tok ", ROBLOX_MCP_REQUIRE_EXPLICIT_PAIR: "1", ROBLOX_MCP_ALLOW_TOKENLESS: "1",
    ROBLOX_MCP_LEASE_IDLE_MS: "60000", ROBLOX_MCP_BROKER_IDLE_MS: "0", ROBLOX_MCP_TARGET: "x", USERNAME: "me",
  }), {
    ROBLOX_MCP_PORT: "9001", ROBLOX_MCP_TOKEN: "tok", ROBLOX_MCP_REQUIRE_EXPLICIT_PAIR: "1", ROBLOX_MCP_ALLOW_TOKENLESS: "1",
    ROBLOX_MCP_LEASE_IDLE_MS: "60000", ROBLOX_MCP_BROKER_IDLE_MS: "0",
  });
});

// ── the Blender bridge ──

/** GET /health on a bridge port: its JSON, or null when nothing answers. */
async function bridgeHealth(port) {
  try {
    return await (await fetch(`http://127.0.0.1:${port}/health`)).json();
  } catch {
    return null;
  }
}

const canBind = (port) => new Promise((resolve) => {
  const s = net.createServer();
  s.once("error", () => resolve(false));
  s.listen(port, "127.0.0.1", () => s.close(() => resolve(true)));
});

test("the companion holds the Blender bridge, and gives it back on stop", async (t) => {
  const h = harness(t);
  const broker = await h.broker();
  const bridgePort = await freePort();
  const pipeName = newPipe();
  const { companion } = await h.run({ settings: openSettings(join(tempDir(t), "companion.json")), brokerPort: broker.port, pipeName, bridgePort });
  const health = await until(() => bridgeHealth(bridgePort), "the bridge");
  assert.equal(health.role, "blender-bridge");
  assert.equal(health.holder, "companion");
  assert.deepEqual(health.features, ["forward"]);
  assert.equal(JSON.parse(await ask(pipeName, "status")).holdingBridge, true);
  await companion.stop();
  assert.equal(await canBind(bridgePort), true);
});

test("a session that held the port first keeps it; the companion takes it when that one ends", async (t) => {
  const h = harness(t);
  const broker = await h.broker();
  const bridgePort = await freePort();
  const session = createBlenderBridge({ port: bridgePort, machineToken: MACHINE_TOKEN });
  assert.equal((await session.listen()).won, true);
  t.after(() => session.close());
  const pipeName = newPipe();
  await h.run({ settings: openSettings(join(tempDir(t), "companion.json")), brokerPort: broker.port, pipeName, bridgePort });
  await sleep(300);
  assert.equal(JSON.parse(await ask(pipeName, "status")).holdingBridge, false);
  assert.equal((await bridgeHealth(bridgePort)).holder, "session");
  await session.close();
  const t0 = Date.now();
  for (;;) {
    if (JSON.parse(await ask(pipeName, "status")).holdingBridge) break;
    assert.ok(Date.now() - t0 < 1000, "the companion took the port within 1 s");
    await sleep(20);
  }
  assert.equal((await bridgeHealth(bridgePort)).holder, "companion");
});

test("the bridge's lines go to the companion's log", async (t) => {
  const h = harness(t);
  const broker = await h.broker();
  const bridgePort = await freePort();
  const { logs } = await h.run({ settings: openSettings(join(tempDir(t), "companion.json")), brokerPort: broker.port, pipeName: newPipe(), bridgePort });
  await until(() => logs.some((l) => l.includes(`bridge on 127.0.0.1:${bridgePort} (companion)`)) || null, "the bridge's line in the log");
});

test("status counts cloud sessions, not child processes", async (t) => {
  const dir = tempDir(t);
  const waits = writeScript(dir, "waits.mjs", "process.stdin.resume();");
  const children = watchChildren(() => {});
  const spawn = (server, session, identity) => children.spawnChild({ server, session, identity, client: "x", onMessage() {}, onExit() {}, script: waits });
  const studio = spawn("roblox", "session-a-1", "session-a");
  const blender = spawn("blender", "session-a-2", "session-a");
  assert.equal(children.count(), 1);
  const other = spawn("roblox", "session-b-1", undefined); // no identity: its session names it
  assert.equal(children.count(), 2);
  await studio.stop();
  assert.equal(children.count(), 2, "session-a still has its Blender child");
  await studio.stop(); // twice counts once
  await blender.stop();
  assert.equal(children.count(), 1);
  await other.stop();
  assert.equal(children.count(), 0);
});

test("without bridgePort no bridge is held", async (t) => {
  const h = harness(t);
  const broker = await h.broker();
  const pipeName = newPipe();
  await h.run({ settings: openSettings(join(tempDir(t), "companion.json")), brokerPort: broker.port, pipeName });
  assert.equal(JSON.parse(await ask(pipeName, "status")).holdingBridge, false);
});

test("a child gets the bridge's port", () => {
  assert.equal(childBrokerEnv(1, {}, 2).BLENDER_MCP_PORT, "2");
  assert.equal("BLENDER_MCP_PORT" in childBrokerEnv(1, {}), false);
});

test("children run the server of their kind", () => {
  assert.ok(CHILD_SCRIPTS.roblox.replaceAll("\\", "/").endsWith("server/server.mjs"));
  assert.ok(CHILD_SCRIPTS.blender.replaceAll("\\", "/").endsWith("blender/server.mjs"));
  assert.ok(existsSync(CHILD_SCRIPTS.blender));
});

test("the Open Cloud key goes to the Studio child only, under names only asset import reads", async (t) => {
  const h = harness(t);
  const cloud = await h.cloud();
  const broker = await h.broker();
  const dir = tempDir(t);
  const device = await pairInStore(cloud.store, "companion");
  Object.assign(process.env, { ROBLOX_OPEN_CLOUD_API_KEY: "oc-secret", ROBLOX_OPEN_CLOUD_CREATOR_ID: "42" });
  t.after(() => { delete process.env.ROBLOX_OPEN_CLOUD_API_KEY; delete process.env.ROBLOX_OPEN_CLOUD_CREATOR_ID; });
  const settings = openSettings(join(dir, "companion.json"));
  settings.set({ server: cloud.base, token: device.token, device: "Home PC" });
  const started = [];
  await h.run({ settings, brokerPort: broker.port, pipeName: newPipe(), startChild: (options) => {
    started.push(options);
    return { send() {}, stop: async () => {} };
  } });
  await until(() => cloud.app.companionRelay.online(device.id), "the companion's first poll");
  for (const server of ["roblox", "blender"]) {
    const channel = cloud.app.companionRelay.open(device.id, { session: `key-test-${server}`, identity: "key-test", server, client: "x" });
    await channel.start();
    await channel.send({ jsonrpc: "2.0", id: 1, method: "ping" });
  }
  await until(() => started.length === 2, "both children");
  const { roblox, blender } = Object.fromEntries(started.map((o) => [o.server, o.env]));
  assert.equal(roblox.ROBLOX_MCP_IMPORT_KEY, "oc-secret");
  assert.equal(roblox.ROBLOX_MCP_IMPORT_CREATOR_ID, "42");
  assert.equal(roblox.ROBLOX_MCP_IMPORT_CREATOR_TYPE, "User");
  assert.ok(!Object.keys(roblox).some((name) => name.startsWith("ROBLOX_OPEN_CLOUD_")));
  assert.ok(!JSON.stringify(blender).includes("oc-secret"));
});
