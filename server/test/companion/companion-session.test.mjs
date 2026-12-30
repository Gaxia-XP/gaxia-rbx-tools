// Cloud MCP sessions that run through a companion: an MCP client on /mcp, the real cloud
// app with a memory store, the real link (companion/link.mjs), and fake child servers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import http from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ElicitRequestSchema, ToolListChangedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { createCloudApp } from "../../cloud/app.mjs";
import { createCompanionSession, GIF_MAX_BYTES } from "../../cloud/companion-session.mjs";
import { SERVER_VERSION } from "../../cloud/cloud-tools.mjs";
import { createSigner, randomSecret, sha256Hex } from "../../cloud/crypto.mjs";
import { createMemoryStore } from "../../cloud/store-memory.mjs";
import { createLink } from "../../../companion/link.mjs";

const OWNER = "1001";
const COOKIE_SECRET = "c".repeat(40);
const TEXT = {
  COMPANION_OFFLINE: "The companion on Home PC isn't running or has no internet. Turn the PC on and sign in to Windows; it starts by itself.",
  NOT_DELIVERED: "The command didn't reach the PC. Nothing ran; try again.",
  OUTCOME_UNKNOWN: "The PC went away while this ran. It may have finished: check the place before trying again.",
};
const BLENDER_TEXT = {
  OUTCOME_UNKNOWN: "The PC went away while this ran. It may have finished: check Blender (blender_scene list) before trying again.",
  COMPANION_OUTDATED: "The companion on Home PC is older than the cloud and can't do this yet. Run its install command again on the PC (/gaxia-rbx-tools:setup).",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(check, what, ms = 8000) {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) assert.fail(`timed out waiting for ${what}`);
    await sleep(5);
  }
}

// ── the pieces ──

async function startCloud(t, { clock = { ahead: 0 }, uploadIdleMs, ...companionOptions } = {}) {
  const store = createMemoryStore();
  await store.upsertUser({ id: OWNER, name: "Maker" }, Date.now());
  await store.addClient({ client_id: "test", secret_hash: "x", name: "Claude", redirect_uris: [] }, Date.now());
  const server = http.createServer((req, res) => app.handle(req, res));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const logs = [];
  const app = createCloudApp({
    store, publicUrl: base, cookieSecret: COOKIE_SECRET, roblox: {}, allowedUserIds: new Set([OWNER]),
    now: () => Date.now() + clock.ahead, log: (line) => logs.push(line),
    relayOptions: { pollHoldMs: 100, controlHoldMs: 100 },
    companionOptions: { pollHoldMs: 100, ...companionOptions }, uploadIdleMs,
  });
  t.after(async () => {
    await app.close();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });
  return { app, base, clock, logs, store };
}

/** A paired device of `kind`: { id, token }. */
async function pair({ store }, kind, name = "Home PC", options) {
  const token = randomSecret("rbp");
  const code = sha256Hex(token + "code");
  await store.putPending({ token_hash: sha256Hex(token), code_hash: code, label: "", kind, expires_at: Date.now() + 60_000 });
  const { id } = await store.approvePending(code, OWNER, name, Date.now(), options);
  return { id, token };
}

/** Post a form as the signed-in owner. */
async function post({ base }, path, fields) {
  const cookie = `rbx_s=${createSigner(COOKIE_SECRET).sign({ t: "s", uid: OWNER, name: "Maker", sid: "web" }, Date.now() + 60_000)}`;
  const page = await (await fetch(`${base}/pair`, { headers: { cookie } })).text();
  const csrf = /name="csrf" value="([^"]+)"/.exec(page)[1];
  return fetch(base + path, {
    method: "POST", redirect: "manual", headers: { cookie, origin: base, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ csrf, ...fields }).toString(),
  });
}

const textResult = (value) => ({ content: [{ type: "text", text: JSON.stringify(value) }] });

/** The companion's program: the real link, with children that are MCP servers in this process. `serve(params, child, signal)` answers a call. */
async function startPc(t, { app, base }, device, { serve = ({ name }) => textResult({ did: name }), version = SERVER_VERSION, ...options } = {}) {
  const children = [];
  const spawnChild = ({ server, session, identity, client, onMessage, onExit }) => {
    const mcp = new Server({ name: "fake", version: "1.0.0" }, { capabilities: { tools: {} } });
    const transport = { start: async () => {}, send: async (message) => onMessage(message), close: async () => transport.onclose?.() };
    const child = {
      server, session, identity, client, mcp, calls: [], cancelled: 0, stopped: false,
      send: (message) => transport.onmessage(message),
      stop: async () => { child.stopped = true; await mcp.close(); },
      die: () => { child.stopped = true; onExit({ code: 1, signal: null, stderr: "" }); },
    };
    mcp.setRequestHandler(CallToolRequestSchema, (req, { signal }) => {
      child.calls.push(req.params);
      signal.addEventListener("abort", () => { child.cancelled++; });
      return serve(req.params, child, signal);
    });
    mcp.connect(transport);
    children.push(child);
    return child;
  };
  const link = createLink({ server: base, token: device.token, version, spawnChild, ...options });
  t.after(() => link.stop());
  link.start();
  await until(() => app.companionRelay.online(device.id), "the companion's first poll");
  return { children, link };
}

/** An MCP client on /mcp. `answer(params)` makes it one that can be asked. */
async function connect(t, { base, store }, { name = "Claude Test", answer } = {}) {
  const token = randomSecret("rba");
  await store.putTokens([{ token_hash: sha256Hex(token), kind: "access", client_id: "test", user_id: OWNER, family_id: "f", expires_at: Date.now() + 3_600_000 }]);
  const client = new Client({ name, version: "1.0.0" }, { capabilities: answer ? { elicitation: {} } : {} });
  if (answer) client.setRequestHandler(ElicitRequestSchema, (req) => answer(req.params));
  const heard = { listChanged: 0 };
  client.setNotificationHandler(ToolListChangedNotificationSchema, () => { heard.listChanged++; });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  t.after(() => client.close().catch(() => {}));
  const call = (tool, args, options) => client.callTool({ name: tool, arguments: args }, undefined, options);
  return { client, heard, call, status: () => call("studio", { action: "status" }) };
}

async function paired(t, pcOptions, cloudOptions) {
  const cloud = await startCloud(t, cloudOptions);
  const device = await pair(cloud, "companion");
  return { cloud, device, ...(await startPc(t, cloud, device, pcOptions)) };
}

const json = (result) => JSON.parse(result.content[0].text);
function assertError(result, code, text = TEXT[code]) {
  assert.equal(result.isError, true, JSON.stringify(result));
  assert.deepEqual(json(result), { error: text, code });
}
const never = () => new Promise(() => {});
const commands = (cloud) => cloud.store.audit.filter((row) => row.kind === "command");

// ── the way through ──

test("with a companion the list comes from the cloud and a call runs on the PC", async (t) => {
  const cloud = await startCloud(t);
  const device = await pair(cloud, "companion");
  const { client, call } = await connect(t, cloud);
  assert.equal(client.getServerCapabilities().tools.listChanged, true);
  const { tools } = await client.listTools(); // no companion runs yet
  const actions = tools.find((tool) => tool.name === "studio").inputSchema.properties.action.enum;
  assert.ok(actions.includes("lease"));
  assert.ok(!tools.some((tool) => tool.name === "design"));

  const { children } = await startPc(t, cloud, device);
  const args = { action: "tree", path: "game.Workspace", note: "ด่าน 1" };
  assert.deepEqual(await call("explore", args), textResult({ did: "explore" }));
  assert.deepEqual(children[0].calls, [{ name: "explore", arguments: args }]);
  assert.equal(children[0].client, "Claude Test");
  assert.equal(children[0].mcp.getClientVersion().name, "Claude Test");
  assert.equal(children[0].mcp.getClientCapabilities().elicitation, undefined);
  await call("explore", args);
  assert.equal(children.length, 1, "one child per session");
});

test("a refusal of the companion comes back as it is", async (t) => {
  const { children, cloud } = await paired(t);
  const { call } = await connect(t, cloud);
  const result = await call("script", { action: "sync" });
  assert.equal(result.isError, true);
  assert.equal(json(result).code, "FILES_OFF");
  assert.deepEqual(children[0].calls, []);
});

test("the child's question reaches the MCP client and the answer goes back", async (t) => {
  const ask = { message: "ลบแมพ?", requestedSchema: { type: "object", properties: { allow: { type: "boolean" } } } };
  const { children, cloud } = await paired(t, { serve: async (_params, child) => textResult(await child.mcp.elicitInput(ask)) });
  const asked = [];
  const { call } = await connect(t, cloud, { answer: (params) => { asked.push(params); return { action: "accept", content: { allow: true } }; } });
  assert.deepEqual(json(await call("script", { action: "run" })), { action: "accept", content: { allow: true } });
  assert.equal(asked.length, 1);
  assert.equal(asked[0].message, `Home PC: ${ask.message}`, "it says which PC asks");
  assert.ok(children[0].mcp.getClientCapabilities().elicitation);
});

test("with only a Studio device the old path is used; the path changes between calls", async (t) => {
  const cloud = await startCloud(t);
  await pair(cloud, "studio", "Studio PC");
  const { client, heard, status } = await connect(t, cloud);
  const actionsNow = async () => (await client.listTools()).tools.find((tool) => tool.name === "studio").inputSchema.properties.action.enum;
  assert.ok(!(await actionsNow()).includes("lease"));
  assert.equal(json(await status()).mode, "cloud");
  assert.equal(cloud.app.companionRelay.links.size, 0);
  assert.equal(heard.listChanged, 0);

  const device = await pair(cloud, "companion");
  const { children } = await startPc(t, cloud, device);
  assert.equal(json(await status()).did, "studio");
  await until(() => heard.listChanged === 1, "the news of another list");
  assert.ok((await actionsNow()).includes("lease"));

  assert.equal((await post(cloud, "/devices/revoke", { id: device.id })).status, 302);
  await until(() => children[0].stopped, "the child's end");
  assert.equal(json(await status()).mode, "cloud");
  await until(() => heard.listChanged === 2, "the news of the old list");
});

// ── Blender ──

const enumOf = (tools, name) => tools.find((tool) => tool.name === name)?.inputSchema.properties.action.enum;

test("paired with a companion the list has Blender", async (t) => {
  const cloud = await startCloud(t);
  await pair(cloud, "companion");
  const { client } = await connect(t, cloud);
  const { tools } = await client.listTools();
  const scene = enumOf(tools, "blender_scene");
  assert.ok(scene.includes("list") && !scene.includes("save"));
  assert.deepEqual(enumOf(tools, "blender_export"), ["check", "export"]);
  assert.ok(!tools.some((tool) => tool.name === "blender_python"));
  assert.ok(enumOf(tools, "studio").includes("lease"), "the Studio tools come too");
  assert.equal(new Set(tools.map((tool) => tool.name)).size, tools.length);

  const studioOnly = await startCloud(t);
  await pair(studioOnly, "studio", "Studio PC");
  const direct = await connect(t, studioOnly);
  assert.ok(!(await direct.client.listTools()).tools.some((tool) => tool.name.startsWith("blender_")));
});

test("a Blender call goes to a Blender child, a Studio call to a Studio child", async (t) => {
  const { children, cloud } = await paired(t, { serve: ({ name }, child) => textResult({ did: name, server: child.server }) });
  const { call } = await connect(t, cloud);
  assert.deepEqual(json(await call("blender_scene", { action: "list" })), { did: "blender_scene", server: "blender" });
  assert.deepEqual(json(await call("explore", { action: "tree" })), { did: "explore", server: "roblox" });
  assert.deepEqual(json(await call("blender_model", { action: "primitive", kind: "cube" })), { did: "blender_model", server: "blender" });
  assert.deepEqual(children.map((child) => child.server), ["blender", "roblox"]);
  assert.deepEqual(children[0].calls.map((c) => c.name), ["blender_scene", "blender_model"]);
  assert.deepEqual(children[1].calls.map((c) => c.name), ["explore"]);
  assert.equal(children[0].mcp.getClientVersion().name, "Claude Test");
  assert.notEqual(children[0].session, children[1].session);
});

test("a hidden Blender action called anyway gets the PC's refusal", async (t) => {
  const { children, cloud } = await paired(t);
  const { call } = await connect(t, cloud);
  assert.equal(json(await call("blender_export", { action: "export", names: ["A"], path: "C:/a.glb" })).code, "FILES_OFF");
  assert.equal(json(await call("blender_python", { code: "print(1)" })).code, "ACTION_OFF");
  assert.equal(json(await call("blender_model", { action: "modifier", name: "A", type: ["BEVEL"] })).code, "ACTION_OFF");
  assert.ok(children.every((child) => child.calls.length === 0));
});

test("a Blender call cut after it was sent: OUTCOME_UNKNOWN in Blender's words", async (t) => {
  const { children, cloud, link } = await paired(t, { serve: never }, { offlineMs: 400 });
  const { call } = await connect(t, cloud);
  const running = call("blender_scene", { action: "list" });
  await until(() => children[0]?.calls.length === 1, "the call");
  await link.stop();
  assertError(await running, "OUTCOME_UNKNOWN", BLENDER_TEXT.OUTCOME_UNKNOWN);
});

test("the audit row names the Blender action", async (t) => {
  const { cloud, device } = await paired(t);
  const { call } = await connect(t, cloud);
  await call("blender_scene", { action: "list", names: ["SECRET"] });
  await call("blender_python", { code: "SECRET" });
  await call("blender_scene", { action: "SECRET" });
  const row = (type, ok) => ({ user_id: OWNER, device_id: device.id, kind: "command", detail: { type, ok } });
  assert.deepEqual(commands(cloud), [row("blender_scene list", true), row("blender_python", false), row("blender_scene", false)]);
});

// ── what goes wrong ──

test("no companion running: COMPANION_OFFLINE, and the next call works once it runs", async (t) => {
  const cloud = await startCloud(t);
  const device = await pair(cloud, "companion");
  const { status } = await connect(t, cloud);
  assertError(await status(), "COMPANION_OFFLINE");
  await startPc(t, cloud, device);
  assert.equal(json(await status()).did, "studio");
});

test("the store fails for a moment: its words stay here, and the next call works", async (t) => {
  const { cloud } = await paired(t);
  const { status } = await connect(t, cloud);
  const { companionsOf } = cloud.store;
  cloud.store.companionsOf = async () => { throw new Error("db.internal refused"); };
  await assert.rejects(status(), /nothing ran, try again/);
  cloud.store.companionsOf = companionsOf;
  assert.equal(json(await status()).did, "studio");
});

test("the PC goes away while a call runs: OUTCOME_UNKNOWN", async (t) => {
  const { children, cloud, link } = await paired(t, { serve: never }, { offlineMs: 400 });
  const { status } = await connect(t, cloud);
  const running = status();
  await until(() => children[0]?.calls.length === 1, "the call");
  await link.stop();
  assertError(await running, "OUTCOME_UNKNOWN");
});

test("revoking ends the call in flight; the next one takes the Studio path", async (t) => {
  const { children, cloud, device } = await paired(t, { serve: never });
  const { status } = await connect(t, cloud);
  const running = status();
  await until(() => children[0]?.calls.length === 1, "the call");
  await post(cloud, "/devices/revoke", { id: device.id });
  assertError(await running, "OUTCOME_UNKNOWN");
  const after = json(await status());
  assert.equal(after.mode, "cloud");
  assert.equal(after.pluginConnected, false);
  assert.equal(cloud.app.companionRelay.links.size, 0);
});

test("pairing the same PC again ends the old one's calls and the next goes to the new pairing", async (t) => {
  const { children, cloud } = await paired(t, { serve: never });
  const { heard, status } = await connect(t, cloud);
  const running = status();
  await until(() => children[0]?.calls.length === 1, "the call");
  const [old] = await cloud.store.companionsOf(OWNER);
  const start = await (await fetch(`${cloud.base}/studio/pair/start`, { method: "POST", body: JSON.stringify({ kind: "companion" }) })).json();
  assert.equal((await post(cloud, "/pair", { code: start.code, name: "Home PC", replace: old.id })).status, 200);
  assertError(await running, "OUTCOME_UNKNOWN");
  const [{ id }, ...others] = await cloud.store.companionsOf(OWNER);
  assert.deepEqual(others, []);
  await startPc(t, cloud, { id, token: start.token });
  assert.equal(json(await status()).did, "studio");
  assert.equal(heard.listChanged, 0, "the list is the same");
});

// ── several PCs ──

test("two PCs: chats that share one MCP session work on both at once", async (t) => {
  const cloud = await startCloud(t);
  let finish;
  const home = await startPc(t, cloud, await pair(cloud, "companion", "Home PC"), {
    serve: ({ name }) => (name === "studio" ? new Promise((r) => { finish = () => r(textResult({ on: "home" })); }) : textResult({ on: "home" })),
  });
  const notebook = await startPc(t, cloud, await pair(cloud, "companion", "Notebook"), { serve: () => textResult({ on: "notebook" }) });
  const { call, client, heard, status } = await connect(t, cloud);
  assert.ok((await client.listTools()).tools.every((tool) => tool.inputSchema.properties.pc));
  const refused = await status();
  assert.deepEqual([json(refused).code, refused.isError], ["PC_NOT_CHOSEN", true]);
  assert.deepEqual([home.children.length, notebook.children.length], [0, 0], "nothing started on either PC");

  const slow = call("studio", { action: "status", pc: "Home PC" });
  await until(() => finish, "the call on Home PC");
  const other = json(await call("studio", { action: "status", pc: "notebook" }));
  assert.deepEqual([other.on, other.companion.device], ["notebook", "Notebook"]);
  finish();
  assert.deepEqual([json(await slow).on, json(await slow).companion.device], ["home", "Home PC"]);
  assert.equal(json(await call("blender_scene", { action: "list", pc: "Home PC" })).on, "home");
  assert.equal(json(await call("shell", { action: "run", command: "dir", pc: "Home PC" })).on, "home");
  assert.deepEqual([home.children.map((c) => c.server), notebook.children.map((c) => c.server)], [["roblox", "blender", "shell"], ["roblox"]]);
  assert.deepEqual(home.children[2].calls, [{ name: "shell", arguments: { action: "run", command: "dir" } }], "the PC never sees `pc`");
  assert.equal(heard.listChanged, 0);
  await client.transport.terminateSession();
  await until(() => [...home.children, ...notebook.children].every((c) => c.stopped), "the children's end on both PCs");
});

/** Requests on one MCP session, with ids of our own choice: claude.ai gives all of them id 1. */
async function rawSession(cloud) {
  const token = randomSecret("rba");
  await cloud.store.putTokens([{ token_hash: sha256Hex(token), kind: "access", client_id: "test", user_id: OWNER, family_id: "f", expires_at: Date.now() + 3_600_000 }]);
  const send = (message, session) => fetch(`${cloud.base}/mcp`, {
    method: "POST", signal: AbortSignal.timeout(5000),
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream", ...(session && { "mcp-session-id": session }) },
    body: JSON.stringify({ jsonrpc: "2.0", ...message }),
  });
  const first = await send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "raw", version: "1" } } });
  const session = first.headers.get("mcp-session-id");
  assert.equal(answerIn(await first.text()).id, 1);
  await send({ method: "notifications/initialized" }, session);
  return {
    send: (message) => send(message, session),
    notify: (method, params) => send({ method, params }, session),
    call: async (id, name, args) => answerIn(await (await send({ id, method: "tools/call", params: { name, arguments: args } }, session)).text()),
  };
}
const answerIn = (stream) => stream.split("\n").filter((line) => line.startsWith("data: {")).map((line) => JSON.parse(line.slice(6))).find((m) => "result" in m || "error" in m);

test("two chats' calls with the same request id each get their own answer", async (t) => {
  const cloud = await startCloud(t);
  let finish;
  await startPc(t, cloud, await pair(cloud, "companion", "Home PC"), { serve: () => new Promise((r) => { finish = () => r(textResult({ on: "home" })); }) });
  await startPc(t, cloud, await pair(cloud, "companion", "Notebook"), { serve: () => textResult({ on: "notebook" }) });
  const { call } = await rawSession(cloud);
  const slow = call(1, "shell", { action: "run", command: "dir", pc: "Home PC" });
  await until(() => finish, "the call on Home PC");
  const other = await call(1, "shell", { action: "run", command: "dir", pc: "Notebook" });
  finish();
  assert.deepEqual([other, await slow].map((answer) => [answer.id, json(answer.result).on]), [[1, "notebook"], [1, "home"]]);
});

test("a cancel stops the call it names, and none when two calls have that id", async (t) => {
  const stopped = [], waiting = [];
  const { cloud } = await paired(t, { serve: ({ arguments: { command } }, _child, signal) => new Promise((resolve) => {
    waiting.push({ command, finish: () => resolve(textResult({ did: command })) });
    signal.addEventListener("abort", () => { stopped.push(command); resolve(textResult({})); });
  }) });
  const { call, notify } = await rawSession(cloud);
  const run = (id, command) => call(id, "shell", { action: "run", command });
  const twins = [run(1, "a"), run(1, "b")];
  await until(() => waiting.length === 2, "both calls");
  const single = run("x", "c").catch(() => "cancelled");
  await until(() => waiting.length === 3, "the third call");
  await notify("notifications/cancelled", { requestId: 1 });
  await notify("notifications/cancelled", { requestId: "x" });
  await until(() => stopped.length > 0, "the cancel on the PC");
  assert.deepEqual(stopped, ["c"]);
  for (const { finish } of waiting) finish();
  assert.deepEqual((await Promise.all(twins)).map(({ result }) => json(result).did), ["a", "b"]);
  await single;
});

test("one call after another with the same id: every cancel stops its own, also after a refused request", async (t) => {
  const stopped = [], started = [];
  const { cloud } = await paired(t, { serve: ({ arguments: { command } }, _child, signal) => new Promise((resolve) => {
    started.push(command);
    signal.addEventListener("abort", () => { stopped.push(command); resolve(textResult({})); });
  }) });
  const { call, notify, send } = await rawSession(cloud);
  const again = await send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "raw", version: "1" } } });
  assert.equal(again.status, 400);
  for (const command of ["a", "b", "c"]) {
    call(1, "shell", { action: "run", command }).catch(() => {}); // a cancelled call gets no answer
    await until(() => started.includes(command), `the start of ${command}`);
    await notify("notifications/cancelled", { requestId: 1 });
    await until(() => stopped.includes(command), `the stop of ${command}`);
  }
  assert.deepEqual(stopped, ["a", "b", "c"]);
});

test("a chat that still names its PC after the last one was unpaired hears of the other tools", async (t) => {
  const { cloud, device } = await paired(t);
  const { call, heard } = await connect(t, cloud);
  await call("studio", { action: "status", pc: "Home PC" });
  await cloud.store.revokeDevice(OWNER, device.id, Date.now());
  assert.equal(json(await call("studio", { action: "status", pc: "Home PC" })).code, "PC_UNKNOWN");
  await until(() => heard.listChanged === 1, "list_changed");
});

test("a call cancelled while its PC is looked up runs nothing, and the next one tells of the other tools", async (t) => {
  const { cloud, device, children } = await paired(t);
  const { call, heard } = await connect(t, cloud);
  await call("studio", { action: "status" });
  await cloud.store.revokeDevice(OWNER, device.id, Date.now());
  const { companionsOf } = cloud.store;
  let go;
  cloud.store.companionsOf = (user) => new Promise((resolve) => { go = () => resolve(companionsOf(user)); });
  const cancel = new AbortController();
  const cancelled = assert.rejects(call("studio", { action: "status", pc: "Home PC" }, { signal: cancel.signal }));
  await until(() => go, "the lookup");
  cancel.abort();
  await cancelled;
  await sleep(50); // the cancel's own request
  cloud.store.companionsOf = companionsOf;
  go();
  await sleep(20);
  assert.deepEqual([heard.listChanged, children[0].calls.length], [0, 1]);
  await call("studio", { action: "status", pc: "Home PC" });
  await until(() => heard.listChanged === 1, "list_changed");
});

test("a place file goes to the PC that the upload names", async (t) => {
  const cloud = await startCloud(t);
  const home = await pair(cloud, "companion", "Home PC");
  const notebook = await pair(cloud, "companion", "Notebook");
  const { call, client } = await connect(t, cloud);
  const { url } = json(await call("studio", { action: "upload", file: "arena.rbxl", pc: "Notebook" }));
  assert.equal((await put(url, RBXL)).status, 200);
  const fetched = async ({ token }) => (await fetch(`${cloud.base}/companion/place`, {
    method: "POST", headers: { "x-mcp-token": token }, body: JSON.stringify({ session: client.transport.sessionId, name: "arena" }),
  })).status;
  assert.deepEqual([await fetched(home), await fetched(notebook)], [404, 200]);
});

test("the audit names the PC, not what the client sent", async (t) => {
  const cloud = await startCloud(t);
  await pair(cloud, "companion", "Home PC");
  const { id } = await pair(cloud, "companion", "Notebook");
  const { call } = await connect(t, cloud);
  await call("studio", { action: "pcs" });
  await call("studio", { action: "status", pc: "Notebook" });
  await call("studio", { action: "status", pc: "secret" });
  assert.deepEqual(commands(cloud).map(({ detail, device_id }) => [detail.type, detail.ok, device_id]),
    [["studio pcs", true, null], ["studio status", false, id], ["studio status", false, null]]);
});

test("revoke-all forgets the companion and ends the sessions", async (t) => {
  const { children, cloud } = await paired(t);
  const { status } = await connect(t, cloud);
  await status();
  await post(cloud, "/devices/revoke-all", {});
  await until(() => children[0].stopped, "the child's end");
  assert.equal(cloud.app.companionRelay.links.size, 0);
  assert.equal(cloud.app.sessions.size, 0);
});

test("a channel that closed is opened again under a new name, once for calls that come together", async (t) => {
  const { children, cloud } = await paired(t);
  const { status } = await connect(t, cloud);
  await Promise.all([status(), status(), status()]);
  assert.equal(children.length, 1);
  children[0].die();
  await until(() => channels(cloud) === 0, "the close");
  const results = await Promise.all([status(), status(), status()]);
  assert.deepEqual(results.map((r) => json(r).did), ["studio", "studio", "studio"]);
  assert.equal(children.length, 2);
  assert.notEqual(children[0].session, children[1].session);
  for (const { session } of children) assert.match(session, /^[A-Za-z0-9_-]{8,80}$/);
});

const channels = (cloud) => [...cloud.app.companionRelay.links.values()].reduce((sum, link) => sum + link.channels.size, 0);

test("TOO_MANY_SESSIONS comes with the PC's own words, and the next call asks again", async (t) => {
  let release;
  const { children, cloud } = await paired(t, { maxSessions: 1, serve: () => new Promise((r) => { release = () => r(textResult({ did: "it" })); }) });
  const first = await connect(t, cloud);
  const second = await connect(t, cloud);
  const running = first.status();
  await until(() => children[0]?.calls.length === 1, "the first call");
  assertError(await second.status(), "TOO_MANY_SESSIONS", "This PC already runs as many cloud sessions as it can, and all are busy. Try again when one is done.");
  release();
  await running;
  const again = second.status();
  await until(() => children[1]?.calls.length === 1, "the second session's child");
  release();
  assert.equal(json(await again).did, "it");
});

test("an answer too large to send says that the command ran", async (t) => {
  const { cloud } = await paired(t, { serve: () => textResult("x".repeat(15 * 1024 * 1024)) });
  const { status } = await connect(t, cloud);
  assertError(await status(), "ANSWER_TOO_LARGE", "The answer is too large to send. The command ran.");
});

test("an answer that is no tool result becomes a tool error without a stack", async (t) => {
  const { cloud } = await paired(t, {
    serve: ({ arguments: { action } }, child) => {
      if (action === "list") throw new Error("boom\n    at secret.mjs:1");
      child.mcp.transport.send({ jsonrpc: "2.0", id: 1, result: { content: "nonsense" } });
      return never();
    },
  });
  const { call, status } = await connect(t, cloud);
  assertError(await status(), "OUTCOME_UNKNOWN");
  assertError(await call("studio", { action: "list" }), "OUTCOME_UNKNOWN");
  assert.ok(!cloud.logs.join("\n").includes("secret"));
});

test("a call the client cancels is cancelled on the PC", async (t) => {
  const { children, cloud } = await paired(t, { serve: ({ name }) => (name === "view" ? never() : textResult({ did: name })) });
  const { call, status } = await connect(t, cloud);
  const giveUp = new AbortController();
  const running = call("view", { action: "camera" }, { signal: giveUp.signal });
  await until(() => children[0]?.calls.length === 1, "the call");
  giveUp.abort();
  await assert.rejects(running);
  await until(() => children[0].cancelled === 1, "the cancel");
  assert.equal(json(await status()).did, "studio");
  assert.equal(children.length, 1);
});

test("ending the MCP session ends its child, also with a call in flight", async (t) => {
  const { children, cloud } = await paired(t, { serve: never });
  const { client, status } = await connect(t, cloud);
  status().catch(() => {});
  await until(() => children[0]?.calls.length === 1, "the call");
  await client.transport.terminateSession();
  await until(() => children[0].stopped, "the child's end");
  assert.equal(channels(cloud), 0);
});

// ── the results ──

test("studio status names the companion, with a hint only when it is older", async (t) => {
  const cloud = await startCloud(t);
  const device = await pair(cloud, "companion");
  const serve = () => textResult({ ready: true, hint: "Update the plugin." });
  const { call, status } = await connect(t, cloud);
  const old = await startPc(t, cloud, device, { serve, version: "1.2.0" });
  const { hint, ...rest } = json(await status());
  assert.deepEqual(rest, { ready: true, companion: { device: "Home PC", version: "1.2.0" } });
  assert.match(hint, /^Update the plugin\. The companion on the PC \(v1\.2\) is older than this MCP server/);
  assert.equal(json(await call("studio", { action: "list" })).companion, undefined);
  await old.link.stop();
  await startPc(t, cloud, device, { serve, version: "99.0.0" });
  await until(() => cloud.app.companionRelay.online(device.id)?.version === "99.0.0", "the new version");
  assert.deepEqual(json(await status()), { ready: true, hint: "Update the plugin.", companion: { device: "Home PC", version: "99.0.0" } });
});

test("a GIF gets its link; what isn't one is left alone", async (t) => {
  const gif = Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(50, 7)]);
  const image = (bytes, mimeType = "image/gif") => ({ type: "image", data: bytes.toString("base64"), mimeType });
  const large = Buffer.alloc(GIF_MAX_BYTES + 1);
  gif.copy(large);
  const blocks = {
    screenshot: [image(Buffer.from("png"), "image/png"), image(gif)],
    diff: [image(Buffer.from("<script>"))],
    camera: [image(gif, "image/png")],
    select: [image(large)],
  };
  const { cloud } = await paired(t, {
    serve: ({ arguments: { action } }) => ({ content: [...textResult({ gif: { file: "C:\\b.gif" }, n: 1 }).content, ...blocks[action]] }),
  });
  const { call } = await connect(t, cloud);
  const shot = await call("view", { action: "screenshot" });
  const info = json(shot);
  assert.equal(info.n, 1);
  assert.match(info.gif.url, /\/burst\/[A-Za-z0-9_-]{22}\.gif$/);
  assert.deepEqual(shot.content.slice(1), blocks.screenshot);
  assert.deepEqual(Buffer.from(await (await fetch(info.gif.url)).arrayBuffer()), gif);
  for (const action of ["diff", "camera", "select"]) {
    const result = await call("view", { action });
    assert.deepEqual(json(result).gif, { file: "C:\\b.gif" }, action);
    assert.equal(result.content.length, 2);
  }
});

test("the audit has the names of tool and action, and nothing else of the call", async (t) => {
  const { cloud, device } = await paired(t);
  const { call } = await connect(t, cloud);
  await call("explore", { action: "tree", path: "SECRET" });
  await call("explore", { action: "SECRET" });
  await call("SECRET", { action: "tree" });
  await call("script", { action: "sync", path: "SECRET" });
  const row = (type, ok) => ({ user_id: OWNER, device_id: device.id, kind: "command", detail: { type, ok } });
  assert.deepEqual(commands(cloud), [row("explore tree", true), row("explore", false), row("unknown", false), row("script sync", false)]);
});

test("a companion that polls is seen, at most once in 5 minutes", async (t) => {
  const { cloud, device } = await paired(t);
  const seen = async () => (await cloud.store.listDevices(OWNER)).find((d) => d.id === device.id).last_seen_at;
  assert.equal(await seen(), null);
  await cloud.app.sweep();
  const first = await seen();
  assert.ok(first);
  cloud.clock.ahead = 4 * 60_000;
  await until(() => cloud.app.companionRelay.online(device.id), "a poll on the new clock");
  await cloud.app.sweep();
  assert.equal(await seen(), first);
  cloud.clock.ahead = 6 * 60_000;
  await until(() => cloud.app.companionRelay.online(device.id), "a poll on the new clock");
  await cloud.app.sweep();
  assert.ok(await seen() > first);
});

// ── with a relay written by hand ──

/** A session on a relay whose channels answer "initialize"; `onCall(message, channel)` gets the rest. */
function scripted(onCall, { initialize, ...options } = {}) {
  const opened = [];
  const ended = [];
  const relay = {
    online: () => ({ version: "99.0.0" }), // newer than any that a tool needs
    endSession(deviceId, identity) { ended.push({ deviceId, identity, open: opened.filter((c) => !c.closed).length }); },
    open(_deviceId, { session, identity, server }) {
      const channel = {
        session, identity, server, closed: false, got: [],
        async start() {},
        async send(message) {
          channel.got.push(message);
          if (message.method === "initialize" && initialize?.(message, channel)) return;
          if (message.method === "initialize") {
            const result = { protocolVersion: message.params.protocolVersion, capabilities: {}, serverInfo: { name: "x", version: "1" } };
            channel.onmessage({ jsonrpc: "2.0", id: message.id, result });
          } else if (message.method === "tools/call") onCall(message, channel);
        },
        async close() { if (!channel.closed) { channel.closed = true; channel.onclose?.(); } },
      };
      opened.push(channel);
      return channel;
    },
  };
  const server = { getClientVersion: () => undefined, getClientCapabilities: () => undefined };
  const session = createCompanionSession({ relay, deviceId: "pc", deviceName: "Home PC", server, session: "session-1", log: () => {}, saveGif: () => null, ...options });
  return { opened, ended, session };
}
const STATUS = { params: { name: "studio", arguments: { action: "list" } } };
const answerError = (code, message) => ({ id }, channel) => channel.onmessage({ jsonrpc: "2.0", id, error: { code: -32000, message, data: { code } } });

test("a call that gets no answer ends with OUTCOME_UNKNOWN and is cancelled", async () => {
  const { opened, session } = scripted(() => {}, { callTimeoutMs: 30 });
  assertError(await session.callTool(STATUS), "OUTCOME_UNKNOWN");
  assert.equal(opened[0].got.at(-1).method, "notifications/cancelled");
  session.close();
  assert.equal(opened[0].closed, true);
});

test("each code of the link has its text", async () => {
  for (const code of ["NOT_DELIVERED", "OUTCOME_UNKNOWN"]) {
    const { session } = scripted(answerError(code, "other words"));
    assertError(await session.callTool(STATUS), code);
    session.close();
  }
  // The companion is there, only too much waits: "isn't running" would be wrong.
  const { session } = scripted(answerError("COMPANION_OFFLINE", "too many messages are waiting"));
  assertError(await session.callTool(STATUS), "COMPANION_OFFLINE", "too many messages are waiting");
  session.close();
  const odd = scripted(answerError("constructor", "x\n  at y"));
  assertError(await odd.session.callTool(STATUS), "OUTCOME_UNKNOWN");
  odd.session.close();
});

test("a session that closed, or a call given up before, opens nothing", async () => {
  const { opened, session } = scripted(() => {});
  await session.callTool(STATUS, { signal: AbortSignal.abort() });
  session.close();
  assertError(await session.callTool(STATUS), "NOT_DELIVERED");
  assert.equal(opened.length, 0);
});

test("every channel of one session carries its identity, and closing the session ends it once, after its channel", async () => {
  const { opened, ended, session } = scripted(answerError("NOT_DELIVERED", "x"));
  await session.callTool(STATUS);
  await opened[0].close(); // the channel closed (an idle child): the next call opens another
  await session.callTool(STATUS);
  assert.equal(opened.length, 2);
  assert.notEqual(opened[0].session, opened[1].session);
  assert.deepEqual(opened.map((c) => c.identity), ["session-1", "session-1"]);
  session.close();
  session.close();
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(ended, [{ deviceId: "pc", identity: "session-1", open: 0 }]);
});

const BLENDER_LIST = { params: { name: "blender_scene", arguments: { action: "list" } } };

test("an older companion that refuses Blender: COMPANION_OUTDATED, and Studio still works", async () => {
  const refuse = (message, channel) => {
    if (channel.server !== "blender") return false;
    channel.onmessage({ jsonrpc: "2.0", id: message.id, error: { code: -32000, message: "Cloud sessions can't use this server.", data: { code: "SERVER_OFF" } } });
    return true;
  };
  const { opened, session } = scripted(({ id }, channel) => channel.onmessage({ jsonrpc: "2.0", id, result: textResult({ did: "studio" }) }), { initialize: refuse });
  assertError(await session.callTool(BLENDER_LIST), "COMPANION_OUTDATED", BLENDER_TEXT.COMPANION_OUTDATED);
  assert.deepEqual(json(await session.callTool(STATUS)), { did: "studio" });
  assertError(await session.callTool(BLENDER_LIST), "COMPANION_OUTDATED", BLENDER_TEXT.COMPANION_OUTDATED);
  assert.deepEqual(opened.map((c) => c.server), ["blender", "roblox", "blender"], "a refused channel is opened again by the next call");
  session.close();
});

test("each server has its own channel; closing the session closes both, then ends it once", async () => {
  const { opened, ended, session } = scripted(answerError("NOT_DELIVERED", "x"));
  await session.callTool(STATUS);
  await session.callTool(BLENDER_LIST);
  await session.callTool(STATUS);
  await session.callTool(BLENDER_LIST);
  assert.deepEqual(opened.map((c) => c.server), ["roblox", "blender"]);
  assert.deepEqual(opened.map((c) => c.identity), ["session-1", "session-1"]);
  await opened[1].close(); // the Blender child went idle: only Blender's channel is opened again
  await session.callTool(BLENDER_LIST);
  assert.deepEqual(opened.map((c) => c.server), ["roblox", "blender", "blender"]);
  assert.equal(new Set(opened.map((c) => c.session)).size, 3);
  session.close();
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(opened.every((c) => c.closed));
  assert.deepEqual(ended, [{ deviceId: "pc", identity: "session-1", open: 0 }]);
});

test("a companion that refuses what this cloud allows is older: COMPANION_OUTDATED; a refused path stays FILES_OFF", async () => {
  const refusal = { isError: true, ...textResult({ error: "blender_export export works on files on the PC, which cloud sessions can't use yet.", code: "FILES_OFF" }) };
  const { session } = scripted(({ id }, channel) => channel.onmessage({ jsonrpc: "2.0", id, result: refusal }));
  const call = (name, args) => session.callTool({ params: { name, arguments: args } });
  assertError(await call("blender_export", { action: "export", names: ["A"], path: "chest" }), "COMPANION_OUTDATED", BLENDER_TEXT.COMPANION_OUTDATED);
  assertError(await call("asset", { action: "import", file: "chest" }), "COMPANION_OUTDATED", BLENDER_TEXT.COMPANION_OUTDATED);
  assert.equal(json(await call("asset", { action: "import", file: "C:/chest.glb" })).code, "FILES_OFF");
  session.close();
});

test("the shell goes only to a companion that knows it", async (t) => {
  const old = await paired(t, { version: "8.12.1" });
  assert.equal(json(await (await connect(t, old.cloud)).call("shell", { action: "output" })).code, "COMPANION_OUTDATED");
  assert.equal(old.children.length, 0, "no channel: it would be ignored and the caller left waiting");
  const now = await paired(t, { version: "8.13.0" });
  assert.deepEqual(json(await (await connect(t, now.cloud)).call("shell", { action: "output" })), { did: "shell" });
  assert.equal(now.children[0].server, "shell");
});

test("a shell picture reaches the chat, a GIF without a link; an older companion doesn't know the action", async () => {
  const gif = { type: "image", data: Buffer.from("GIF89a").toString("base64"), mimeType: "image/gif" };
  const answer = (result) => scripted(({ id }, channel) => channel.onmessage({ jsonrpc: "2.0", id, result })).session.callTool({ params: { name: "shell", arguments: { action: "picture", path: "C:/a.gif" } } });
  const shown = { content: [...textResult({ path: "C:/a.gif" }).content, gif] };
  assert.deepEqual(await answer(shown), shown);
  assertError(await answer({ isError: true, ...textResult({ error: "This is not a known action.", code: "ACTION_UNKNOWN" }) }), "COMPANION_OUTDATED", BLENDER_TEXT.COMPANION_OUTDATED);
  assert.equal(json(await answer({ isError: true, ...textResult({ error: "off", code: "SHELL_OFF" }) })).code, "SHELL_OFF");
});

test("files and board share one channel, only with a companion that knows them, and pass through as they are", async (t) => {
  const old = await paired(t, { version: "8.22.0" });
  const before = await connect(t, old.cloud);
  for (const [name, args] of [["files", { action: "list" }], ["board", { action: "read", project: "C:/x" }]]) assert.equal(json(await before.call(name, args)).code, "COMPANION_OUTDATED");
  assert.equal(old.children.length, 0);
  const now = await paired(t, { version: "8.23.0" });
  const { call } = await connect(t, now.cloud);
  assert.deepEqual(json(await call("files", { action: "list" })), { did: "files" });
  assert.deepEqual(json(await call("board", { action: "read", project: "C:/x" })), { did: "board" });
  assert.deepEqual(now.children.map((c) => c.server), ["files"]);

  const blob = { type: "resource", resource: { uri: "file:///C:/a.rbxl", mimeType: "application/octet-stream", blob: "AAEC" } };
  const gif = { type: "image", data: Buffer.from("GIF89a").toString("base64"), mimeType: "image/gif" };
  const answer = (result) => scripted(({ id }, channel) => channel.onmessage({ jsonrpc: "2.0", id, result })).session.callTool({ params: { name: "files", arguments: { action: "fetch", path: "C:/a" } } });
  for (const block of [blob, gif]) {
    const shown = { content: [...textResult({ path: "C:/a" }).content, block] };
    assert.deepEqual(await answer(shown), shown);
  }
  assert.equal(json(await answer({ isError: true, ...textResult({ error: "This is not a known action.", code: "ACTION_UNKNOWN" }) })).code, "COMPANION_OUTDATED");
  assert.equal(json(await answer({ isError: true, ...textResult({ error: "outside", code: "OUTSIDE" }) })).code, "OUTSIDE");
});

// ── Studio windows and place files ──

const RBXL = Buffer.concat([Buffer.from("<roblox!\x89\xff\r\n\x1a\n", "latin1"), Buffer.alloc(2000, 7)]);
const put = (url, body) => fetch(url, { method: "PUT", body });

test("the studio tool has the window actions only with a companion", async (t) => {
  const cloud = await startCloud(t);
  await pair(cloud, "studio", "Studio PC");
  const { client } = await connect(t, cloud);
  const now = async () => enumOf((await client.listTools()).tools, "studio");
  assert.ok(!(await now()).some((a) => ["open", "close", "windows", "upload", "pcs"].includes(a)));
  await pair(cloud, "companion");
  assert.deepEqual((await now()).slice(-5), ["open", "close", "windows", "upload", "pcs"]);
});

test("open runs in the companion's own channel, then the session joins that Studio", async (t) => {
  const serve = ({ arguments: a }, child) => textResult(child.server === "windows"
    ? (a.action === "open" ? { ok: true, window: "w1", studio: "studio-9" } : { did: a.action })
    : { ok: true, did: a.action });
  const { children, cloud } = await paired(t, { serve, version: "8.20.0" });
  const { call } = await connect(t, cloud);
  assert.deepEqual(json(await call("studio", { action: "open" })), { ok: true, window: "w1", studio: "studio-9", joined: true });
  assert.deepEqual(children.map((c) => c.server), ["windows", "roblox"]);
  assert.deepEqual(children[1].calls, [{ name: "studio", arguments: { action: "join", studio: "studio-9" } }]);
  assert.deepEqual(json(await call("studio", { action: "windows" })), { did: "windows" });
  assert.deepEqual(json(await call("studio", { action: "close", window: "w1" })), { did: "close" });
  assert.equal(children[1].calls.length, 1);
  assert.deepEqual(commands(cloud).map((row) => row.command ?? row.type ?? row.detail).filter(Boolean).length, 3);
});

test("a chat that still has the older tool list sends place_id and discard as text; the PC gets their types", async (t) => {
  const { children, cloud } = await paired(t, { version: "8.20.0" });
  const { call } = await connect(t, cloud);
  const got = async (args) => {
    await call("studio", args);
    return children.find((c) => c.server === "windows").calls.at(-1).arguments;
  };
  assert.deepEqual(await got({ action: "close", window: "12345678", discard: "true" }), { action: "close", window: "12345678", discard: true });
  assert.deepEqual(await got({ action: "open", place_id: "95206881" }), { action: "open", place_id: 95206881 });
  for (const args of [
    { action: "close", window: "w", discard: "false" }, { action: "close", window: "w", discard: "yes" },
    { action: "close", window: "w", discard: 1 }, { action: "close", window: "w" },
    { action: "open", place_id: "" }, { action: "open", place_id: "1e3" }, { action: "open", file: "7" },
  ]) assert.deepEqual(await got(args), args, "the companion judges the rest");
});

test("an open that failed or still connects joins nothing; a failed join is told", async (t) => {
  let opened = { error: "full", code: "SLOTS_FULL" };
  const serve = (_params, child) => (child.server === "windows" ? { ...textResult(opened), isError: !!opened.error } : { ...textResult({ error: "gone", code: "X" }), isError: true });
  const { children, cloud } = await paired(t, { serve, version: "8.20.0" });
  const { call } = await connect(t, cloud);
  assert.equal(json(await call("studio", { action: "open" })).code, "SLOTS_FULL");
  opened = { ok: true, window: "w", connecting: true };
  assert.deepEqual(json(await call("studio", { action: "open" })), opened);
  assert.equal(children.length, 1);
  opened = { ok: true, window: "w", studio: "s" };
  assert.deepEqual(json(await call("studio", { action: "open" })), { ...opened, joined: false, join_error: "gone" });
});

test("an older companion is told to update instead of waiting", async (t) => {
  const { children, cloud } = await paired(t, { version: "8.19.0" });
  const { call } = await connect(t, cloud);
  assertError(await call("studio", { action: "open" }), "COMPANION_OUTDATED", BLENDER_TEXT.COMPANION_OUTDATED);
  assert.equal(children.length, 0);
});

test("a place file goes up a link once and only its own session's PC gets it", async (t) => {
  const { cloud, device, children } = await paired(t, { version: "8.20.0" });
  const { call } = await connect(t, cloud);
  const link = json(await call("studio", { action: "upload", file: "arena.rbxl" }));
  assert.equal(link.file, "arena");
  assert.ok(link.curl.includes(link.url));
  const sent = await put(link.url, RBXL);
  assert.equal(sent.status, 200);
  const { sha256 } = await sent.json();
  assert.equal(sha256, createHash("sha256").update(RBXL).digest("hex"));
  assert.equal((await put(link.url, RBXL)).status, 404, "once");

  await call("studio", { action: "windows" });
  const { identity } = children[0];
  const get = (token, body) => fetch(`${cloud.base}/companion/place`, { method: "POST", headers: { "x-mcp-token": token, "content-type": "application/json" }, body: JSON.stringify(body) });
  const got = await get(device.token, { session: identity, name: "arena" });
  assert.equal(got.status, 200);
  assert.equal(got.headers.get("x-sha256"), sha256);
  assert.deepEqual(Buffer.from(await got.arrayBuffer()), RBXL);
  assert.equal((await get(device.token, { session: "another", name: "arena" })).status, 404);
  assert.equal((await get("wrong", { session: identity, name: "arena" })).status, 401);
  cloud.clock.ahead += 31 * 60_000;
  assert.equal((await get(device.token, { session: identity, name: "arena" })).status, 404, "kept 30 minutes");
});

test("upload refuses a path, a file that is no place, one too large, and an old link", async (t) => {
  const { cloud } = await paired(t);
  const { call } = await connect(t, cloud);
  const link = async () => json(await call("studio", { action: "upload", file: "a" })).url;
  for (const file of ["C:/a.rbxl", "../a", "", undefined]) assert.equal(json(await call("studio", { action: "upload", file })).code, "BAD_ARGUMENT");
  assert.equal((await put(await link(), "MZ")).status, 400);
  assert.equal((await put(await link(), "<roblox version=\"4\"></roblox>")).status, 200);
  assert.equal((await put(await link(), Buffer.alloc(50 * 1024 * 1024 + 1))).status, 413);
  const old = await link();
  cloud.clock.ahead += 11 * 60_000;
  assert.equal((await put(old, RBXL)).status, 404);
  assert.equal((await fetch(await link())).status, 404, "GET");
});

test("a stalled upload gives way: another waits, then goes through", async (t) => {
  const { cloud } = await paired(t, undefined, { uploadIdleMs: 300 });
  const { call } = await connect(t, cloud);
  const link = async () => json(await call("studio", { action: "upload", file: "a" })).url;
  const stalled = http.request(await link(), { method: "PUT", headers: { "transfer-encoding": "chunked" } });
  const status = new Promise((resolve) => stalled.on("response", (res) => { res.resume(); resolve(res.statusCode); }));
  stalled.on("error", () => {});
  t.after(() => stalled.destroy());
  stalled.write(RBXL);
  await sleep(100);
  const waiting = await link();
  assert.equal((await put(waiting, RBXL)).status, 503);
  assert.equal(await status, 408);
  assert.equal((await put(waiting, RBXL)).status, 200, "a refused try keeps the link");
});
