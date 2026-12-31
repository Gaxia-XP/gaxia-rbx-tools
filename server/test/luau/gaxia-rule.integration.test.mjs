// The library rule end to end (lib/luau/gaxia-rule.mjs): the real server.mjs, an MCP
// client on its stdio, and a fake Studio plugin that keeps a small place: a game whose
// first scripts are written the way a session does that follows a plan without Gaxia.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { freePort } from "../helpers/free-port.mjs";

const APPDATA_DIR = mkdtempSync(join(tmpdir(), "gaxia-rbx-tools-gaxia-rule-"));
const SERVER_PATH = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "server.mjs");

let child;
let PORT;
let stopped = false;
const pending = new Map(); // JSON-RPC id -> resolve
const answers = []; // [{type, payload}] the fake plugin received
let answer = () => ({}); // the fake plugin's result for a command

function request(path, { method = "GET", body } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, method, path, agent: false, headers: { Host: `127.0.0.1:${PORT}` } }, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => resolve(data));
    });
    r.on("error", reject);
    if (body !== undefined) r.write(body);
    r.end();
  });
}

// The fake plugin: long-polls for a command, answers it, polls again.
async function pluginLoop() {
  while (!stopped) {
    let cmd;
    try {
      cmd = JSON.parse(await request("/poll"));
    } catch {
      if (stopped) return;
      continue;
    }
    if (!cmd || !cmd.id) continue;
    answers.push({ type: cmd.type, payload: cmd.payload });
    await request(`/result/${cmd.id}`, { method: "POST", body: JSON.stringify(answer(cmd.type, cmd.payload)) });
  }
}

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

before(async () => {
  PORT = await freePort();
  child = spawn(process.execPath, [SERVER_PATH], {
    env: { ...process.env, ROBLOX_MCP_MODE: "inline", ROBLOX_MCP_ALLOW_TOKENLESS: "1", LOCALAPPDATA: APPDATA_DIR, ROBLOX_OPEN_CLOUD_API_KEY: "", ROBLOX_MCP_PORT: String(PORT) },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let out = "";
  child.stdout.on("data", (c) => {
    out += c;
    let nl;
    while ((nl = out.indexOf("\n")) >= 0) {
      const line = out.slice(0, nl);
      out = out.slice(nl + 1);
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      if (msg.id !== undefined && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    }
  });
  await new Promise((resolve, reject) => {
    let buf = "";
    const onErr = (c) => {
      buf += c;
      if (buf.includes(`bridge on 127.0.0.1:${PORT}`)) {
        child.stderr.off("data", onErr);
        resolve();
      }
    };
    child.stderr.on("data", onErr);
    child.once("exit", (code) => reject(new Error(`child exited early: ${code}\n${buf}`)));
    setTimeout(() => reject(new Error(`server did not start in time\n${buf}`)), 8000);
  });
  const init = await rpc("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "gaxia-rule-test", version: "0" } });
  assert.ok(init.result, JSON.stringify(init.error));
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
  pluginLoop();
});

after(() => {
  stopped = true;
  if (child && !child.killed) child.kill();
  rmSync(APPDATA_DIR, { recursive: true, force: true });
});

// The fake place: scripts by path, Gaxia or not, and the skip record.
const SKIP = "ServerStorage.__NoGaxiaPackages";
let place;
const newPlace = () => { place = { scripts: new Map(), gaxia: false, skip: null }; answers.length = 0; };
const pathOfItem = (i) => i.path ?? `${i.parent ?? "ServerScriptService"}.${i.name}`;
answer = (type, payload) => {
  switch (type) {
    case "gaxia_status": return { ok: true, installed: place.gaxia, roots: {} };
    case "gaxia_install": place.gaxia = true; return { ok: true, status: "installed", installed: [] };
    case "inspect": return { items: payload.paths.map((path) => {
      if (path === SKIP && place.skip !== null) return { path, class: "StringValue", props: { Value: place.skip } };
      return place.scripts.has(path) ? { path, class: "ModuleScript" } : { path, exists: false };
    }) };
    case "instance_create": place.skip = payload.items[0].properties.Value; return { created: [SKIP], count: 1 };
    case "instance_delete": place.skip = null; return { deleted: 1 };
    case "script_write":
      for (const i of payload.items) place.scripts.set(pathOfItem(i), i.source);
      return { written: payload.items.map((i) => ({ path: pathOfItem(i), lines: 1, hash: "0a1b2c3d", created: true })) };
    case "script_edit": return { path: payload.path, hash: "0a1b2c3e" };
    case "script_edit_preview": return { ok: true, dry_run: true, path: payload.path, class: "Script", source: "return 2", base: "return 1", base_hash: "0a1b2c3d" };
    case "asset_collect": return { ok: true, root: "Workspace", scripts_only: true, nodes: [], total: 0, cursor: null };
    default: return {};
  }
};
const systems = ["RoundManager", "BuildService", "DataService"].map((name) => ({ parent: "ServerScriptService.Systems", name, type: "ModuleScript", source: "--!strict\nreturn {}\n" }));

test("a plan without Gaxia: the first scripts are refused, and go in once Gaxia is there", async () => {
  newPlace();
  const refused = await callTool("script", { action: "write", items: systems });
  assert.equal(refused.code, "GAXIA_MISSING");
  assert.equal(refused.new_scripts.length, 3);
  assert.equal(place.scripts.size, 0, "nothing reached the place");
  assert.equal((await callTool("script", { action: "install_gaxia" })).status, "installed");
  const r = await callTool("script", { action: "write", items: systems });
  assert.equal(r.written.length, 3);
  assert.equal(r.gaxia, undefined);
  assert.equal(place.scripts.size, 3);
});

test("the user says no Gaxia: the reason is kept in the place, and the write shows it", async () => {
  newPlace();
  await callTool("script", { action: "install_gaxia", skip: "the user: not in this game" }); // also forgets the last test's place
  assert.match(place.skip, /^the user: not in this game \(\d{4}-\d\d-\d\d\)$/);
  const r = await callTool("script", { action: "write", items: systems });
  assert.equal(r.written.length, 3);
  assert.equal(r.gaxia.code, "GAXIA_SKIPPED");
  assert.equal(r.gaxia.reason, place.skip);
  await callTool("script", { action: "install_gaxia" });
  assert.equal(place.skip, null, "an install takes the record away");
});

test("script lint says it when the place has no Gaxia, and nothing once it does", async () => {
  newPlace();
  const r = await callTool("script", { action: "lint" });
  assert.equal(r.gaxia?.code, "GAXIA_MISSING", JSON.stringify(r).slice(0, 300));
  place.gaxia = true;
  assert.equal((await callTool("script", { action: "lint" })).gaxia, undefined);
});

test("a script that is already there can be edited, and the result says that Gaxia is missing", async () => {
  newPlace();
  await callTool("script", { action: "install_gaxia" }); // forgets the last test's place
  newPlace();
  place.scripts.set("ServerScriptService.Old", "return 1");
  const r = await callTool("script", { action: "edit", path: "ServerScriptService.Old", edits: [{ find: "1", replace: "2" }] });
  assert.equal(r.error, undefined);
  assert.equal(r.gaxia.code, "GAXIA_MISSING");
});
