// server.mjs in broker mode end to end: the real server.mjs, an MCP client on
// its stdio, and a fake broker on its port (STEP B connect). Covers what only
// server.mjs does with broker results: studio status asks plugin_info only of
// an idle Studio (F5), a composite call's intermediate broker_notice lines
// reach its result (F7), and closing stdin deregisters before exit (F6).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { freePort } from "../helpers/free-port.mjs";

const APPDATA_DIR = mkdtempSync(join(tmpdir(), "gaxia-rbx-tools-srv-broker-"));
const SERVER_PATH = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "server.mjs");

let child;
let broker;
let PORT;
const seen = []; // [{ method, url, body }] the fake broker received
const state = {
  status: { pluginConnected: true, msSinceLastPoll: 10, queued: 0, inFlight: 0, ready: true, paired: true, play: null },
  submit: () => ({ ok: true }),
};

function fakeBroker() {
  return http.createServer((rq, rs) => {
    let data = "";
    rq.on("data", (c) => (data += c));
    rq.on("end", () => {
      const body = data ? JSON.parse(data) : null;
      seen.push({ method: rq.method, url: rq.url, body });
      rs.setHeader("content-type", "application/json");
      const send = (j) => rs.end(JSON.stringify(j));
      const url = rq.url;
      if (url === "/health") return send({ ok: true, role: "broker", proto: 1, brokerId: "fb-srv", features: ["shared-studio"] });
      if (url === "/fe/register") return send({ ok: true, session_token: "st", brokerId: "fb-srv", label: body.label, tag: "a1b2c3" });
      if (url === "/fe/heartbeat") return send({ ok: true, brokerId: "fb-srv", notices: [] });
      if (url === "/fe/deregister") return send({ ok: true });
      if (/^\/session\/[^/]+\/status$/.test(url)) return send(state.status);
      if (url === "/session/resolve-target") return send({ ok: true, studioId: "S1", via: "pair" });
      if (url === "/session/submit") return send(state.submit(body));
      return send({ ok: true });
    });
  });
}

const pending = new Map();
let nextId = 1;
function rpc(method, params) {
  const id = nextId++;
  const out = new Promise((resolve) => pending.set(id, resolve));
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  return out;
}
async function callTool(name, args) {
  const r = await rpc("tools/call", { name, arguments: args });
  assert.ok(r.result, JSON.stringify(r.error));
  return JSON.parse(r.result.content[0].text);
}
const submits = (type) => seen.filter((s) => s.url === "/session/submit" && (!type || s.body.type === type));

before(async () => {
  PORT = await freePort();
  broker = fakeBroker();
  await new Promise((r) => broker.listen(PORT, "127.0.0.1", r));
  const env = { ...process.env, ROBLOX_MCP_MODE: "broker", ROBLOX_MCP_ALLOW_TOKENLESS: "1", LOCALAPPDATA: APPDATA_DIR, ROBLOX_OPEN_CLOUD_API_KEY: "", ROBLOX_MCP_PORT: String(PORT) };
  for (const k of ["ROBLOX_MCP_TOKEN", "ROBLOX_MCP_TARGET", "ROBLOX_MCP_TOOLSETS", "ROBLOX_MCP_SESSION_NAME"]) delete env[k];
  child = spawn(process.execPath, [SERVER_PATH], { env, stdio: ["pipe", "pipe", "pipe"] });
  child.stderr.resume();
  let out = "";
  child.stdout.on("data", (c) => {
    out += c;
    let nl;
    while ((nl = out.indexOf("\n")) >= 0) {
      const line = out.slice(0, nl);
      out = out.slice(nl + 1);
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (msg.id !== undefined && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    }
  });
  const init = await rpc("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "srv-broker-test", version: "0" } });
  assert.ok(init.result, JSON.stringify(init.error));
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
});

after(() => {
  if (child && child.exitCode === null) child.kill();
  broker.closeAllConnections();
  broker.close();
  rmSync(APPDATA_DIR, { recursive: true, force: true });
});

test("F5: studio status asks plugin_info only of an idle Studio; a busy one gets a note", async () => {
  state.submit = (b) => (b.type === "plugin_info" ? { version: "0.0.0-test" } : { ok: true });
  state.status = { ...state.status, ready: false, queued: 2, inFlight: 1 };
  const before = submits("plugin_info").length;
  const busy = await callTool("studio", { action: "status" });
  assert.equal(submits("plugin_info").length, before, "plugin_info is not queued behind the running command");
  assert.equal(busy.plugin, undefined);
  assert.match(busy.note, /busy \(2 queued, 1 running\)/);

  state.status = { ...state.status, ready: true, queued: 0, inFlight: 0 };
  const idle = await callTool("studio", { action: "status" });
  assert.equal(submits("plugin_info").length, before + 1);
  assert.equal(idle.plugin.version, "0.0.0-test");
});

test("F7: broker_notice lines of every plugin result of a composite call reach its result", async () => {
  state.submit = (b) => {
    if (b.type !== "asset_collect") return { ok: true };
    return b.payload.cursor
      ? { scripts_only: true, nodes: [], total: 0, broker_notice: ["Other #ffffff: set Workspace.B"] }
      : { scripts_only: true, nodes: [], total: 0, cursor: "c2", mark: "m2", broker_notice: ["Other #ffffff: set Workspace.A"] };
  };
  const before = submits("asset_collect").length;
  const r = await callTool("script", { action: "lint" });
  assert.equal(submits("asset_collect").length, before + 2, "two pages were read");
  assert.deepEqual(r.broker_notice, ["Other #ffffff: set Workspace.A", "Other #ffffff: set Workspace.B"]);
});

test("G7: studio status skips plugin_info only during a `run` test, not a started one (or a lingering flag)", async () => {
  state.submit = (b) => (b.type === "plugin_info" ? { version: "0.0.0-test" } : { ok: true });
  state.status = { ...state.status, ready: true, queued: 0, inFlight: 0, play: { held_by: null, kind: "start", since: 1, running_ms: 900_000 } };
  const before = submits("plugin_info").length;
  const started = await callTool("studio", { action: "status" });
  assert.equal(submits("plugin_info").length, before + 1, "a started test does not block the command loop");
  assert.equal(started.plugin.version, "0.0.0-test");

  state.status = { ...state.status, play: { held_by: { label: "a · Otter", tag: "a1b2c3" }, kind: "run", since: 1, running_ms: 5_000 } };
  const run = await callTool("studio", { action: "status" });
  assert.equal(submits("plugin_info").length, before + 1, "a run test blocks it: not asked");
  assert.equal(run.plugin, undefined);
  assert.match(run.note, /A play test is running/);
  state.status = { ...state.status, play: null };
});

test("G10: studio status shows the owner the broker names, also to a member", async () => {
  state.status = { ...state.status, origin: "joined", you: { label: "b · Lynx", tag: "b2c3d4", role: "member" }, owner: { label: "a · Otter", tag: "a1b2c3" } };
  const s = await callTool("studio", { action: "status" });
  assert.deepEqual(s.owner, { label: "a · Otter", tag: "a1b2c3" });
  assert.equal(s.you.role, "member");
});

test("F6: closing stdin deregisters from the broker before the process exits", async () => {
  const exited = new Promise((r) => child.once("exit", r));
  child.stdin.end();
  await exited;
  assert.ok(seen.some((s) => s.url === "/fe/deregister"), "the session left the broker");
});
