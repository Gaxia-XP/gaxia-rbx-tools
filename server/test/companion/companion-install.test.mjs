// Installing the companion (companion/install.mjs) for a Windows user whose name has Thai
// letters and a space. Every side effect is injected or kept in a temporary folder: the
// registry (an in-memory entry), the pipe, starting the program, the dependency install,
// the clock and the home folder. Never the real Run key, %USERPROFILE%, 8765/8766 or the
// real pipe.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DEPENDENCY_ENTRIES, exportedValue, install, installPlan, killCopy, parseRunValue, runEntry, startCopy, uninstall } from "../../../companion/install.mjs";
import { askPipe, isEntry, VERSION } from "../../../companion/main.mjs";
import { startChild } from "../../../companion/child.mjs";

const SOURCE = fileURLToPath(new URL("../../..", import.meta.url));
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
  for (const kept of [join("server", "server.mjs"), join("server", "lib"), join("server", "package.json"), join("blender", "server.mjs"), "companion", "luau-lsp", "launch.mjs"]) {
    assert.ok(plan.copy.includes(kept), `${kept} is copied`);
  }
});

test("installPlan copies blender/ without what the server's copy leaves out, so its dependencies install fresh", (t) => {
  const source = tempDir(t);
  for (const dir of ["server", "blender"]) {
    for (const name of ["node_modules", "test", "lib"]) mkdirSync(join(source, dir, name), { recursive: true });
    for (const name of ["package.json", "server.mjs", ".gaxia-rbx-tools-install.lock", ".gaxia-rbx-tools-installed"]) writeFileSync(join(source, dir, name), "");
  }
  mkdirSync(join(source, "blender", "addon"));
  writeFileSync(join(source, "blender", "package-lock.json"), "");
  const plan = installPlan({ source, home: THAI_HOME, node: NODE, version: "8.3.0" });
  for (const dir of ["server", "blender"]) {
    for (const left of ["node_modules", "test", ".gaxia-rbx-tools-install.lock", ".gaxia-rbx-tools-installed"]) assert.ok(!plan.copy.includes(join(dir, left)), `${dir}/${left} is left out`);
    for (const kept of ["lib", "package.json", "server.mjs"]) assert.ok(plan.copy.includes(join(dir, kept)), `${dir}/${kept} is copied`);
  }
  for (const kept of ["addon", "package-lock.json"]) assert.ok(plan.copy.includes(join("blender", kept)), `blender/${kept} is copied`);
  assert.ok(!plan.copy.includes("blender"));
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
  assert.deepEqual(starts, [{ node: NODE, script: join(plan.target, "companion", "main.mjs") }]);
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

/**
 * A PC for install(): the pipe, the copies that run, starting and killing them. The first
 * start is the new copy (`newCopy`: "answers"; "stuck" = answers without a version and
 * stops on `stop`; "hung" = never answers and ignores `stop`, taskkill ends it;
 * "unkillable" = taskkill doesn't end it either; "crashes" = exits at once, and its pid
 * is `reused`). A later start of the old run value's
 * command is the old copy coming back (any start, with `newStarts: false`: the install
 * failed before it started the new copy). `clash` is set when a copy starts while another
 * still runs.
 */
function fakePc({ old = null, running = false, oldVersion = "0.0.1", newCopy = "answers", newStarts = true } = {}) {
  const before = parseRunValue(old);
  let nextPid = 100;
  let current = null; // the copy holding the pipe
  const pc = { seen: [], starts: [], kills: [], procs: [], clash: false };
  const proc = (status, { obeysStop = true, killable = true } = {}) => {
    let done;
    const p = { pid: nextPid++, status, obeysStop, killable, alive: true, exited: new Promise((r) => { done = r; }) };
    p.end = () => {
      if (p.alive) { p.alive = false; done(); }
      if (current === p) current = null;
    };
    pc.procs.push(p);
    return p;
  };
  const run = (p) => {
    if (pc.procs.some((q) => q !== p && q.alive)) pc.clash = true;
    current = p;
    return p;
  };
  if (running) current = proc({ state: "paired", version: oldVersion });
  Object.defineProperty(pc, "current", { get: () => current?.status ?? null });
  pc.alive = () => pc.procs.filter((p) => p.alive);
  pc.ask = async (line) => {
    pc.seen.push(line);
    if (!current?.status) return null; // none, or a hung copy
    if (line === "stop") {
      if (!current.obeysStop) return null;
      current.end();
      return "ok";
    }
    return JSON.stringify(current.status);
  };
  pc.start = (command) => {
    pc.starts.push(command);
    if (pc.starts.length === 1 && newStarts) {
      if (newCopy === "answers") return run(proc({ state: "unpaired", version: VERSION }));
      if (newCopy === "stuck") return run(proc({ state: "starting" }));
      if (newCopy === "hung") return run(proc(null, { obeysStop: false }));
      if (newCopy === "unkillable") return run(proc(null, { obeysStop: false, killable: false }));
      if (newCopy === "crashes") { // exits at once; its pid goes to another process
        const p = proc(null);
        p.end();
        pc.reused = p.pid;
        return p;
      }
    }
    if (before && command.node === before.node && command.script === before.script) {
      return run(proc({ state: "paired", version: oldVersion }));
    }
    return proc(null); // starts, never takes the pipe
  };
  pc.kill = ({ pid }) => {
    pc.kills.push(pid);
    const p = pc.procs.find((q) => q.pid === pid);
    if (p?.killable) p.end();
  };
  return pc;
}

const runValueOf = (home, version) => `conhost.exe --headless "${NODE}" "${join(home, ".gaxia-rbx-tools", version, "companion", "main.mjs")}"`;

/** install() on `pc` with the fakes; `options` overrides any of them. */
const installOn = (home, pc, entry, options = {}) => install({
  source: SOURCE, home, node: NODE, version: VERSION, entry, ask: pc.ask, start: pc.start, kill: pc.kill, ...fakeClock(), log: () => {}, install: () => {}, ...options,
});

test("a start that doesn't answer within 15 s: the new copy is stopped, the old entry and copy come back", async (t) => {
  const home = join(tempDir(t), "สมชาย ใจดี");
  const older = join(home, ".gaxia-rbx-tools", "0.0.1");
  mkdirSync(older, { recursive: true });
  const old = runValueOf(home, "0.0.1");
  const entry = fakeEntry(old);
  const pc = fakePc({ old, running: true, newCopy: "stuck" });
  const plan = installPlan({ source: SOURCE, home, node: NODE, version: VERSION });
  await assert.rejects(installOn(home, pc, entry),
    /didn't answer within 15 s.*The start-at-sign-in entry is back as it was\. The companion that ran before \(0\.0\.1\) runs again\./);
  assert.deepEqual(entry.writes, [plan.runValue, old]);
  assert.equal(pc.seen.filter((l) => l === "stop").length, 2, "the old copy, then the stuck new one");
  assert.deepEqual(pc.current, { state: "paired", version: "0.0.1" }, "the old copy runs");
  assert.deepEqual(pc.starts.at(-1), parseRunValue(entry.value), "and it is what the entry starts");
  assert.deepEqual(pc.kills, [], "it stopped on the pipe: no taskkill");
  assert.equal(pc.clash, false);
  assert.ok(existsSync(older), "the older version stays");
  assert.ok(!existsSync(plan.target) && !existsSync(`${plan.target}.installing`), "no new folder is left");
});

test("the same version again: built beside the live folder, swapped in; a failed start puts the old folder back", async (t) => {
  const home = tempDir(t);
  const plan = installPlan({ source: SOURCE, home, node: NODE, version: VERSION });
  const stale = join(plan.target, "companion", "stale.mjs");
  mkdirSync(dirname(stale), { recursive: true });
  writeFileSync(stale, "old");
  const order = [];
  const entry = fakeEntry(plan.runValue);
  const pc = fakePc({ old: plan.runValue, running: true, oldVersion: VERSION, newCopy: "hung" });
  const ask = async (line) => { if (line === "stop") order.push("stop"); return pc.ask(line); };
  const deps = (folder) => {
    order.push("deps");
    assert.notEqual(folder, plan.target, "built beside the live folder");
    assert.ok(existsSync(stale), "the live folder is untouched while the old copy runs");
  };
  await assert.rejects(installOn(home, pc, entry, { ask, install: deps }), /runs again/);
  assert.deepEqual(order.slice(0, 2), ["deps", "stop"]);
  assert.equal(readFileSync(stale, "utf8"), "old", "the old folder is back");
  assert.equal(entry.value, plan.runValue);
  assert.deepEqual(pc.current, { state: "paired", version: VERSION });

  const ok = fakePc({ old: plan.runValue, running: true, oldVersion: VERSION });
  await installOn(home, ok, entry);
  assert.ok(!existsSync(stale), "a swap leaves no stale file");
  assert.ok(existsSync(join(plan.target, "companion", "main.mjs")));
  assert.ok(!existsSync(`${plan.target}.previous`) && !existsSync(`${plan.target}.installing`));
});

test("failures before the stop change nothing: the registry read, the copy, the dependencies", async (t) => {
  const home = tempDir(t);
  const old = runValueOf(home, "0.0.1");
  const cases = [
    ["registry", { entry: { get: () => { throw new Error("reg failed"); }, set: () => assert.fail("set"), remove: () => assert.fail("remove") } }, /reg failed/],
    ["copy", { source: (() => { const s = join(tempDir(t), "src"); for (const dir of ["server", "blender"]) mkdirSync(join(s, dir), { recursive: true }); return s; })() }, /ENOENT.*Nothing changed\. The companion that ran before still runs\./],
    ["deps", { install: () => { throw new Error("npm failed."); } }, /npm failed\. Nothing changed\. The companion that ran before still runs\./],
  ];
  for (const [what, options, message] of cases) {
    const entry = fakeEntry(old);
    const pc = fakePc({ old, running: true });
    await assert.rejects(installOn(home, pc, options.entry ?? entry, options), message, what);
    assert.ok(!pc.seen.includes("stop"), `${what}: nothing was stopped`);
    assert.deepEqual(entry.writes, [], `${what}: the entry is unchanged`);
    assert.deepEqual(pc.current, { state: "paired", version: "0.0.1" });
    assert.ok(!existsSync(join(home, ".gaxia-rbx-tools", `${VERSION}.installing`)), `${what}: no half copy is left`);
  }
});

test("a Run write that fails puts the entry back and starts the old copy again", async (t) => {
  const home = tempDir(t);
  const old = runValueOf(home, "0.0.1");
  const entry = fakeEntry(old);
  const set = entry.set;
  entry.set = (v) => { if (v !== old) throw new Error("ERROR: Access is denied."); set(v); };
  const pc = fakePc({ old, running: true, newStarts: false });
  await assert.rejects(installOn(home, pc, entry), /Access is denied\..*entry is back as it was\. The companion that ran before \(0\.0\.1\) runs again\./);
  assert.equal(entry.value, old);
  assert.equal(pc.starts.length, 1, "the new copy was never started");
  assert.deepEqual(pc.starts[0], parseRunValue(old));
  assert.deepEqual(pc.current, { state: "paired", version: "0.0.1" });
});

test("when the old copy can't come back, the error says no companion runs now", async (t) => {
  const home = tempDir(t);
  // It ran without an entry this installer wrote: nothing to start it with.
  const pc = fakePc({ old: null, running: true, newCopy: "hung" });
  const entry = fakeEntry(null);
  await assert.rejects(installOn(home, pc, entry), /The companion is not running now: fix the problem above and run install again\.$/);
  assert.equal(entry.value, null);
  assert.equal(pc.current, null);
  // Nothing ran before, and nothing runs after.
  await assert.rejects(installOn(home, fakePc({ newCopy: "hung" }), fakeEntry(null)), /No companion ran before, and none runs now\.$/);
});

test("a copy of another version that still answers doesn't count as started", async (t) => {
  const home = tempDir(t);
  const entry = fakeEntry("OLD");
  const pc = fakePc();
  await assert.rejects(installOn(home, pc, entry, { start: () => { pc.starts.push(1); } , ask: async (l) => (l === "status" && pc.starts.length ? JSON.stringify({ version: "0.0.1" }) : null) }), /didn't answer within 15 s/);
  assert.equal(entry.value, "OLD");
});

test("install refuses to run from inside an installed copy, before it stops anything", async (t) => {
  const home = tempDir(t);
  const pc = fakePc({ running: true });
  const source = join(home, ".gaxia-rbx-tools", VERSION);
  await assert.rejects(installOn(home, pc, fakeEntry("v"), { source: process.platform === "win32" ? source.toUpperCase() : source }),
    /not from an installed copy .*Nothing changed\./);
  assert.deepEqual(pc.seen, []);
});

test("a hung new copy that ignores stop is ended with taskkill before the old one starts again", async (t) => {
  const home = tempDir(t);
  const old = runValueOf(home, "0.0.1");
  const entry = fakeEntry(old);
  const pc = fakePc({ old, running: true, newCopy: "hung" });
  await assert.rejects(installOn(home, pc, entry), /didn't answer within 15 s.*The companion that ran before \(0\.0\.1\) runs again\./);
  const hung = pc.procs[1];
  assert.deepEqual(pc.kills, [hung.pid], "taskkill on the new copy's pid");
  assert.equal(hung.alive, false);
  assert.equal(pc.clash, false, "never two copies at once");
  assert.equal(entry.value, old);
  assert.deepEqual(pc.current, { state: "paired", version: "0.0.1" });
});

test("a new copy taskkill can't end: the old one isn't started, and the error says the state is unknown", async (t) => {
  const home = tempDir(t);
  const old = runValueOf(home, "0.0.1");
  const entry = fakeEntry(old);
  const pc = fakePc({ old, running: true, newCopy: "unkillable" });
  await assert.rejects(installOn(home, pc, entry),
    /The new copy \(process \d+\) couldn't be ended\..*entry is back as it was\. The new copy may still be running, so the old one isn't started again: end node\.exe in Task Manager/);
  assert.equal(pc.starts.length, 1, "the old copy isn't started beside it");
  assert.equal(pc.clash, false);
  assert.equal(entry.value, old);
});

test("EPERM deleting the failed new folder: the old folder still comes back and the old copy runs", async (t) => {
  const home = tempDir(t);
  const plan = installPlan({ source: SOURCE, home, node: NODE, version: VERSION });
  const marker = join(plan.target, "companion", "old.txt");
  mkdirSync(dirname(marker), { recursive: true });
  writeFileSync(marker, "old");
  const entry = fakeEntry(plan.runValue);
  const pc = fakePc({ old: plan.runValue, running: true, oldVersion: VERSION, newCopy: "hung" });
  const rm = (path) => {
    if (path.endsWith(".failed") && existsSync(path)) throw Object.assign(new Error("EPERM: operation not permitted"), { code: "EPERM" });
    rmSync(path, { recursive: true, force: true });
  };
  await assert.rejects(installOn(home, pc, entry, { rm }), /\.failed is left \(EPERM\); the next install removes it\..*runs again\./);
  assert.equal(readFileSync(marker, "utf8"), "old", "the old folder is back");
  assert.deepEqual(pc.current, { state: "paired", version: VERSION });
  assert.equal(pc.clash, false);
  assert.ok(!existsSync(`${plan.target}.previous`));
});

test("EPERM moving the failed new folder aside: the old copy stays aside and isn't started on new code", async (t) => {
  const home = tempDir(t);
  const plan = installPlan({ source: SOURCE, home, node: NODE, version: VERSION });
  mkdirSync(join(plan.target, "companion"), { recursive: true });
  writeFileSync(join(plan.target, "companion", "old.txt"), "old");
  const entry = fakeEntry(plan.runValue);
  const pc = fakePc({ old: plan.runValue, running: true, oldVersion: VERSION, newCopy: "hung" });
  const rename = (from, to) => {
    if (to.endsWith(".failed")) throw Object.assign(new Error("EPERM: operation not permitted"), { code: "EPERM" });
    renameSync(from, to);
  };
  await assert.rejects(installOn(home, pc, entry, { rename }),
    /Couldn't move the new folder .* aside \(EPERM\)\. The old copy is in .*\.previous\..*The companion is not running now\. To get the old copy back: end the companion \(node\.exe in Task Manager\), delete .*, then rename .*\.previous to .* and sign out and in\. Running install again keeps/);
  assert.equal(pc.starts.length, 1, "the old run value would start the new code: not started");
  assert.equal(readFileSync(join(`${plan.target}.previous`, "companion", "old.txt"), "utf8"), "old");

  // The next install keeps .previous: it is the old copy, and a failure returns to it.
  const said = [];
  const again = fakePc({ old: plan.runValue, newCopy: "hung" });
  await assert.rejects(installOn(home, again, entry, { log: (l) => said.push(l) }), /didn't answer within 15 s/);
  assert.ok(said.some((l) => l.startsWith("keeping ")), said.join("\n"));
  assert.equal(readFileSync(join(plan.target, "companion", "old.txt"), "utf8"), "old", "the old copy is in place again");
  assert.ok(!existsSync(`${plan.target}.previous`) && !existsSync(`${plan.target}.failed`));

  // Only an install that works removes what is left.
  writeFileSync(join(plan.target, "companion", "x.txt"), "");
  renameSync(plan.target, `${plan.target}.previous`);
  mkdirSync(plan.target);
  await installOn(home, fakePc({ old: plan.runValue }), entry);
  assert.ok(!existsSync(`${plan.target}.previous`) && !existsSync(join(plan.target, "companion", "old.txt")));
});

test("a new copy that exited at once is never killed: its pid may belong to another process now", async (t) => {
  const home = tempDir(t);
  const old = runValueOf(home, "0.0.1");
  const pc = fakePc({ old, running: true, newCopy: "crashes" });
  await assert.rejects(installOn(home, pc, fakeEntry(old)), /The companion that ran before \(0\.0\.1\) runs again\./);
  assert.deepEqual(pc.kills, [], `pid ${pc.reused} is not killed`);
  assert.equal(pc.seen.filter((l) => l === "stop").length, 1, "only the old copy was asked to stop");
});

test("a new copy that can't be ended, with nothing before: the error never says none runs", async (t) => {
  const home = tempDir(t);
  const pc = fakePc({ newCopy: "unkillable" });
  const err = await installOn(home, pc, fakeEntry(null)).catch((e) => e);
  assert.match(err.message, /The new copy may still be running, so nothing else is started: end node\.exe in Task Manager/);
  assert.doesNotMatch(err.message, /none runs now|not running now/);
});

test("a .previous left by an install cut short is put back first, and is the old copy a failure returns to", async (t) => {
  const home = tempDir(t);
  const plan = installPlan({ source: SOURCE, home, node: NODE, version: VERSION });
  const previous = `${plan.target}.previous`;
  mkdirSync(join(previous, "companion"), { recursive: true });
  writeFileSync(join(previous, "companion", "old.txt"), "old");
  const said = [];
  const entry = fakeEntry(plan.runValue);
  await assert.rejects(installOn(home, fakePc({ old: plan.runValue, newCopy: "hung" }), entry, { log: (l) => said.push(l) }), /didn't answer/);
  assert.ok(said.some((l) => l.startsWith(`put back ${plan.target}`)), said.join("\n"));
  assert.equal(readFileSync(join(plan.target, "companion", "old.txt"), "utf8"), "old", "the old folder is in place again");
  assert.ok(!existsSync(previous));
  assert.equal(entry.value, plan.runValue);
});

test("a leftover .installing that can't be removed: Nothing changed, nothing stopped", async (t) => {
  const home = tempDir(t);
  const old = runValueOf(home, "0.0.1");
  const pc = fakePc({ old, running: true });
  const rm = (path) => {
    if (path.endsWith(".installing")) throw Object.assign(new Error("EBUSY: resource busy"), { code: "EBUSY" });
    rmSync(path, { recursive: true, force: true });
  };
  await assert.rejects(installOn(home, pc, fakeEntry(old), { rm }), /EBUSY: resource busy Nothing changed\. The companion that ran before still runs\./);
  assert.ok(!pc.seen.includes("stop"));
});

test("startCopy: conhost through Start-Process, the Thai path with a space given by environment, as the Run value has it", () => {
  const plan = installPlan({ source: SOURCE, home: THAI_HOME, node: NODE, version: "8.3.0" });
  const script = join(plan.target, "companion", "main.mjs");
  const calls = [];
  const copy = startCopy({ node: NODE, script }, (file, args, options) => {
    calls.push({ file, args, options });
    return "4321 133800000000000000\r\n";
  });
  assert.equal(copy.pid, 4321);
  assert.equal(copy.startTime, "133800000000000000");
  const [{ file, args, options }] = calls;
  assert.equal(file, "powershell.exe");
  assert.equal(args.at(-2), "-EncodedCommand");
  const command = Buffer.from(args.at(-1), "base64").toString("utf16le");
  assert.match(command, /Start-Process -FilePath conhost\.exe -ArgumentList \$env:GAXIA_ARGS -WorkingDirectory \$env:GAXIA_CWD -WindowStyle Hidden -PassThru/);
  assert.doesNotMatch(command, /สมชาย|Program Files/, "no path is written into the command");
  assert.equal(`conhost.exe ${options.env.GAXIA_ARGS}`, plan.runValue, "the same command line as the Run value");
  assert.equal(options.env.GAXIA_CWD, plan.target);
});

test("killCopy: taskkill only while the pid still has the copy's start time", () => {
  const calls = [];
  const run = (startTime) => (file, args, options) => {
    calls.push({ file, args, pid: options?.env?.GAXIA_PID });
    if (file === "powershell.exe") {
      if (startTime === null) throw new Error("Cannot find a process with the process identifier 77.");
      return `${startTime}\r\n`;
    }
    return "";
  };
  killCopy({ pid: 77, startTime: "111" }, run("111"));
  assert.deepEqual(calls.map((c) => c.file), ["powershell.exe", "taskkill"]);
  assert.equal(calls[0].pid, "77");
  assert.deepEqual(calls[1].args, ["/PID", "77", "/T", "/F"]);
  calls.length = 0;
  killCopy({ pid: 77, startTime: "111" }, run("222")); // the pid went to another process
  killCopy({ pid: 77, startTime: "111" }, run(null)); // gone
  killCopy({ pid: 77 }, run("111")); // no start time to check against
  assert.ok(!calls.some((c) => c.file === "taskkill"), "never killed");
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
  const said = [];
  await uninstall({ home, entry, ask: fakePipe().ask, ...fakeClock(), log: (l) => said.push(l), unpair: async () => false });
  assert.ok(said.some((l) => /the cloud didn't confirm: unpair this PC on the website/.test(l)), said.join("\n"));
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

test("uninstall waits for the old companion process to exit after its pipe closes, not just for the pipe", async (t) => {
  const home = tempDir(t);
  mkdirSync(join(home, ".gaxia-rbx-tools", VERSION), { recursive: true });
  const pipe = fakePipe({ running: { state: "paired", version: VERSION, pid: 4321 } });
  const order = [];
  let checks = 0;
  const alive = (pid) => {
    assert.equal(pid, 4321);
    const still = ++checks < 4;
    order.push(`alive:${still}`);
    return still;
  };
  const rm = (path) => { order.push("rm"); rmSync(path, { recursive: true, force: true }); };
  await uninstall({ home, entry: fakeEntry("v"), ask: pipe.ask, alive, rm, ...fakeClock(), log: () => {}, unpair: async () => true });
  assert.deepEqual(order, ["alive:true", "alive:true", "alive:true", "alive:false", "rm"]);
  // a process that never exits: the stop fails after the wait, nothing removed
  const stuck = fakePipe({ running: { state: "paired", version: VERSION, pid: 4321 } });
  mkdirSync(join(home, ".gaxia-rbx-tools", VERSION), { recursive: true });
  await assert.rejects(uninstall({ home, entry: fakeEntry("v"), ask: stuck.ask, alive: () => true, ...fakeClock(), log: () => {}, unpair: async () => true }), /didn't stop/);
  assert.ok(existsSync(join(home, ".gaxia-rbx-tools", VERSION)));
});

test("install installs both servers' dependencies", () => {
  assert.deepEqual(DEPENDENCY_ENTRIES, ["server/server.mjs", "blender/server.mjs"]);
  for (const entry of DEPENDENCY_ENTRIES) assert.ok(existsSync(join(SOURCE, entry)), entry);
});
