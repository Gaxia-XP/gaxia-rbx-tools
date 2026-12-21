// Installing the companion (companion/install.mjs) for a Windows user whose name has Thai
// letters and a space. Every side effect is injected or kept in a temporary folder: the
// registry (an in-memory entry), the pipe, starting the program, the dependency install,
// the clock and the home folder. Never the real Run key, %USERPROFILE%, 8765/8766 or the
// real pipe.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { exportedValue, install, installPlan, runEntry, uninstall } from "../../companion/install.mjs";
import { askPipe, isEntry, VERSION } from "../../companion/main.mjs";
import { startChild } from "../../companion/child.mjs";

const SOURCE = fileURLToPath(new URL("../..", import.meta.url));
const THAI_HOME = "C:\\Users\\สมชาย ใจดี";
const NODE = "C:\\Program Files\\nodejs\\node.exe";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), "companion-install-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return dir;
}

/** A sign-in entry in memory. */
function fakeEntry(value = null) {
  const entry = { value, writes: [], get: () => entry.value, set: (v) => { entry.value = v; entry.writes.push(v); }, remove: () => { entry.value = null; entry.writes.push(null); } };
  return entry;
}

/** A clock that moves only when the installer sleeps. */
function fakeClock() {
  let t = 0;
  return { now: () => t, sleep: async (ms) => { t += ms; } };
}

/** The pipe of a copy that starts answering `status` once started() is called. */
function fakePipe({ running = null } = {}) {
  let answering = running;
  const seen = [];
  return {
    seen,
    started(version = VERSION) { answering = { state: "unpaired", version }; },
    ask: async (line) => {
      seen.push(line);
      if (!answering) return null;
      if (line === "stop") { answering = null; return "ok"; }
      return JSON.stringify(answering);
    },
  };
}

/** Dependencies: a link to this checkout's server/node_modules, not an npm install. */
function linkModules(target) {
  symlinkSync(join(SOURCE, "server", "node_modules"), join(target, "server", "node_modules"), "junction");
}

test("installPlan: a Thai home with a space, both paths quoted, without server/cloud and server/test", () => {
  const plan = installPlan({ source: SOURCE, home: THAI_HOME, node: NODE, version: "8.3.0" });
  assert.equal(plan.target, join(THAI_HOME, ".gaxia-rbx-tools", "8.3.0"));
  const main = join(plan.target, "companion", "main.mjs");
  assert.equal(plan.runValue, `conhost.exe --headless "${NODE}" "${main}"`);
  if (process.platform === "win32") {
    assert.equal(plan.runValue, 'conhost.exe --headless "C:\\Program Files\\nodejs\\node.exe" "C:\\Users\\สมชาย ใจดี\\.gaxia-rbx-tools\\8.3.0\\companion\\main.mjs"');
  }
  for (const left of ["cloud", "test", "node_modules"]) assert.ok(!plan.copy.includes(join("server", left)), `server/${left} is left out`);
  for (const kept of [join("server", "server.mjs"), join("server", "lib"), join("server", "package.json"), "blender", "companion", "luau-lsp", "launch.mjs"]) {
    assert.ok(plan.copy.includes(kept), `${kept} is copied`);
  }
});

test("install into a Thai home: the copy's child server starts and answers initialize; status hints at an older companion", async (t) => {
  const home = join(tempDir(t), "สมชาย ใจดี");
  const older = join(home, ".gaxia-rbx-tools", "0.0.1");
  mkdirSync(older, { recursive: true });
  const entry = fakeEntry();
  const pipe = fakePipe();
  const clock = fakeClock();
  const starts = [];
  await install({
    source: SOURCE, home, node: NODE, version: VERSION, entry, ask: pipe.ask, ...clock, log: () => {},
    install: (target) => linkModules(target),
    start: (copy) => { starts.push(copy); pipe.started(); },
  });
  const plan = installPlan({ source: SOURCE, home, node: NODE, version: VERSION });
  assert.equal(entry.value, plan.runValue);
  assert.deepEqual(starts, [{ node: NODE, target: plan.target }]);
  assert.ok(!existsSync(older), "the older version's folder is removed once the new copy answers");
  assert.ok(existsSync(join(plan.target, "companion", "main.mjs")));
  assert.ok(!existsSync(join(plan.target, "server", "cloud")));
  assert.ok(!existsSync(join(plan.target, "server", "test")));

  // A broker that says the companion on this PC is an older one.
  const broker = http.createServer((rq, rs) => {
    let data = "";
    rq.on("data", (c) => (data += c));
    rq.on("end", () => {
      const body = data ? JSON.parse(data) : null;
      const send = (j) => rs.setHeader("content-type", "application/json").end(JSON.stringify(j));
      if (rq.url === "/health") return send({ ok: true, role: "broker", proto: 1, brokerId: "fb-install", features: ["shared-studio"] });
      if (rq.url === "/fe/register") return send({ ok: true, session_token: "st", brokerId: "fb-install", label: body.label, tag: "a1b2c3" });
      if (rq.url === "/fe/heartbeat") return send({ ok: true, brokerId: "fb-install", notices: [] });
      if (/^\/session\/[^/]+\/status$/.test(rq.url)) return send({ pluginConnected: false, ready: false, queued: 0, inFlight: 0, play: null });
      if (rq.url === "/studio/companion") return send({ ok: true, running: true, state: "paired", device: "PC", version: "0.1.0" });
      return send({ ok: true });
    });
  });
  await new Promise((r) => broker.listen(0, "127.0.0.1", r));
  t.after(() => { broker.closeAllConnections(); broker.close(); });

  const answers = new Map();
  const exits = [];
  const child = startChild({
    server: "roblox", session: randomUUID(), client: "install-test",
    script: join(plan.target, "server", "server.mjs"),
    env: { LOCALAPPDATA: join(home, "AppData", "Local"), USERPROFILE: home, ROBLOX_MCP_PORT: String(broker.address().port), ROBLOX_MCP_TOKEN: "install-test-token" },
    onMessage: (m) => answers.set(m.id, m),
    onExit: (e) => exits.push(e),
  });
  t.after(() => child.stop());
  const answer = async (id) => {
    for (let waited = 0; !answers.has(id); waited += 50) {
      if (exits.length) assert.fail(`the child server ended: ${exits[0].stderr}`);
      if (waited > 30_000) assert.fail(`no answer to ${id}`);
      await sleep(50);
    }
    return answers.get(id);
  };
  child.send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "install-test", version: "0" } } });
  const init = await answer(1);
  assert.ok(init.result?.serverInfo, JSON.stringify(init.error));
  child.send({ jsonrpc: "2.0", method: "notifications/initialized" });
  child.send({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "studio", arguments: { action: "status" } } });
  const status = JSON.parse((await answer(2)).result.content[0].text);
  assert.match(status.hint, /companion on the PC \(v0\.1\) is older than this MCP server/);
  await child.stop();
});

test("a start that doesn't answer within 15 s puts the old sign-in entry back and fails saying so", async (t) => {
  const home = tempDir(t);
  const older = join(home, ".gaxia-rbx-tools", "0.0.1");
  mkdirSync(older, { recursive: true });
  for (const old of ['conhost.exe --headless "C:\\node.exe" "C:\\Users\\สมชาย ใจดี\\.gaxia-rbx-tools\\0.0.1\\companion\\main.mjs"', null]) {
    const entry = fakeEntry(old);
    const clock = fakeClock();
    const plan = installPlan({ source: SOURCE, home, node: NODE, version: VERSION });
    await assert.rejects(
      install({ source: SOURCE, home, node: NODE, version: VERSION, entry, ask: fakePipe().ask, ...clock, log: () => {}, install: () => {}, start: () => {} }),
      /didn't answer within 15 s, so the start-at-sign-in entry is back as it was/,
    );
    assert.deepEqual(entry.writes, [plan.runValue, old], "set, then put back (or removed when there was none)");
    assert.equal(entry.value, old);
    assert.ok(clock.now() >= 15_000 && clock.now() < 16_000, `gave up after 15 s (${clock.now()} ms)`);
    assert.ok(existsSync(older), "the older version stays when the new one didn't start");
  }
});

test("a copy of another version that still answers doesn't count as started", async (t) => {
  const home = tempDir(t);
  const entry = fakeEntry("OLD");
  const pipe = fakePipe();
  await assert.rejects(install({
    source: SOURCE, home, node: NODE, version: VERSION, entry, ask: pipe.ask, ...fakeClock(), log: () => {}, install: () => {},
    start: () => pipe.started("0.0.1"),
  }), /didn't answer within 15 s/);
  assert.equal(entry.value, "OLD");
});

test("install stops the running copy before the entry changes; the same version again stops it before copying", async (t) => {
  const home = tempDir(t);
  const order = [];
  const pipe = fakePipe({ running: { state: "paired", version: "0.0.1" } });
  const ask = async (line) => { if (line === "stop") order.push("stop"); return pipe.ask(line); };
  const entry = fakeEntry();
  const set = entry.set;
  entry.set = (v) => { order.push("entry"); set(v); };
  const run = () => install({
    source: SOURCE, home, node: NODE, version: VERSION, entry, ask, ...fakeClock(), log: () => {},
    install: () => order.push("deps"), start: () => pipe.started(),
  });
  await run();
  assert.deepEqual(order, ["deps", "stop", "entry"]);
  order.length = 0;
  await run();
  assert.deepEqual(order, ["stop", "deps", "entry"]);
});

test("uninstall stops the copy, unpairs, removes the entry and the folders", async (t) => {
  const home = tempDir(t);
  mkdirSync(join(home, ".gaxia-rbx-tools", VERSION), { recursive: true });
  writeFileSync(join(home, "keep.txt"), "not ours");
  const pipe = fakePipe({ running: { state: "paired", version: VERSION } });
  const entry = fakeEntry("value");
  let unpaired = 0;
  await uninstall({ home, entry, ask: pipe.ask, ...fakeClock(), log: () => {}, unpair: async () => { unpaired++; return true; } });
  assert.equal(unpaired, 1);
  assert.equal(entry.value, null);
  assert.ok(!existsSync(join(home, ".gaxia-rbx-tools")));
  assert.ok(existsSync(join(home, "keep.txt")));
  assert.ok(pipe.seen.includes("stop"));
});

test("runEntry: reg.exe arguments; the value is read from `reg export` (UTF-16) without losing Thai letters", () => {
  const value = 'conhost.exe --headless "C:\\Program Files\\nodejs\\node.exe" "C:\\Users\\สมชาย ใจดี\\.gaxia-rbx-tools\\8.3.0\\companion\\main.mjs"';
  const escaped = value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const calls = [];
  let exported = `Windows Registry Editor Version 5.00\r\n\r\n[HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run]\r\n"Other"="x.exe"\r\n"GaxiaRbxCompanion"="${escaped}"\r\n`;
  const entry = runEntry((args) => {
    calls.push(args);
    if (args[0] === "export") writeFileSync(args[2], Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(exported, "utf16le")]));
    if (args[0] === "delete") throw new Error("ERROR: The system was unable to find the specified registry key or value.");
  });
  assert.equal(entry.get(), value);
  assert.deepEqual(calls[0].slice(0, 2), ["export", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run"]);
  assert.ok(!existsSync(calls[0][2]), "the export file is removed");
  entry.set(value);
  assert.deepEqual(calls.at(-1), ["add", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "/v", "GaxiaRbxCompanion", "/t", "REG_SZ", "/d", value, "/f"]);
  entry.remove(); // none to remove: no error
  assert.deepEqual(calls.at(-1), ["delete", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "/v", "GaxiaRbxCompanion", "/f"]);
  exported = exported.replace(/"GaxiaRbxCompanion".*\r\n/, "");
  assert.equal(entry.get(), null);
  exported += '"GaxiaRbxCompanion"=hex(2):43,00\r\n';
  assert.throws(() => entry.get(), /isn't text/);
  assert.equal(exportedValue('"A"="1"\r\n"AB"="2"', "AB"), "2");
});

test("isEntry: the same file through a link, another case or an 8.3 short path; not another file", (t) => {
  const dir = join(tempDir(t), "สมชาย ใจดี long folder");
  mkdirSync(dir);
  const file = join(dir, "main entry.mjs");
  writeFileSync(file, "");
  writeFileSync(join(dir, "other.mjs"), "");
  const url = pathToFileURL(file).href;
  const link = join(dir, "..", "link");
  symlinkSync(dir, link, "junction");
  assert.equal(isEntry(file, url), true);
  assert.equal(isEntry(join(link, "main entry.mjs"), url), true, "through a link");
  assert.equal(isEntry(join(dir, "other.mjs"), url), false);
  assert.equal(isEntry(join(dir, "missing.mjs"), url), false);
  assert.equal(isEntry(undefined, url), false);
  if (process.platform !== "win32") return;
  assert.equal(isEntry(file.toUpperCase(), url), true, "another case");
  // The path goes in and out ASCII-safe: the console code page would lose the Thai letters.
  const shortOf = (path) => Buffer.from(execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
    "[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((New-Object -ComObject Scripting.FileSystemObject).GetFile($env:SHORT_OF).ShortPath))"],
  { encoding: "utf8", env: { ...process.env, SHORT_OF: path } }).trim(), "base64").toString("utf8");
  // New files may get no 8.3 name (a drive setting): node.exe, in Program Files, usually has one.
  const long = [file, process.execPath].find((path) => shortOf(path).toLowerCase() !== path.toLowerCase());
  if (!long) return t.diagnostic("8.3 names are off on this drive: the short path isn't tested");
  assert.equal(isEntry(shortOf(long), pathToFileURL(long).href), true, `through the short path ${shortOf(long)}`);
});

test("askPipe: the first line of the answer, or null when nobody answers", async (t) => {
  const pipeName = process.platform === "win32"
    ? `\\\\.\\pipe\\gaxia-companion-install-test-${randomUUID()}`
    : join(tmpdir(), `gaxia-companion-install-test-${randomUUID()}.sock`);
  assert.equal(await askPipe(pipeName, "status"), null);
  const server = net.createServer((socket) => socket.on("data", (d) => socket.write(`${String(d).trim()}-answer\nmore\n`)));
  await new Promise((r) => server.listen(pipeName, r));
  t.after(() => server.close());
  assert.equal(await askPipe(pipeName, "status"), "status-answer");
  const silent = net.createServer(() => {});
  const silentName = `${pipeName}-silent`;
  await new Promise((r) => silent.listen(silentName, r));
  t.after(() => { silent.close(); });
  assert.equal(await askPipe(silentName, "status", 200), null, "a copy that doesn't answer in time");
});

test("main.mjs and install.mjs start on isEntry", () => {
  // Starting main.mjs here would take the real pipe: the guard is checked in the source.
  for (const file of ["main.mjs", "install.mjs"]) {
    const source = readFileSync(join(SOURCE, "companion", file), "utf8");
    assert.match(source, /^if \(isEntry\(process\.argv\[1\], import\.meta\.url\)\) \{$/m, file);
  }
});
