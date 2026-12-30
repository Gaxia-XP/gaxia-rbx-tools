// The whole companion path, end to end: the real cloud app (memory store), the real
// companion (runCompanion) holding a real broker, real server/server.mjs children, a fake
// Studio plugin polling that broker over HTTP, and real MCP clients on the cloud's /mcp.
// Blender the same way: the companion's real bridge, real blender/server.mjs children and
// a fake add-on polling that bridge.
//
// Isolation: LOCALAPPDATA points at a temp folder before broker-client is imported, so the
// companion and its children share one machine token file there. Free ports, an own pipe
// name; never 8765/8766 or the real Roblox-MCP folder.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { freePort } from "../helpers/free-port.mjs";
import { makeTriangleGlb } from "../helpers/make-glb.mjs";

const SANDBOX = mkdtempSync(join(tmpdir(), "companion-e2e-"));
const savedEnv = {};
for (const name of ["LOCALAPPDATA", "ROBLOX_MCP_TOKEN", "CLAUDE_CODE_SESSION_ID", "CLAUDE_CONFIG_DIR", "ROBLOX_MCP_TARGET", "ROBLOX_MCP_SESSION_NAME", "ROBLOX_MCP_SESSION_KIND", "ROBLOX_MCP_ALLOW_TOKENLESS", "BLENDER_MCP_PORT", "BLENDER_MCP_TOKEN", "BLENDER_HEADLESS",
  "ROBLOX_OPEN_CLOUD_API_KEY", "ROBLOX_OPEN_CLOUD_CREATOR_ID", "ROBLOX_OPEN_CLOUD_CREATOR_TYPE"]) { // the last three: nothing here uploads to Roblox
  savedEnv[name] = process.env[name];
  delete process.env[name];
}
process.env.LOCALAPPDATA = SANDBOX;
process.env.BLENDER_HEADLESS = "off"; // the companion starts no real Blender
process.env.CLAUDE_CONFIG_DIR = join(SANDBOX, "claude");

const { BROKER_TOKEN_PATH, SESSION_DIR, ensureBroker, loadOrMintMachineToken } = await import("../../lib/broker/broker-client.mjs");
const { createRegistry } = await import("../../lib/broker/registry.mjs");
const { createBrokerCore } = await import("../../lib/broker/broker-core.mjs");
const { createCloudApp } = await import("../../cloud/app.mjs");
const { randomSecret, sha256Hex } = await import("../../cloud/crypto.mjs");
const { createMemoryStore } = await import("../../cloud/store-memory.mjs");
const { openSettings } = await import("../../../companion/settings.mjs");
const { runCompanion } = await import("../../../companion/main.mjs");
const { shareBlenderBridge } = await import("../../../blender/lib/bridge.mjs");

after(() => {
  for (const [name, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  rmSync(SANDBOX, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const OWNER = "1001";
const STUDIO_ID = "c0c0c0c00000400080000000000000e2";
const STUDIO_LABEL = "Game";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(check, what, ms = 20_000) {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > deadline) assert.fail(`timed out waiting for ${what}`);
    await sleep(50);
  }
}

const newPipe = () => (process.platform === "win32"
  ? `\\\\.\\pipe\\gaxia-companion-e2e-${randomUUID()}`
  : join(tmpdir(), `gaxia-companion-e2e-${randomUUID()}.sock`));
const json = (result) => JSON.parse(result.content[0].text);

/** One line to the companion's pipe; resolves with the first line of the answer. */
function askPipe(pipeName, line) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(pipeName);
    let data = "";
    socket.on("data", (c) => {
      data += c;
      const end = data.indexOf("\n");
      if (end >= 0) { socket.destroy(); resolve(data.slice(0, end)); }
    });
    socket.on("error", reject);
    socket.write(`${line}\n`);
  });
}

/** The real cloud app with a memory store, on a free port. */
async function startCloud(log = () => {}) {
  const store = createMemoryStore();
  await store.upsertUser({ id: OWNER, name: "Maker" }, Date.now());
  await store.addClient({ client_id: "test", secret_hash: "x", name: "Claude", redirect_uris: [] }, Date.now());
  const server = http.createServer((req, res) => app.handle(req, res));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const app = createCloudApp({
    store, publicUrl: base, cookieSecret: "c".repeat(40), roblox: {}, allowedUserIds: new Set([OWNER]),
    now: Date.now, log,
    relayOptions: { pollHoldMs: 100, controlHoldMs: 100 },
    companionOptions: { pollHoldMs: 100 },
  });
  return {
    app, base, store,
    async close() {
      await app.close();
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    },
  };
}

/** A companion device paired in the store: { id, token }. */
async function pairCompanion(store) {
  const token = randomSecret("rbp");
  const code = sha256Hex(token + "code");
  await store.putPending({ token_hash: sha256Hex(token), code_hash: code, label: "", kind: "companion", expires_at: Date.now() + 60_000 });
  const { id } = await store.approvePending(code, OWNER, "Home PC", Date.now());
  return { id, token };
}

/** An MCP client on the cloud's /mcp, as claude.ai would be. */
async function connect({ base, store }, name) {
  const token = randomSecret("rba");
  await store.putTokens([{ token_hash: sha256Hex(token), kind: "access", client_id: "test", user_id: OWNER, family_id: `f-${name}`, expires_at: Date.now() + 3_600_000 }]);
  const client = new Client({ name, version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } });
  await client.connect(transport);
  return { client, transport, call: (tool, args) => client.callTool({ name: tool, arguments: args }, undefined, { timeout: 30_000 }) };
}

/** A Studio plugin as the broker sees it: long-polls /studio/poll and answers each command. */
function fakePlugin(port, token, answer = () => undefined) {
  const received = [];
  const open = new Set();
  let stopped = false;
  const headers = { "x-mcp-token": token, "x-studio-id": STUDIO_ID, "Content-Type": "application/json" };
  function request(method, path, extra = {}, body) {
    return new Promise((resolve, reject) => {
      const r = http.request({ host: "127.0.0.1", port, method, path, agent: false, headers: { ...headers, ...extra } }, (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => { open.delete(r); resolve({ status: res.statusCode, json: data ? JSON.parse(data) : null }); });
      });
      open.add(r);
      r.on("error", (e) => { open.delete(r); reject(e); });
      if (body !== undefined) r.write(JSON.stringify(body));
      r.end();
    });
  }
  (async () => {
    while (!stopped) {
      let r;
      try {
        r = await request("GET", "/studio/poll", { "x-studio-label": STUDIO_LABEL, "x-studio-place-id": "0", "x-studio-play": "0" });
      } catch {
        if (!stopped) await sleep(50);
        continue;
      }
      const cmd = r.json;
      if (!cmd?.id) continue;
      received.push(cmd);
      try { await request("POST", `/studio/result/${cmd.id}`, {}, answer(cmd) ?? { ok: true, handled: cmd.type, from: "fake plugin" }); } catch {}
    }
  })();
  return {
    received,
    sessions: async () => (await request("GET", "/studio/sessions")).json.sessions,
    /** The panel's Disconnect on a session's row. */
    disconnect: async (sessionId) => (await request("POST", "/studio/pair", {}, { session_id: sessionId, leave: true })).json,
    stop() {
      stopped = true;
      for (const r of open) r.destroy();
    },
  };
}

test("a cloud session drives Studio through the companion", { timeout: 60_000 }, async (t) => {
  const stops = [];
  t.after(async () => {
    for (const stop of stops.reverse()) await stop().catch(() => {});
  });

  const cloud = await startCloud();
  stops.push(() => cloud.close());
  const device = await pairCompanion(cloud.store);
  const settings = openSettings(join(SANDBOX, "companion.json"));
  settings.set({ server: cloud.base, token: device.token, device: "Home PC" });

  const brokerPort = await freePort();
  const logs = [];
  const companion = await runCompanion({ settings, brokerPort, pipeName: newPipe(), log: (line) => logs.push(line) });
  assert.equal(companion.running, true);
  stops.push(() => companion.stop());
  await until(() => logs.includes("state: connected"), "the companion's link");
  await until(() => logs.includes("broker: reporting"), "the companion's broker");

  const machineToken = readFileSync(BROKER_TOKEN_PATH, "utf8").trim();
  assert.ok(machineToken, "the companion minted the machine token in the sandbox");
  const plugin = fakePlugin(brokerPort, machineToken);
  stops.push(async () => plugin.stop());

  // 1. explore tree reaches the fake plugin, with no local session.
  const first = await connect(cloud, "Claude One");
  stops.push(() => first.client.close());
  const tree = await first.call("explore", { action: "tree", path: "Workspace" });
  assert.notEqual(tree.isError, true, JSON.stringify(tree));
  assert.match(tree.content[0].text, /fake plugin/);
  assert.equal(plugin.received.at(-1).type, "get_tree");
  assert.equal(plugin.received.at(-1).session.label, "Cloud - Claude One");
  assert.deepEqual((await plugin.sessions()).map((s) => s.label), ["Cloud - Claude One"], "a session other than the cloud's");

  // 2. A local session's lease stops the cloud session's write, naming the holder.
  process.env.CLAUDE_CODE_SESSION_ID = `cs-e2e-local-${randomUUID()}`;
  let local;
  try {
    local = await ensureBroker({ port: brokerPort, authToken: machineToken, brandPrefix: "[e2e]" });
    await local.register();
  } finally {
    delete process.env.CLAUDE_CODE_SESSION_ID;
  }
  stops.push(async () => local.stopHeartbeat());
  const joined = await local.joinStudio(STUDIO_LABEL);
  assert.equal(joined.ok, true, JSON.stringify(joined));
  const leased = await local.leasePaths(["Workspace.Castle"], "building the castle");
  assert.equal(leased.ok, true, JSON.stringify(leased));
  const write = await first.call("instance", { action: "set", items: [{ path: "Workspace.Castle.Gate", properties: { Anchored: true } }] });
  assert.equal(write.isError, true, JSON.stringify(write));
  assert.equal(json(write).code, "LEASED");
  assert.deepEqual(json(write).held_by, { label: local.label, tag: local.tag });
  assert.ok(json(write).message.includes(local.label), `the holder isn't named: ${json(write).message}`);
  assert.ok(!plugin.received.some((cmd) => cmd.type === "instance_set"), "the refused write reached Studio");

  // 3. A file on the PC is refused.
  const imported = await first.call("asset", { action: "import", path: "C:/models/tree.fbx" });
  assert.equal(imported.isError, true, JSON.stringify(imported));
  assert.equal(json(imported).code, "FILES_OFF");

  // 4. Two cloud sessions are two sessions of the Studio.
  const second = await connect(cloud, "Claude Two");
  stops.push(() => second.client.close());
  const tree2 = await second.call("explore", { action: "tree", path: "Workspace" });
  assert.notEqual(tree2.isError, true, JSON.stringify(tree2));
  const cloudRows = await until(async () => {
    const rows = (await plugin.sessions()).filter((s) => /^Cloud - /.test(s.label));
    return rows.length === 2 && rows;
  }, "two cloud sessions in the Studio's list");
  assert.notEqual(cloudRows[0].session_id, cloudRows[1].session_id);
  assert.deepEqual(cloudRows.map((s) => s.label).sort(), ["Cloud - Claude One", "Cloud - Claude Two"]);
  const sessionsOf = new Set(plugin.received.filter((cmd) => cmd.type === "get_tree").map((cmd) => cmd.session?.id));
  assert.equal(sessionsOf.size, 2, "each cloud session's commands carry its own session");

  assert.ok(!logs.some((line) => line.includes(device.token)), "the device token is in the log");
});

test("a cloud child never takes the broker port: when it frees, the companion holds it", { timeout: 90_000 }, async (t) => {
  const stops = [];
  t.after(async () => {
    for (const stop of stops.reverse()) await stop().catch(() => {});
  });
  const cloud = await startCloud();
  stops.push(() => cloud.close());
  const device = await pairCompanion(cloud.store);
  const settings = openSettings(join(SANDBOX, "companion-port.json"));
  settings.set({ server: cloud.base, token: device.token, device: "Home PC" });

  // Another broker (an older local session's) holds the port before the companion starts.
  const machineToken = loadOrMintMachineToken();
  const brokerPort = await freePort();
  const other = createBrokerCore({ registry: createRegistry({ now: Date.now, thresholds: {} }), now: Date.now, authToken: machineToken, brandPrefix: "[other]", logRequests: false });
  await new Promise((r) => other.httpServer.listen(brokerPort, "127.0.0.1", r));
  let otherOpen = true;
  const closeOther = async () => {
    if (!otherOpen) return;
    otherOpen = false;
    await new Promise((r) => { other.httpServer.close(r); other.httpServer.closeAllConnections(); });
  };
  stops.push(closeOther);

  const pipeName = newPipe();
  const logs = [];
  const companion = await runCompanion({ settings, brokerPort, pipeName, log: (line) => logs.push(line) });
  stops.push(() => companion.stop());
  await until(() => logs.includes("state: connected"), "the companion's link");
  assert.equal(JSON.parse(await askPipe(pipeName, "status")).holdingBroker, false);

  const plugin = fakePlugin(brokerPort, machineToken);
  stops.push(async () => plugin.stop());
  const session = await connect(cloud, "Claude Port");
  stops.push(() => session.client.close());
  const before = await session.call("explore", { action: "tree", path: "Workspace" });
  assert.notEqual(before.isError, true, JSON.stringify(before));

  // The old broker goes; the child finds out at once with a call.
  await closeOther();
  await session.call("explore", { action: "tree", path: "Workspace" }).catch(() => {});
  await until(async () => JSON.parse(await askPipe(pipeName, "status")).holdingBroker, "the companion to hold the port", 30_000);
  const after = await until(async () => {
    const r = await session.call("explore", { action: "tree", path: "Workspace" });
    return r.isError !== true && r;
  }, "a call through the companion's broker", 30_000);
  assert.match(after.content[0].text, /fake plugin/);
  assert.equal(JSON.parse(await askPipe(pipeName, "status")).holdingBroker, true, "the child took the port");
});

test("a panel Disconnect outlasts the cloud session's child: a reopened channel stays out", { timeout: 90_000 }, async (t) => {
  const stops = [];
  t.after(async () => {
    for (const stop of stops.reverse()) await stop().catch(() => {});
  });
  const cloud = await startCloud();
  stops.push(() => cloud.close());
  const device = await pairCompanion(cloud.store);
  const settings = openSettings(join(SANDBOX, "companion-out.json"));
  settings.set({ server: cloud.base, token: device.token, device: "Home PC" });
  const brokerPort = await freePort();
  const pipeName = newPipe();
  const logs = [];
  const companion = await runCompanion({ settings, brokerPort, pipeName, log: (line) => logs.push(line), idleMs: 500 });
  stops.push(() => companion.stop());
  await until(() => logs.includes("broker: reporting"), "the companion's broker");
  const plugin = fakePlugin(brokerPort, readFileSync(BROKER_TOKEN_PATH, "utf8").trim());
  stops.push(async () => plugin.stop());

  const session = await connect(cloud, "Claude Out");
  stops.push(() => session.client.close());
  const first = await session.call("explore", { action: "tree", path: "Workspace" });
  assert.notEqual(first.isError, true, JSON.stringify(first));
  const [row] = (await plugin.sessions()).filter((s) => s.label === "Cloud - Claude Out");
  assert.ok(row, "the cloud session is in the Studio's list");
  assert.equal((await plugin.disconnect(row.session_id)).ok, true);
  const out = await session.call("explore", { action: "tree", path: "Workspace" });
  assert.equal(out.isError, true, JSON.stringify(out));

  // the child idles out; the next call opens a new channel and a new child
  await until(async () => JSON.parse(await askPipe(pipeName, "status")).sessions === 0, "the idle child to end", 15_000);
  const count = plugin.received.length;
  const again = await session.call("explore", { action: "tree", path: "Workspace" });
  assert.equal(again.isError, true, `the reopened channel joined the Studio by itself: ${JSON.stringify(again)}`);
  assert.equal(json(again).code, json(out).code);
  assert.equal(plugin.received.length, count, "a command reached the Studio");
  const rows = (await plugin.sessions()).filter((s) => s.label === "Cloud - Claude Out");
  assert.deepEqual(rows.map((s) => s.session_id), [row.session_id], "the new child is the same broker session");

  // the cloud MCP session ends: the PC forgets its broker session file
  const file = join(SESSION_DIR, `session-cs-${createHash("sha256").update(`cloud-${session.transport.sessionId}`).digest("hex").slice(0, 16)}.json`);
  assert.equal(existsSync(file), true, `no session file at ${file}`);
  await session.transport.terminateSession();
  await until(() => !existsSync(file), "the session file to go", 15_000);
});

/**
 * Blender's add-on as the bridge sees it: polls /poll and answers one command at a time.
 * `hold(cmd)` may return a promise the answer waits for, and the answer itself.
 */
function fakeAddon(port, hold = () => {}) {
  const received = [];
  const open = new Set();
  let stopped = false;
  function request(method, path, body) {
    return new Promise((resolve, reject) => {
      const r = http.request({ host: "127.0.0.1", port, method, path, agent: false, headers: { "Content-Type": "application/json" } }, (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => { open.delete(r); resolve(data ? JSON.parse(data) : null); });
      });
      open.add(r);
      r.on("error", (e) => { open.delete(r); reject(e); });
      if (body !== undefined) r.write(JSON.stringify(body));
      r.end();
    });
  }
  (async () => {
    while (!stopped) {
      let cmd;
      try { cmd = await request("GET", "/poll"); } catch {
        if (!stopped) await sleep(50);
        continue;
      }
      if (!cmd?.id) continue;
      received.push(cmd);
      const answer = await hold(cmd);
      try { await request("POST", `/result/${cmd.id}`, answer ?? { ok: true, handled: cmd.type, name: cmd.payload.name, from: "fake add-on" }); } catch {}
    }
  })();
  return {
    received,
    stop() {
      stopped = true;
      for (const r of open) r.destroy();
    },
  };
}

// blender/ has its own dependencies: skip in a checkout that hasn't installed them.
const BLENDER_SDK = fileURLToPath(new URL("../../../blender/node_modules/@modelcontextprotocol/sdk", import.meta.url));

test("a cloud session drives Blender through the companion", { timeout: 60_000, skip: existsSync(BLENDER_SDK) ? false : "blender/ has no node_modules" }, async (t) => {
  const stops = [];
  t.after(async () => {
    for (const stop of stops.reverse()) await stop().catch(() => {});
  });

  const cloud = await startCloud();
  stops.push(() => cloud.close());
  const device = await pairCompanion(cloud.store);
  const settings = openSettings(join(SANDBOX, "companion-blender.json"));
  settings.set({ server: cloud.base, token: device.token, device: "Home PC" });

  const brokerPort = await freePort();
  const bridgePort = await freePort();
  const pipeName = newPipe();
  const status = async () => JSON.parse(await askPipe(pipeName, "status"));
  const logs = [];
  const companion = await runCompanion({ settings, brokerPort, bridgePort, pipeName, log: (line) => logs.push(line) });
  stops.push(() => companion.stop());
  await until(() => logs.includes("state: connected"), "the companion's link");
  await until(async () => (await status()).holdingBridge, "the companion to hold the Blender port");

  let release;
  const held = new Promise((r) => { release = r; });
  // As large as the add-on lets one reply be (its MAX_IMAGE_CHARS), and an older add-on's.
  const VIEWS = ["front", "right", "back", "iso"];
  const picture = (view, i) => ({ view, image_base64: "ABCD"[i].repeat((7 * 1024 * 1024) / 4), mime: "image/png" });
  const rendered = ({ views, names }) => (names
    ? { ok: true, view: "iso", resolution: 768, image_base64: "AAAA", mime: "image/png" }
    : { ok: true, views, resolution: 1024, images: views.map(picture) });
  const addon = fakeAddon(bridgePort, (cmd) => (
    cmd.payload.action === "render" ? rendered(cmd.payload) : cmd.payload.name === "FromCloud" ? held : undefined));
  stops.push(async () => { release(); addon.stop(); });

  // 1. blender_scene list reaches the fake add-on, with no local session.
  const session = await connect(cloud, "Claude Blender");
  stops.push(() => session.client.close());
  const list = await session.call("blender_scene", { action: "list" });
  assert.notEqual(list.isError, true, JSON.stringify(list));
  assert.deepEqual(json(list), { ok: true, handled: "blender_scene", from: "fake add-on" });
  assert.deepEqual(addon.received.map((cmd) => `${cmd.type} ${cmd.payload.action}`), ["blender_scene list"]);
  const about = json(await session.call("blender_scene", { action: "status" }));
  assert.equal(about.addonConnected, true);
  assert.deepEqual(about.bridge, { role: "forwarder", holder: "companion" });

  // 2. A local session on the same port shares the add-on: its command waits behind the
  // cloud's, and each runs once.
  const local = shareBlenderBridge({ port: bridgePort, machineToken: loadOrMintMachineToken(), log: () => {} });
  stops.push(() => local.close());
  await until(() => local.role === "forwarder", "the local server to forward");
  const fromCloud = session.call("blender_scene", { action: "inspect", name: "FromCloud" });
  fromCloud.catch(() => {}); // awaited below; a failure before that is reported there
  const inspected = () => addon.received.filter((cmd) => cmd.payload.action === "inspect").map((cmd) => cmd.payload.name);
  await until(() => inspected().length === 1, "the cloud's command at the add-on");
  const fromLocal = local.submit("blender_scene", { action: "inspect", name: "FromLocal" });
  await until(async () => (await local.status()).queued === 1, "the local command to wait its turn");
  release();
  const cloudAnswer = await fromCloud;
  assert.notEqual(cloudAnswer.isError, true, JSON.stringify(cloudAnswer));
  assert.equal(json(cloudAnswer).name, "FromCloud");
  assert.deepEqual(await fromLocal, { ok: true, handled: "blender_scene", name: "FromLocal", from: "fake add-on" });

  // 3. A file on the PC is refused before the add-on sees anything.
  const count = addon.received.length;
  const exported = await session.call("blender_export", { action: "export", names: ["Tree"], path: "C:/models/tree.glb" });
  assert.equal(exported.isError, true, JSON.stringify(exported));
  assert.equal(json(exported).code, "FILES_OFF");
  // A later command is the next one the add-on gets: the export isn't on its way.
  const later = await session.call("blender_scene", { action: "list" });
  assert.notEqual(later.isError, true, JSON.stringify(later));
  assert.deepEqual(addon.received.slice(count).map((cmd) => `${cmd.type} ${cmd.payload.action}`), ["blender_scene list"]);
  assert.deepEqual(inspected(), ["FromCloud", "FromLocal"], "each command runs once, in order");

  // 4. Four views at the size limit come through whole, in order.
  const four = await session.call("blender_view", { action: "render", views: VIEWS, resolution: 1024 });
  assert.notEqual(four.isError, true, JSON.stringify(four).slice(0, 500));
  assert.deepEqual(json(four), { ok: true, views: VIEWS, resolution: 1024 });
  assert.deepEqual(four.content.slice(1).map((c) => [c.type, c.data.length, c.data[0], c.mimeType]),
    VIEWS.map((view, i) => ["image", picture(view, i).image_base64.length, "ABCD"[i], "image/png"]));
  // An add-on that doesn't know `views` answers one image: the result says it is older.
  const old = await session.call("blender_view", { action: "render", views: VIEWS, names: ["Tree"] });
  assert.deepEqual(old.content.map((c) => c.type), ["text", "image"]);
  assert.match(json(old).hint, /Blender add-on is older/);

  // An empty parent clears it: the call goes through as it is.
  const cleared = await session.call("blender_scene", { action: "parent", name: "Rig", parent: "" });
  assert.notEqual(cleared.isError, true, JSON.stringify(cleared));
  assert.equal(addon.received.at(-1).payload.parent, "");

  // The machine token stays on the PC: in no result, status or log line.
  const machineToken = readFileSync(BROKER_TOKEN_PATH, "utf8").trim();
  assert.ok(machineToken);
  const told = { list, about, cloudAnswer, exported, later, old, cleared, status: await status(), four: four.content[0], health: await (await fetch(`http://127.0.0.1:${bridgePort}/health`)).json() };
  assert.ok(!JSON.stringify(told).includes(machineToken), "the machine token is in a result or a status");

  // 5. The cloud session ends: so does its Blender child.
  assert.equal((await status()).sessions, 1);
  await session.transport.terminateSession();
  await until(async () => (await status()).sessions === 0, "the Blender child to end", 15_000);

  assert.ok(!logs.some((line) => line.includes(device.token)), "the device token is in the log");
  assert.ok(!logs.some((line) => line.includes(machineToken)), "the machine token is in the log");
});

test("a cloud session sends a model from Blender into Studio by name", { timeout: 60_000, skip: existsSync(BLENDER_SDK) ? false : "blender/ has no node_modules" }, async (t) => {
  const stops = [];
  t.after(async () => {
    for (const stop of stops.reverse()) await stop().catch(() => {});
  });
  const cloud = await startCloud();
  stops.push(() => cloud.close());
  const device = await pairCompanion(cloud.store);
  const settings = openSettings(join(SANDBOX, "companion-model.json"));
  settings.set({ server: cloud.base, token: device.token, device: "Home PC" });
  const brokerPort = await freePort();
  const bridgePort = await freePort();
  const logs = [];
  const companion = await runCompanion({ settings, brokerPort, bridgePort, pipeName: newPipe(), log: (line) => logs.push(line) });
  stops.push(() => companion.stop());
  await until(() => logs.includes("state: connected") && logs.includes("broker: reporting"), "the companion");
  let building = { ok: true, note: "fake plugin's own note." };
  const plugin = fakePlugin(brokerPort, readFileSync(BROKER_TOKEN_PATH, "utf8").trim(), (cmd) => (cmd.type === "editable_mesh_build" ? building : undefined));
  stops.push(async () => plugin.stop());

  // An add-on that writes the file as Blender does, or fails, or is cut off, or writes elsewhere.
  let glb = makeTriangleGlb();
  const addon = fakeAddon(bridgePort, ({ payload }) => {
    if (payload.action !== "export") return undefined;
    if (payload.names[0] === "Broken") return { error: `Error: Python: Traceback (most recent call last):\n  File "C:\\Program Files\\Blender Foundation\\x.py", line 1\nPermissionError: [Errno 13] Permission denied: '~\\\\AppData\\\\Local\\\\${basename(payload.path)}'` }; // as the add-on says it
    if (payload.names[0] === "Start") return { error: "Blender didn't start without a window within 60 s (D:\\Work\\blender.exe): missing DLL.", code: "BLENDER_START_FAILED" };
    if (payload.names[0] === "Crash") return { error: "Blender ended (Writing: E:/Work/blender.crash.txt).", code: "OUTCOME_UNKNOWN" };
    if (payload.names[0] === "Missing") return { error: "object not found: Missing" };
    if (glb) {
      mkdirSync(dirname(payload.path), { recursive: true });
      writeFileSync(payload.path, glb);
    }
    return { ok: true, path: payload.path, format: payload.format, total_triangles: 1 };
  });
  stops.push(async () => addon.stop());

  const session = await connect(cloud, "Claude Model");
  stops.push(() => session.client.close());
  const hidden = (result) => assert.ok(!/cloud-exports|companion-e2e-|AppData|Program Files|Work/.test(JSON.stringify(result)), `a PC path is in ${JSON.stringify(result)}`);

  const early = await session.call("asset", { action: "import", file: "chest" });
  assert.match(json(early).error, /"chest" doesn't exist/);
  hidden(early);

  const exported = await session.call("blender_export", { action: "export", names: ["Chest"], path: "chest.glb" });
  assert.deepEqual(json(exported), { ok: true, path: "chest", format: "glb", total_triangles: 1 });
  const folder = join(SANDBOX, "Roblox-MCP", "blender", "cloud-exports");
  assert.equal(dirname(addon.received.at(-1).payload.path), folder);
  assert.deepEqual(readdirSync(folder), ["chest.glb"]);

  const imported = await session.call("asset", { action: "import", file: "chest", parent: "Workspace" });
  assert.notEqual(imported.isError, true, JSON.stringify(imported));
  assert.equal(json(imported).via, "editable_mesh"); // no key here
  assert.match(json(imported).note, /no Open Cloud key/);
  hidden(imported);
  assert.match(json(imported).note, /^fake plugin's own note\. The PC has/);
  const built = plugin.received.find((cmd) => cmd.type === "editable_mesh_build");
  assert.equal(built.payload.name, "chest");
  assert.equal(built.payload.triangles.length, 1);

  // A failed export shows no path and leaves the model of that name as it was.
  const fails = async (names, words) => {
    const failed = await session.call("blender_export", { action: "export", names, path: "chest" });
    assert.match(json(failed).error, words);
    assert.match(json(failed).note, /^No new model was exported/);
    hidden(failed);
    assert.deepEqual(readdirSync(folder), ["chest.glb"]);
    assert.deepEqual(readFileSync(join(folder, "chest.glb")), makeTriangleGlb());
  };
  await fails(["Broken"], /^Blender failed or ended while writing/);
  await fails(["Missing"], /^object not found: Missing$/);
  const leftover = join(folder, ".left-by-a-late-export.glb");
  writeFileSync(leftover, "x");
  utimesSync(leftover, new Date(0), new Date(0));
  await fails(["Start"], /^Blender couldn't start on the PC/);
  await fails(["Crash"], /^Blender failed or ended/);
  glb = makeTriangleGlb().subarray(0, 40);
  await fails(["Chest"], /not a whole \.glb/);
  glb = null;
  await fails(["Chest"], /doesn't exist/);

  // A failed import doesn't say that anything came in.
  building = { error: "no mesh API" };
  const refused = json(await session.call("asset", { action: "import", file: "chest" }));
  assert.equal(refused.ok, false);
  assert.equal(refused.note, undefined);
});

test("the shell: off until the PC allows it, off again after a revoke, nothing of it in the cloud", { timeout: 90_000, skip: process.platform === "win32" ? false : "Windows PowerShell only" }, async (t) => {
  const stops = [];
  t.after(async () => {
    for (const stop of stops.reverse()) await stop().catch(() => {});
  });
  const cloudLog = [];
  const cloud = await startCloud((...line) => cloudLog.push(line));
  stops.push(() => cloud.close());
  const audited = [];
  const { addAudit } = cloud.store;
  cloud.store.addAudit = (row) => { audited.push(row); return addAudit.call(cloud.store, row); };
  const device = await pairCompanion(cloud.store);
  const settings = openSettings(join(SANDBOX, "shell-companion.json"));
  settings.set({ server: cloud.base, token: device.token, device: "Home PC" });
  const pipeName = newPipe();
  const logs = [];
  const shellLogFile = join(SANDBOX, "shell.log");
  const companion = await runCompanion({ settings, brokerPort: await freePort(), pipeName, shellLogFile, log: (line) => logs.push(line) });
  stops.push(() => companion.stop());
  await until(() => logs.includes("state: connected"), "the companion's link");
  const { client, call } = await connect(cloud, "Claude One");
  stops.push(() => client.close());
  const run = (command) => call("shell", { action: "run", command, cwd: SANDBOX });

  const tool = (await client.listTools()).tools.find(({ name }) => name === "shell");
  assert.equal(tool.annotations.destructiveHint, true);
  const refused = json(await run("'x'"));
  assert.equal(refused.code, "SHELL_OFF");
  assert.match(refused.error, /node "\$env:USERPROFILE\\\.gaxia-rbx-tools\\\d+\.\d+\.\d+\\companion\\install\.mjs" allow-shell$/);
  assert.equal(existsSync(shellLogFile), false);

  assert.deepEqual(JSON.parse(await askPipe(pipeName, "allow-shell")), { shell: "on" });
  assert.equal(JSON.parse(await askPipe(pipeName, "status")).shell, "on");
  const ran = json(await run("Write-Output 'สวัสดี-only-here'"));
  assert.deepEqual([ran.output, ran.exit_code, ran.pc], ["สวัสดี-only-here\r\n", 0, "Home PC"]);
  assert.match(readFileSync(shellLogFile, "utf8"), /สวัสดี-only-here/);
  assert.ok(audited.some(({ detail }) => detail.type === "shell run"));
  assert.ok(!JSON.stringify([audited, logs, cloudLog]).includes("only-here"), "a command in a log that isn't the PC's shell log");

  const cut = run("Start-Sleep 60");
  await until(async () => JSON.parse(await askPipe(pipeName, "status")).commands === 1, "the command");
  await cloud.store.revokeDevice(OWNER, device.id, Date.now());
  cloud.app.companionRelay.forgetDevice(device.id);
  await until(() => logs.includes("state: revoked"), "the revoke");
  await until(async () => JSON.parse(await askPipe(pipeName, "status")).commands === 0, "the command's end");
  assert.equal(JSON.parse(await askPipe(pipeName, "status")).shell, "off");
  assert.match(JSON.parse(await askPipe(pipeName, "allow-shell")).error, /isn't paired/);
  await cut.catch(() => {});
});

test("the shell in the running companion: Disconnect ends it even when that can't be saved, and so do a new pairing and a lost cloud", { timeout: 90_000, skip: process.platform === "win32" ? false : "Windows PowerShell only" }, async (t) => {
  const stops = [];
  t.after(async () => {
    for (const stop of stops.reverse()) await stop().catch(() => {});
  });
  const requests = []; // what the island asks for, through the broker's mailbox
  const calls = []; // what the cloud sends
  const answers = new Map();
  let offline = false;
  const token = "device-token-e2e";
  let seq = 0;
  const reply = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  const fetch = async (url, { body } = {}) => {
    const { pathname } = new URL(url);
    if (pathname === "/companion/report") return reply({ requests: requests.splice(0) });
    if (offline) throw new Error("offline");
    if (pathname === "/companion/poll") {
      for (let i = 0; i < 10 && calls.length === 0; i++) await sleep(20);
      return reply({ relay: "r", events: calls.splice(0).map((event) => ({ seq: ++seq, session: "session-one", server: "shell", ...event })) });
    }
    if (pathname === "/companion/messages") {
      for (const { message } of JSON.parse(body).items) if (message) answers.set(message.id, JSON.parse(message.result.content[0].text));
      return reply({ ok: true });
    }
    if (pathname === "/studio/pair/start") return reply({ code: "ABCD", token, expires_in: 600 });
    if (pathname === "/studio/pair/status") return reply({ status: "paired", device: { name: "Home PC" } });
    return reply({ ok: true });
  };
  const settings = openSettings(join(SANDBOX, "shell-main.json"));
  settings.set({ server: "https://cloud.example", token, device: "Home PC" });
  const pipeName = newPipe();
  const logs = [];
  const companion = await runCompanion({ settings, fetch, lostMs: 3_000, brokerPort: await freePort(), pipeName, shellLogFile: join(SANDBOX, "shell-main.log"), log: (line) => logs.push(line) });
  stops.push(() => companion.stop());
  const status = async () => JSON.parse(await askPipe(pipeName, "status"));
  let ids = 0;
  const start = async () => {
    assert.deepEqual(JSON.parse(await askPipe(pipeName, "allow-shell")), { shell: "on" });
    const id = ++ids;
    calls.push({ type: "open", client: "Claude", identity: "identity-one" }, { type: "message", message: { jsonrpc: "2.0", id, method: "tools/call", params: { name: "shell", arguments: { action: "run", command: "Start-Sleep 80", cwd: SANDBOX } } } });
    await until(async () => (await status()).commands === 1, "the command");
    return id;
  };
  const ended = () => until(async () => (await status()).commands === 0, "the command's end");
  await until(() => logs.includes("state: connected"), "the link");

  const { clearPairing } = settings;
  settings.clearPairing = () => { throw Object.assign(new Error("EACCES"), { code: "EACCES" }); };
  await start();
  requests.push({ action: "unpair" });
  await ended();
  assert.equal((await status()).shell, "off");
  settings.clearPairing = clearPairing;

  await start();
  requests.push({ action: "pair", server: "https://cloud.example" });
  await ended();
  assert.equal((await status()).shell, "off", "a new pairing needs a new yes");
  await until(async () => (await status()).state === "connected", "the new pairing's link");

  await start();
  offline = true;
  await ended();
  assert.equal((await status()).shell, "on", "access stays; only the commands end");
  assert.match(readFileSync(join(SANDBOX, "shell-main.log"), "utf8").trim().split("\n").at(-1), /no contact with the cloud/);
});

test("files and the board: closed until the PC allows a folder, closed again after a revoke, no contents in the cloud", { timeout: 90_000 }, async (t) => {
  const stops = [];
  t.after(async () => {
    for (const stop of stops.reverse()) await stop().catch(() => {});
  });
  const cloudLogs = [];
  const cloud = await startCloud((line) => cloudLogs.push(line));
  stops.push(() => cloud.close());
  const audited = [];
  const { addAudit } = cloud.store;
  cloud.store.addAudit = (row) => { audited.push(row); return addAudit.call(cloud.store, row); };
  const device = await pairCompanion(cloud.store);
  const settings = openSettings(join(SANDBOX, "companion-files.json"));
  settings.set({ server: cloud.base, token: device.token, device: "Home PC" });
  const games = join(realpathSync.native(SANDBOX), "games");
  mkdirSync(join(games, "private"), { recursive: true });
  const filesFolder = join(SANDBOX, "files-data");
  const pipeName = newPipe();
  const logs = [];
  const companion = await runCompanion({ settings, brokerPort: await freePort(), pipeName, filesFolder, guarded: [], version: "8.24.0", log: (line) => logs.push(line) });
  stops.push(() => companion.stop());
  await until(() => logs.includes("state: connected"), "the companion's link");
  const { client, call } = await connect(cloud, "Claude Files");
  stops.push(() => client.close());
  const names = (await client.listTools()).tools.map((tool) => tool.name);
  assert.ok(names.includes("files") && names.includes("board"));

  const path = join(games, "one", "src", "ร้านค้า.luau");
  assert.equal(json(await call("files", { action: "write", path, content: "x" })).code, "NO_FOLDER");
  const pipe = async (line) => JSON.parse(await askPipe(pipeName, line));
  const wanted = JSON.stringify({ folder: games, except: ["private"] });
  assert.deepEqual(await pipe(`allow-folder ${JSON.stringify({ folder: games, except: ["private"], check: true })}`), { would: { path: games, except: [join(games, "private")] } });
  assert.deepEqual((await pipe("status")).folders, [], "a look changes nothing");
  assert.match((await pipe('allow-folder {"folder":"nope"}')).error, /full path/);
  assert.match((await pipe("allow-folder nonsense")).error, /JSON/);
  assert.equal((await pipe(`allow-folder ${wanted}`)).folders.length, 1);

  const secret = "ความลับในไฟล์";
  const made = json(await call("files", { action: "write", path, content: `-- ${secret}\n` }));
  assert.equal(made.ok, true, JSON.stringify(made));
  const edited = json(await call("files", { action: "edit", path, expected_hash: made.hash, edits: [{ find: secret, replace: `${secret} 2` }] }));
  assert.equal(readFileSync(path, "utf8"), `-- ${secret} 2\n`);
  assert.ok(readFileSync(edited.backup, "utf8").includes(secret));
  assert.equal(json(await call("files", { action: "read", path: join(games, "private", "x") })).code, "OFF_LIMITS");
  const bytes = randomBytes(9 * 1024 * 1024);
  writeFileSync(join(games, "place.rbxl"), bytes);
  const parts = [];
  for (let part = 1; part <= 3; part++) parts.push(Buffer.from((await call("files", { action: "fetch", path: join(games, "place.rbxl"), part })).content[1].resource.blob, "base64"));
  assert.ok(Buffer.concat(parts).equals(bytes), "9 MB came through the cloud byte for byte");
  mkdirSync(join(games, "one", ".git"));
  writeFileSync(join(games, "one", ".git", "HEAD"), "ref: refs/heads/main\n");
  assert.equal(json(await call("board", { action: "note", project: join(games, "one"), chat: "me", text: secret })).ok, true);

  // The cloud keeps the tool and action, never a path or text.
  const audit = JSON.stringify(audited);
  assert.ok(audit.includes("files write") && audit.includes("board note"));
  for (const word of [secret, "ร้านค้า", "games", "place.rbxl"]) assert.ok(!audit.includes(word) && !cloudLogs.join("\n").includes(word), word);
  assert.ok(!logs.join("\n").includes(secret));

  await cloud.store.revokeDevice(OWNER, device.id, Date.now());
  cloud.app.companionRelay.forgetDevice(device.id);
  await until(() => logs.includes("state: revoked"), "the revoke");
  assert.deepEqual((await pipe("status")).folders, []);
  assert.equal(settings.get().files, undefined);
  assert.match((await pipe(`allow-folder ${wanted}`)).error, /isn't paired/);
  assert.equal(readFileSync(join(filesFolder, "files.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l).event).join(), "create,write,refused,fetch,fetch,fetch,board note");
});
