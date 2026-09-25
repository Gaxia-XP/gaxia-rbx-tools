import { test } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { TOOLS } from "../tools.mjs";
import { TOOLSETS, PRESETS, ALWAYS_ON, selectTools } from "../lib/toolsets.mjs";

const names = (r) => r.tools.map((t) => t.name).sort();

test("every tool belongs to exactly one toolset, and every toolset entry is a real tool", () => {
  const all = Object.values(TOOLSETS).flat();
  assert.equal(new Set(all).size, all.length, "a tool is listed in two toolsets");
  assert.deepEqual([...all].sort(), TOOLS.map((t) => t.name).sort());
});

test("presets only reference real toolsets and always include studio", () => {
  for (const [preset, sets] of Object.entries(PRESETS)) {
    for (const s of sets) assert.ok(TOOLSETS[s], `${preset} -> ${s}`);
    assert.ok(sets.includes(ALWAYS_ON), `${preset} should include ${ALWAYS_ON}`);
  }
});

test("unset, empty, and 'all' expose every tool", () => {
  for (const spec of [undefined, "", "  ", "all", " ALL ", "core,all"]) {
    const r = selectTools(TOOLS, spec);
    assert.equal(r.tools.length, TOOLS.length, `spec=${JSON.stringify(spec)}`);
    assert.deepEqual(r.unknown, []);
  }
});

test("core preset covers inspect, edit, script, view, playtest", () => {
  assert.deepEqual(names(selectTools(TOOLS, "core")), ["explore", "instance", "playtest", "script", "studio", "view"]);
});

test("a single toolset always brings studio along", () => {
  assert.deepEqual(names(selectTools(TOOLS, "playtest")), ["playtest", "studio"]);
});

test("presets and tools combine; case and whitespace are ignored", () => {
  const r = selectTools(TOOLS, " World , DESIGN ");
  assert.deepEqual(names(r), [...PRESETS.world, "design"].sort());
});

test("unknown names are reported and the rest still applies", () => {
  const r = selectTools(TOOLS, "script,nope,also_nope");
  assert.deepEqual(r.unknown, ["nope", "also_nope"]);
  assert.deepEqual(names(r), ["script", "studio"]);
});

// ── end to end: the real server over stdio ────────────────────────────────
const SERVER_PATH = join(dirname(fileURLToPath(import.meta.url)), "..", "server.mjs");

function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

test("server lists only the selected tools and refuses hidden ones", async () => {
  const appData = mkdtempSync(join(tmpdir(), "roblox-mcp-toolsets-"));
  const port = await getFreePort();
  const child = spawn(process.execPath, [SERVER_PATH], {
    env: {
      ...process.env,
      ROBLOX_MCP_MODE: "inline",
      ROBLOX_MCP_ALLOW_TOKENLESS: "1",
      LOCALAPPDATA: appData,
      ROBLOX_MCP_PORT: String(port),
      ROBLOX_MCP_TOOLSETS: "core,bogus",
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  try {
    let stderr = "";
    child.stderr.on("data", (c) => (stderr += c));
    const responses = new Map();
    let buf = "";
    child.stdout.on("data", (c) => {
      buf += c;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line) {
          const msg = JSON.parse(line);
          if (msg.id !== undefined) responses.set(msg.id, msg);
        }
      }
    });
    const send = (m) => child.stdin.write(JSON.stringify(m) + "\n");
    const waitFor = (id) =>
      new Promise((resolve, reject) => {
        const started = Date.now();
        const tick = () => {
          if (responses.has(id)) return resolve(responses.get(id));
          if (Date.now() - started > 10_000) return reject(new Error(`no response ${id}\n${stderr}`));
          setTimeout(tick, 20);
        };
        tick();
      });

    send({ jsonrpc: "2.0", id: 1, method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } });
    await waitFor(1);
    send({ jsonrpc: "2.0", method: "notifications/initialized" });

    send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    const list = await waitFor(2);
    assert.deepEqual(list.result.tools.map((t) => t.name).sort(), ["explore", "instance", "playtest", "script", "studio", "view"]);

    send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "design", arguments: { action: "list" } } });
    const call = await waitFor(3);
    assert.equal(call.result.isError, true);
    assert.match(call.result.content[0].text, /tool not enabled: design/);

    // A call with a missing parameter is refused before anything reaches Studio.
    send({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "explore", arguments: { action: "inspect" } } });
    const bad = await waitFor(4);
    assert.equal(bad.result.isError, true);
    assert.match(bad.result.content[0].text, /explore inspect: missing `paths`/);

    // An unknown action is refused with the list of valid ones.
    send({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "explore", arguments: { action: "bogus" } } });
    const unknown = await waitFor(5);
    assert.match(unknown.result.content[0].text, /unknown action `bogus` \(overview, tree, inspect/);

    assert.match(stderr, /ignoring unknown name\(s\): bogus/);
  } finally {
    child.kill();
    rmSync(appData, { recursive: true, force: true });
  }
});
