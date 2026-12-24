// Blender without a window (blender/lib/headless.mjs) and the bridge that starts it.
// No test here starts a real Blender: each createHeadless gets a Node stand-in as its
// command, and the blender/server.mjs processes run with BLENDER_HEADLESS=off.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { spawn as nodeSpawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, win32 } from "node:path";
import { fileURLToPath } from "node:url";
import { createHeadless, findBlender, headlessCommand, headlessFromEnv, sceneFile } from "../../../blender/lib/headless.mjs";
import { createBlenderBridge, holdBridge, shareBlenderBridge } from "../../../blender/lib/bridge.mjs";
import { validateBlenderCall } from "../../../blender/tools.mjs";
import { checkCall } from "../../lib/cloud/companion-policy.mjs";
import { freePort } from "../helpers/free-port.mjs";

const FAKE = fileURLToPath(new URL("../fixtures/fake-headless-blender.mjs", import.meta.url));
const fake = (...args) => ({ exe: process.execPath, args: [FAKE, ...args] });
const SCENE = join(tmpdir(), "blender-headless-test", "windowless.blend"); // the stand-ins only get its name
const quiet = () => {};
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(fn, what, ms = 5000) {
  const end = Date.now() + ms;
  while (!(await fn())) {
    if (Date.now() > end) assert.fail(`timed out waiting for ${what}`);
    await delay(10);
  }
}

/** child_process.spawn that keeps what it started: [{ child, options }]. */
function spy() {
  const started = [];
  const spawn = (exe, args, options) => {
    const child = nodeSpawn(exe, args, options);
    started.push({ child, args, options });
    return child;
  };
  return { spawn, started, running: () => started.filter(({ child }) => child.exitCode === null && child.signalCode === null).length };
}

/** A listening bridge with a windowless Blender behind it, both gone after the test. */
async function start(t, { headless: headlessOptions = {}, ...options } = {}) {
  const port = await freePort();
  const s = spy();
  const headless = createHeadless({ command: fake(), port, scene: SCENE, spawn: s.spawn, log: quiet, ...headlessOptions });
  const bridge = createBlenderBridge({ port, log: quiet, headless, addonReturnMs: 0, ...options });
  assert.deepEqual(await bridge.listen(), { won: true });
  t.after(async () => {
    await bridge.close();
    await until(() => s.running() === 0, "the stand-ins to end");
  });
  return { port, bridge, headless, ...s };
}

function request(port, method, path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: "127.0.0.1", port, method, path, agent: false, headers: { "Content-Type": "application/json", ...headers } }, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => resolve(data ? JSON.parse(data) : null));
    });
    r.on("error", reject);
    if (body !== undefined) r.write(JSON.stringify(body));
    r.end();
  });
}

/** A Blender window's add-on (an older one: it sends no x-blender-mode). */
function windowAddon(t, port, answer = () => ({ ok: true, mode: "window" })) {
  const seen = [];
  let stopped = false;
  (async () => {
    while (!stopped) {
      let cmd;
      try { cmd = await request(port, "GET", "/poll"); } catch { await delay(20); continue; }
      if (!cmd?.id) continue;
      seen.push(cmd);
      try { await request(port, "POST", `/result/${cmd.id}`, await answer(cmd)); } catch {}
    }
  })();
  t.after(() => { stopped = true; });
  return { seen };
}

// ── finding it ──

test("findBlender picks BLENDER_EXE, else the newest Blender", () => {
  const root = "C:\\Program Files\\Blender Foundation";
  const find = (folders, { env = {}, platform = "win32", missing = [] } = {}) => findBlender({
    env: { ProgramFiles: "C:\\Program Files", ...env }, platform,
    readdir: (dir) => { assert.equal(dir, root); return folders; },
    exists: (path) => !missing.includes(path),
  });
  const folders = ["Blender 4.2", "Blender 4.10", "Blender 5.0", "notes"];
  assert.equal(find(folders), win32.join(root, "Blender 5.0", "blender.exe"));
  assert.equal(find(folders.filter((f) => f !== "Blender 5.0")), win32.join(root, "Blender 4.10", "blender.exe"));
  assert.equal(find(folders, { missing: [win32.join(root, "Blender 5.0", "blender.exe")] }), win32.join(root, "Blender 4.10", "blender.exe"));
  assert.equal(find(folders, { env: { BLENDER_EXE: "D:\\b\\blender.exe" } }), "D:\\b\\blender.exe");
  assert.equal(find(folders, { env: { BLENDER_EXE: "D:\\gone.exe" }, missing: ["D:\\gone.exe"] }), win32.join(root, "Blender 5.0", "blender.exe"));
  assert.equal(find(["notes"]), null);
  assert.equal(findBlender({ env: { ProgramFiles: "C:\\Program Files" }, platform: "win32", readdir() { throw new Error("ENOENT"); }, exists: () => true }), null);
  assert.equal(find(folders, { platform: "linux" }), null);
});

test("headlessFromEnv is off with BLENDER_HEADLESS=off", () => {
  const from = (env) => headlessFromEnv({ env: { BLENDER_EXE: "/b/blender", ...env }, platform: "linux", readdir: () => [], exists: () => true });
  assert.equal(from({ BLENDER_HEADLESS: "off" }), null);
  assert.equal(from({ BLENDER_HEADLESS: "OFF" }), null);
  assert.deepEqual(from({}), headlessCommand({ exe: "/b/blender" }));
  assert.equal(headlessFromEnv({ env: {}, platform: "linux", readdir: () => [], exists: () => true }), null);
});

test("headlessCommand runs this copy's runner and add-on", () => {
  const { exe, args } = headlessCommand({ exe: "blender" });
  assert.equal(exe, "blender");
  const runner = fileURLToPath(new URL("../../../blender/addon/headless_runner.py", import.meta.url));
  const addon = fileURLToPath(new URL("../../../blender/addon/GaxiaRbxTools_Blender.py", import.meta.url));
  assert.deepEqual(args, ["--background", "--factory-startup", "--python", runner, "--", "--addon", addon]);
  for (const file of [runner, addon]) assert.ok(isAbsolute(file) && existsSync(file), file);
});

test("the scene file: one per bridge port, handed to Blender, never told to a session", async (t) => {
  const dir = join("D:", "local", "Roblox-MCP", "blender");
  const env = { LOCALAPPDATA: join("D:", "local") };
  assert.equal(sceneFile({ env, port: 8766 }), join(dir, "windowless.blend"));
  assert.equal(sceneFile({ env, port: 9001 }), join(dir, "windowless-9001.blend"));

  const b = await start(t);
  await b.bridge.submit("blender_scene", {}, 5000);
  assert.deepEqual(b.started[0].args.slice(-2), ["--scene", SCENE]);

  const lines = [];
  const code = "const f = process.argv.at(-1); console.error('Cannot read ' + f + ' or ' + JSON.stringify(f)); process.exit(1)";
  const bad = await start(t, { headless: { command: { exe: process.execPath, args: ["-e", code, "--"] }, log: (l) => lines.push(l) } });
  const r = await bad.bridge.submit("blender_scene", {}, 5000);
  assert.match(r.error, /Cannot read .*windowless\.blend/);
  assert.doesNotMatch(r.error + lines.join(), /blender-headless-test/);
});

test("a failed start hides the home folder", async (t) => {
  const home = join("C:", "Users", "Some.One");
  const exe = join(home, "blender", "blender.exe");
  const spawn = () => { throw new Error(`spawn ${exe.toLowerCase()} and ${JSON.stringify(exe)} and ${exe.replaceAll("\\", "/")} ENOENT`); };
  const b = await start(t, { headless: { command: { exe, args: [] }, spawn, env: { USERPROFILE: home } } });
  const r = await b.bridge.submit("blender_scene", {}, 5000);
  assert.equal(r.code, "BLENDER_START_FAILED");
  assert.match(r.error, /blender\.exe\): spawn .*ENOENT/);
  assert.doesNotMatch(r.error, /some\.one/i);
});

// ── starting and ending it ──

test("a command with no add-on starts Blender and runs once it polls", async (t) => {
  const b = await start(t, { headless: { command: fake("--delay-ms", "500") } });
  assert.equal(b.bridge.getStatus().headless, "stopped");
  assert.equal(b.bridge.getStatus().addonMode, null);
  const answer = b.bridge.submit("blender_scene", { action: "list" }, 200);
  const second = b.bridge.submit("blender_scene", { action: "list" }, 200);
  assert.equal(b.bridge.getStatus().headless, "starting");
  assert.deepEqual(await answer, { ok: true, mode: "background" });
  assert.deepEqual(await second, { ok: true, mode: "background" });
  assert.equal(b.started.length, 1);
  assert.equal(b.bridge.getStatus().headless, "running");
  assert.equal(b.bridge.getStatus().addonMode, "background");
});

test("without headless a bridge says off and times out as before", async (t) => {
  const port = await freePort();
  const bridge = createBlenderBridge({ port, log: quiet });
  await bridge.listen();
  t.after(() => bridge.close());
  assert.equal(bridge.getStatus().headless, "off");
  assert.match((await bridge.submit("blender_scene", {}, 100)).error, /^timeout after 100ms/);
});

test("no start while an add-on polls", async (t) => {
  const b = await start(t);
  const addon = windowAddon(t, b.port);
  await until(() => b.bridge.getStatus().addonMode === "window", "the window");
  assert.deepEqual(await b.bridge.submit("blender_scene", { action: "list" }, 2000), { ok: true, mode: "window" });
  assert.equal(b.started.length, 0);
  assert.equal(addon.seen.length, 1);
});

test("no start while a window is busy with a command, however long it hasn't polled", async (t) => {
  const b = await start(t, { addonStaleMs: 100 });
  let release;
  const held = new Promise((r) => { release = r; });
  const addon = windowAddon(t, b.port, async () => { await held; return { ok: true, mode: "window" }; });
  await until(() => b.bridge.getStatus().addonMode === "window", "the window");
  const long = b.bridge.submit("blender_view", { action: "render" }, 5000);
  await until(() => addon.seen.length === 1, "the window to take it");
  await delay(200); // its last poll is stale now
  const next = b.bridge.submit("blender_scene", { action: "list" }, 5000);
  release();
  assert.deepEqual([await long, await next], [{ ok: true, mode: "window" }, { ok: true, mode: "window" }]);
  assert.equal(b.started.length, 0);
});

test("a bridge that has just opened gives an open window time to come back first", async (t) => {
  const b = await start(t, { addonReturnMs: 600 });
  const early = b.bridge.submit("blender_scene", { action: "list" }, 200);
  await delay(300); // the add-on waits between tries while no bridge answers
  const addon = windowAddon(t, b.port);
  assert.deepEqual(await early, { ok: true, mode: "window" });
  await delay(500);
  assert.equal(b.started.length, 0);
  assert.equal(addon.seen.length, 1);

  const none = await start(t, { addonReturnMs: 300 });
  const t0 = Date.now();
  assert.deepEqual(await none.bridge.submit("blender_scene", { action: "list" }, 200), { ok: true, mode: "background" });
  assert.ok(Date.now() - t0 >= 290, "no window came: it starts after the wait");
  assert.equal(none.started.length, 1);
});

test("a window wins", async (t) => {
  const b = await start(t);
  const held = b.bridge.submit("blender_view", { action: "render", hold_ms: 600 }, 5000);
  await until(() => b.bridge.getStatus().headless === "running" && b.bridge.getStatus().queued === 0, "the background to take it");
  const addon = windowAddon(t, b.port);
  await until(() => b.bridge.getStatus().addonMode === "window", "the window");
  assert.equal(b.running(), 1, "it finishes its command first");
  assert.deepEqual(await held, { ok: true, mode: "background" });
  const answered = Date.now();
  await until(() => b.running() === 0, "the background to end", 2000);
  assert.ok(Date.now() - answered < 2000);
  assert.equal(b.started[0].child.exitCode, 0, "it ended by itself, not killed");
  // Its scene is another one: the first result says so, once. A status takes no note away.
  assert.deepEqual(await b.bridge.submit("__info", {}, 2000), { ok: true, mode: "window" });
  assert.deepEqual(await b.bridge.submit("blender_scene", { action: "list" }, 2000), { ok: true, mode: "window", scene: "window" });
  assert.deepEqual(await b.bridge.submit("blender_scene", { action: "list" }, 2000), { ok: true, mode: "window" });
  assert.equal(b.bridge.getStatus().addonMode, "window");
  assert.equal(addon.seen.length, 3, "the background's command never went to the window");
  assert.equal(b.started.length, 1);
});

test("a web page can't take a command or answer one", async (t) => {
  const b = await start(t, { headless: { command: fake("--never-polls") } });
  const waiting = b.bridge.submit("blender_scene", { action: "list" }, 5000);
  for (const headers of [{ origin: "https://evil.example" }, { "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "none" }]) {
    assert.deepEqual(await request(b.port, "GET", "/poll", undefined, headers), { error: "forbidden origin" });
    assert.deepEqual(await request(b.port, "POST", "/result/x", { ok: 1 }, headers), { error: "forbidden origin" });
  }
  assert.equal(b.bridge.getStatus().queued, 1);
  assert.equal(b.bridge.getStatus().addonMode, null);
  assert.equal(b.running(), 1, "the starting Blender isn't stopped");
  windowAddon(t, b.port);
  assert.deepEqual(await waiting, { ok: true, mode: "window" });
});

test("a window that opens while Blender starts gets the waiting command, once", async (t) => {
  const b = await start(t, { headless: { command: fake("--delay-ms", "400") } });
  const waiting = b.bridge.submit("blender_scene", { action: "list" }, 3000);
  const addon = windowAddon(t, b.port);
  assert.deepEqual(await waiting, { ok: true, mode: "window" });
  await until(() => b.running() === 0, "the background to end");
  assert.equal(addon.seen.length, 1);
  assert.equal(b.bridge.getStatus().headless, "stopped");
});

test("it ends after idleMs, and the next command starts it again", async (t) => {
  const b = await start(t, { headless: { idleMs: 300 } });
  assert.deepEqual(await b.bridge.submit("blender_scene", {}, 5000), { ok: true, mode: "background" });
  await until(() => b.running() === 0, "it to end", 1000);
  await until(() => b.bridge.getStatus().headless === "stopped", "the state");
  assert.equal(b.bridge.getStatus().pluginConnected, false, "a Blender that quit isn't connected");
  // Its last poll is under addonStaleMs old: the command must not wait for it.
  assert.deepEqual(await b.bridge.submit("blender_scene", {}, 5000), { ok: true, mode: "background" });
  assert.equal(b.started.length, 2);
});

test("a command sent while the old Blender is quitting runs once, in a new one", async (t) => {
  // The one that quits still asks for commands, and would lose them.
  const b = await start(t, { headless: { command: fake("--quit-ms", "400") } });
  await b.bridge.submit("blender_scene", {}, 5000);
  const gone = b.headless.stop();
  await delay(100);
  const answer = b.bridge.submit("blender_scene", { action: "list" }, 2000);
  await gone;
  assert.deepEqual(await answer, { ok: true, mode: "background" });
  assert.equal(b.started.length, 2);
  assert.equal(b.running(), 1);
});

test("a failed start is told once, then retried later", async (t) => {
  const command = { exe: process.execPath, args: ["-e", "console.error('first'); console.error('boom'); process.exit(1)", "--"] };
  const b = await start(t, { headless: { command, retryAfterMs: 500 } });
  const [first, waiting] = await Promise.all([b.bridge.submit("blender_scene", {}, 5000), b.bridge.submit("blender_scene", {}, 5000)]);
  assert.deepEqual(first, {
    error: `Blender didn't start without a window within 60 s (${process.execPath}): boom. Open Blender with the Gaxia RBX Tools add-on on, or set BLENDER_EXE.`,
    code: "BLENDER_START_FAILED",
  });
  assert.deepEqual(waiting, first);
  assert.equal(b.bridge.getStatus().headless, "failed");
  await delay(100);
  const t0 = Date.now();
  assert.deepEqual(await b.bridge.submit("blender_scene", {}, 5000), first);
  assert.ok(Date.now() - t0 < 100, "at once");
  assert.equal(b.started.length, 1);
  await delay(600);
  assert.equal((await b.bridge.submit("blender_scene", {}, 5000)).code, "BLENDER_START_FAILED");
  assert.equal(b.started.length, 2);
  assert.equal(b.bridge.getStatus().queued, 0);
  assert.equal(b.bridge.getStatus().inFlight, 0);
});

test("a program that can't run, and one that never polls, are failed starts too", async (t) => {
  const missing = await start(t, { headless: { command: { exe: join(tmpdir(), "no-such-blender.exe"), args: [] } } });
  const r = await missing.bridge.submit("blender_scene", {}, 5000);
  assert.equal(r.code, "BLENDER_START_FAILED");
  assert.match(r.error, /no-such-blender/);

  const silent = await start(t, { headless: { command: fake("--never-polls"), startMs: 700 } });
  const s = await silent.bridge.submit("blender_scene", {}, 5000);
  assert.equal(s.code, "BLENDER_START_FAILED");
  assert.match(s.error, /: ready\. Open Blender/);
  await until(() => silent.running() === 0, "it to be ended");
});

test("a window ends a failed start's refusals", async (t) => {
  const b = await start(t, { headless: { command: { exe: process.execPath, args: ["-e", "process.exit(3)", "--"] } } });
  assert.match((await b.bridge.submit("blender_scene", {}, 5000)).error, /ended with code 3/);
  windowAddon(t, b.port);
  await until(() => b.bridge.getStatus().addonMode === "window", "the window");
  assert.deepEqual(await b.bridge.submit("blender_scene", {}, 2000), { ok: true, mode: "window" });
});

test("closing the holder ends it, also in the middle of a command", async (t) => {
  const b = await start(t);
  await b.bridge.submit("blender_scene", {}, 5000);
  await b.bridge.close();
  assert.equal(b.running(), 0);
  assert.equal(b.started[0].child.exitCode, 0);

  const port = await freePort();
  const s = spy();
  const hold = holdBridge({ port, machineToken: "m", log: quiet, addonReturnMs: 0, headless: createHeadless({ command: fake(), port, scene: SCENE, spawn: s.spawn, log: quiet }) });
  t.after(() => hold.stop());
  await until(() => hold.holding, "the hold");
  const forwarder = shareBlenderBridge({ port, machineToken: "m", cloud: true, log: quiet });
  t.after(() => forwarder.close());
  const cut = forwarder.submit("blender_view", { action: "render", hold_ms: 60_000 }, 5000);
  await until(async () => (await forwarder.status()).headless === "running" && (await forwarder.status()).queued === 0, "the command to run");
  const t0 = Date.now();
  await hold.stop();
  assert.ok(Date.now() - t0 < 6000, "a busy Blender doesn't keep the companion from stopping");
  assert.equal(s.running(), 0);
  assert.equal((await cut).code, "OUTCOME_UNKNOWN");
});

test("forwarders and cloud children never start Blender", async (t) => {
  const port = await freePort();
  const spies = { a: spy(), b: spy(), cloud: spy() };
  const share = (name, options) => {
    const s = shareBlenderBridge({
      port, machineToken: "m", log: quiet, settleMs: 300, addonReturnMs: 0, ...options,
      headless: createHeadless({ command: fake(), port, scene: SCENE, spawn: spies[name].spawn, log: quiet }),
    });
    t.after(() => s.close());
    return s;
  };
  const cloud = share("cloud", { cloud: true });
  assert.equal((await cloud.submit("blender_scene", {}, 1000)).code, "BRIDGE_DOWN");
  const a = share("a");
  await until(() => a.role === "holder", "A to hold");
  const b = share("b");
  await until(() => b.role === "forwarder" && cloud.role === "forwarder", "B and the cloud child to forward");
  assert.deepEqual(await b.submit("blender_scene", {}, 2000), { ok: true, mode: "background" });
  assert.deepEqual(await cloud.submit("blender_scene", {}, 2000), { ok: true, mode: "background" });
  assert.equal(spies.a.started.length, 1);
  assert.equal(spies.b.started.length, 0);
  assert.equal(spies.cloud.started.length, 0);
  const st = await b.status();
  assert.equal(st.headless, "running");
  assert.equal(st.addonMode, "background");
  // A ends: its Blender with it, and B starts its own on its next command.
  await a.close();
  assert.equal(spies.a.running(), 0);
  await until(() => b.role === "holder", "B to take the port");
  assert.deepEqual(await b.submit("blender_scene", {}, 2000), { ok: true, mode: "background" });
  assert.equal(spies.b.started.length, 1);
});

test("a forward waits for the holder's Blender to start: its command's limit, the grace, and 60 s", async (t) => {
  const port = await freePort();
  const s = spy();
  const a = shareBlenderBridge({ port, machineToken: "m", log: quiet, addonReturnMs: 0, headless: createHeadless({ command: fake("--delay-ms", "700"), port, scene: SCENE, spawn: s.spawn, log: quiet }) });
  t.after(() => a.close());
  await until(() => a.role === "holder", "A to hold");
  const b = shareBlenderBridge({ port, machineToken: "m", log: quiet, forwardGraceMs: 100 });
  t.after(() => b.close());
  await until(() => b.role === "forwarder", "B to forward");
  assert.deepEqual(await b.submit("blender_scene", {}, 200), { ok: true, mode: "background" });
});

test("the machine token and the device token stay out of its environment", async (t) => {
  const secrets = { ROBLOX_MCP_TOKEN: "machine-secret", GAXIA_DEVICE_TOKEN: "device-secret", ROBLOX_OPEN_CLOUD_API_KEY: "cloud-secret" };
  const env = { ...process.env, ...secrets, BLENDER_MCP_TOKEN: "stale-token", BLENDER_WORKSPACE_DIR: "D:\\models" };
  const lines = [];
  const plain = await start(t, { machineToken: "machine-secret", headless: { env, log: (l) => lines.push(l) } });
  await plain.bridge.submit("blender_scene", {}, 5000);
  const given = plain.started[0].options.env;
  const allowed = ["PATH", "SystemRoot", "TEMP", "TMP", "LOCALAPPDATA", "USERPROFILE", "APPDATA", "BLENDER_WORKSPACE_DIR", "BLENDER_MCP_PORT"];
  assert.deepEqual(Object.keys(given).filter((k) => !allowed.includes(k)), []);
  assert.equal(given.BLENDER_MCP_PORT, String(plain.port));
  assert.equal(given.BLENDER_WORKSPACE_DIR, "D:\\models");
  for (const secret of [...Object.values(secrets), "stale-token"]) assert.ok(!Object.values(given).includes(secret), secret);
  assert.equal(plain.started[0].options.windowsHide, true);

  // The add-on token is the one secret it needs; a start that fails doesn't repeat it.
  const command = { exe: process.execPath, args: ["-e", "console.error('token ' + process.env.BLENDER_MCP_TOKEN); process.exit(1)", "--"] };
  const guarded = await start(t, { addonToken: "addon-secret", headless: { env, command, addonToken: "addon-secret", log: (l) => lines.push(l) } });
  const r = await guarded.bridge.submit("blender_scene", {}, 5000);
  assert.equal(guarded.started[0].options.env.BLENDER_MCP_TOKEN, "addon-secret");
  assert.equal(r.code, "BLENDER_START_FAILED");
  assert.doesNotMatch(r.error, /secret/);
  assert.doesNotMatch(lines.join("\n"), /secret/);
});

// ── one that dies, and windows that close ──

const isUnknown = (r) => {
  assert.equal(r.code, "OUTCOME_UNKNOWN", JSON.stringify(r));
  assert.match(r.error, /may have run: blender_scene list before trying again/);
  assert.match(r.error, /code 11/);
  assert.match(r.error, /crashed with/);
};

test("it dies in a command: that caller hears at once, a queued command runs once in a new one", async (t) => {
  const b = await start(t, { addonToken: "addon-secret", headless: { addonToken: "addon-secret" } });
  const t0 = Date.now();
  const crashed = b.bridge.submit("blender_model", { action: "boolean", hold_ms: 300, crash: true }, 20_000);
  await until(() => b.bridge.getStatus().headless === "running" && b.bridge.getStatus().queued === 0, "it to take the command");
  const queued = b.bridge.submit("blender_scene", { action: "list" }, 20_000);
  const r = await crashed;
  isUnknown(r);
  assert.doesNotMatch(r.error, /addon-secret/);
  assert.ok(Date.now() - t0 < 5000, `took ${Date.now() - t0} ms`);
  assert.deepEqual(await queued, { ok: true, mode: "background" });
  assert.equal(b.started.length, 2);
  assert.equal(b.running(), 1);
  assert.equal(b.bridge.getStatus().inFlight, 0);
});

test("each crash uses up a command: crashing commands end, one Blender each", async (t) => {
  const b = await start(t);
  const all = [1, 2, 3].map(() => b.bridge.submit("blender_model", { crash: true }, 20_000));
  for (const r of await Promise.all(all)) isUnknown(r);
  await delay(300);
  assert.equal(b.started.length, 3);
  assert.equal(b.running(), 0);
  assert.equal(b.bridge.getStatus().headless, "stopped");
});

test("a restart that dies before its first poll is a failed start, with the wait before the next", async (t) => {
  const s = spy();
  const spawn = (exe, args, options) => s.spawn(exe, s.started.length === 0 ? args : ["-e", "console.error('boom'); process.exit(1)", "--"], options);
  const b = await start(t, { headless: { spawn } });
  const crashed = b.bridge.submit("blender_model", { hold_ms: 200, crash: true }, 20_000);
  await until(() => b.bridge.getStatus().headless === "running" && b.bridge.getStatus().queued === 0, "it to take the command");
  const queued = b.bridge.submit("blender_scene", {}, 20_000);
  isUnknown(await crashed);
  assert.equal((await queued).code, "BLENDER_START_FAILED");
  assert.equal((await b.bridge.submit("blender_scene", {}, 20_000)).code, "BLENDER_START_FAILED");
  assert.equal(s.started.length, 2, "no start loop");
});

test("a command queued as the idle end fires still runs", async (t) => {
  const b = await start(t, { headless: { command: fake("--pause-ms", "1000"), idleMs: 300 } });
  await b.bridge.submit("blender_scene", {}, 5000);
  const queued = b.bridge.submit("blender_scene", {}, 5000); // it asks again only after the idle end
  assert.equal(b.bridge.getStatus().queued, 1);
  assert.deepEqual(await queued, { ok: true, mode: "background" });
  assert.equal(b.started.length, 2);
});

test("a window that closed, owing nothing: a command sent just after starts Blender once its last poll is stale", async (t) => {
  const b = await start(t, { addonStaleMs: 600 });
  const parked = http.get({ host: "127.0.0.1", port: b.port, path: "/poll", agent: false });
  parked.on("error", quiet);
  await until(() => b.bridge.getStatus().addonMode === "window", "the window");
  parked.destroy(); // it closed
  await delay(100);
  const answer = b.bridge.submit("blender_scene", { action: "list" }, 1000);
  await delay(100);
  assert.equal(b.started.length, 0, "the window may still come back");
  assert.deepEqual(await answer, { ok: true, mode: "background" });
  assert.equal(b.started.length, 1);
});

/** A window that is `busyMs` in a "render" and polls no more until it is done. */
function busyWindow(t, port, busyMs) {
  return windowAddon(t, port, async (cmd) => {
    if (cmd.payload.action === "render") await delay(busyMs);
    return { ok: true, mode: "window" };
  });
}

const BUSY = /^Waited [\d.]+ s: the Blender window is still busy with an earlier command, or stopped answering during it\. Nothing ran\./;

test("a window busy past its command's limit keeps the commands queued and sent meanwhile", async (t) => {
  const b = await start(t, { addonStaleMs: 200 });
  const addon = busyWindow(t, b.port, 1500);
  await until(() => b.bridge.getStatus().addonMode === "window", "the window");
  const long = b.bridge.submit("blender_view", { action: "render" }, 600);
  await until(() => addon.seen.length === 1, "the window to take it");
  const queued = b.bridge.submit("blender_scene", { action: "save", path: "a" }, 5000);
  assert.match((await long).error, /^timeout after 600ms/);
  const st = b.bridge.getStatus();
  assert.equal(st.addonMode, "window", "busy, not gone");
  assert.equal(st.pluginConnected, false);
  assert.equal(st.ready, false);
  const later = b.bridge.submit("blender_scene", { action: "list" }, 5000);
  const short = await b.bridge.submit("blender_scene", { action: "list" }, 200);
  assert.equal(short.code, "QUEUE_TIMEOUT");
  assert.match(short.error, BUSY);
  assert.deepEqual([await queued, await later], [{ ok: true, mode: "window" }, { ok: true, mode: "window" }]);
  assert.equal(b.started.length, 0);
  assert.deepEqual(addon.seen.map((c) => c.payload.action), ["render", "save", "list"]);
});

test("a window that never answers is given up after windowOwesMs; the waiting command starts Blender", async (t) => {
  const b = await start(t, { addonStaleMs: 100, windowOwesMs: 700 });
  const addon = busyWindow(t, b.port, 60_000);
  await until(() => b.bridge.getStatus().addonMode === "window", "the window");
  const lost = b.bridge.submit("blender_view", { action: "render" }, 300);
  await until(() => addon.seen.length === 1, "the window to take it");
  await lost;
  assert.match((await b.bridge.submit("blender_scene", { action: "list" }, 200)).error, BUSY);
  const waiting = b.bridge.submit("blender_scene", { action: "list" }, 5000);
  await delay(200);
  assert.equal(b.started.length, 0);
  assert.deepEqual(await waiting, { ok: true, mode: "background" });
  assert.equal(b.started.length, 1);
  assert.equal(b.bridge.getStatus().addonMode === "window", false);
});

test("two commands owed: the late answer to one doesn't make a busy window gone", async (t) => {
  const b = await start(t, { addonStaleMs: 100 });
  const poll = () => request(b.port, "GET", "/poll"); // the real add-on asks again while one runs
  const first = poll();
  await until(() => b.bridge.getStatus().addonMode === "window", "the window");
  const one = b.bridge.submit("blender_view", { action: "render" }, 300);
  const cmd = await first;
  const second = poll();
  await delay(50);
  const two = b.bridge.submit("blender_view", { action: "render" }, 300);
  const cmd2 = await second;
  await Promise.all([one, two]);
  await request(b.port, "POST", `/result/${cmd.id}`, { ok: true });
  const next = b.bridge.submit("blender_scene", { action: "list" }, 3000);
  await delay(400); // stale again, the second still runs
  assert.equal(b.started.length, 0);
  await request(b.port, "POST", `/result/${cmd2.id}`, { ok: true });
  const got = await poll();
  await request(b.port, "POST", `/result/${got.id}`, { ok: true, mode: "window" });
  assert.deepEqual(await next, { ok: true, mode: "window" });
  assert.equal(b.started.length, 0);
});

// ── its time limit ──

const STOPPED = (s) => new RegExp(`^Stopped after ${s} s\\. The command either finished and was saved, or was taken back: check with blender_scene list`);

test("a windowless Blender past its command's limit is stopped; a waiting command runs once in a new one", async (t) => {
  let most = 0;
  const s = spy();
  const spawn = (...a) => { most = Math.max(most, s.running() + 1); return s.spawn(...a); };
  const b = await start(t, { headless: { spawn } });
  await b.bridge.submit("blender_scene", {}, 5000); // it runs: the limit is the command's alone
  const long = b.bridge.submit("blender_view", { action: "render", hold_ms: 60_000 }, 500);
  await until(() => b.bridge.getStatus().queued === 0, "it to take the command");
  const waiting = b.bridge.submit("blender_scene", { action: "list" }, 5000);
  const r = await long;
  assert.equal(r.code, "OUTCOME_UNKNOWN");
  assert.match(r.error, STOPPED("0\\.5"));
  assert.deepEqual(await waiting, { ok: true, mode: "background" });
  assert.equal(s.started.length, 2);
  assert.equal(s.running(), 1);
  assert.equal(most, 1, "never two at once");
  assert.equal(b.bridge.getStatus().inFlight, 0);
});

test("stopped at a limit with nothing waiting, it starts again only for the next command", async (t) => {
  const b = await start(t);
  assert.equal((await b.bridge.submit("blender_view", { hold_ms: 60_000 }, 300)).code, "OUTCOME_UNKNOWN");
  await until(() => b.running() === 0, "it to end", 2000);
  await delay(200);
  assert.equal(b.started.length, 1);
  assert.equal(b.bridge.getStatus().headless, "stopped");
  assert.deepEqual(await b.bridge.submit("blender_scene", {}, 5000), { ok: true, mode: "background" });
  assert.equal(b.started.length, 2);
});

test("a command waiting behind another's never stops it, and gets its whole limit once it runs", async (t) => {
  const b = await start(t, { headless: { command: fake("--eager") } });
  await b.bridge.submit("blender_scene", {}, 5000);
  const long = b.bridge.submit("blender_view", { action: "render", hold_ms: 1500 }, 10_000);
  await until(() => b.bridge.getStatus().queued === 0, "it to take the render");
  await delay(100); // it asks for the next command already
  const short = b.bridge.submit("blender_scene", { action: "list" }, 300);
  const next = b.bridge.submit("blender_model", { action: "boolean", hold_ms: 2000 }, 3000);
  const r = await short;
  assert.equal(r.code, "QUEUE_TIMEOUT");
  assert.match(r.error, /nothing ran/);
  assert.deepEqual([await long, await next], [{ ok: true, mode: "background" }, { ok: true, mode: "background" }]);
  assert.equal(b.started.length, 1);
});

test("a command that waited so long that little of its limit is left isn't started only to be stopped", async (t) => {
  const b = await start(t, { startWaitMs: 0 }); // no spare time: what it waited is gone from its limit
  await b.bridge.submit("blender_scene", {}, 5000);
  const long = b.bridge.submit("blender_view", { action: "render", hold_ms: 1500 }, 10_000);
  await until(() => b.bridge.getStatus().queued === 0, "it to take the render");
  const late = b.bridge.submit("blender_model", { action: "boolean", hold_ms: 1000 }, 2000);
  const fine = b.bridge.submit("blender_scene", { action: "list" }, 10_000);
  const r = await late;
  assert.equal(r.code, "QUEUE_TIMEOUT");
  assert.match(r.error, /^Waited 1\.\d s behind other Blender commands; nothing ran\./);
  assert.deepEqual([await long, await fine], [{ ok: true, mode: "background" }, { ok: true, mode: "background" }]);
  assert.equal(b.started.length, 1);
});

test("a result too large to send is told at once, and Blender lives on", async (t) => {
  const b = await start(t, { maxBodyBytes: 10_000 });
  const t0 = Date.now();
  const r = await b.bridge.submit("blender_python", { pad: 50_000 }, 20_000);
  assert.equal(r.code, "RESULT_TOO_LARGE");
  assert.match(r.error, /^The command ran, but its result was too large to send/);
  assert.ok(Date.now() - t0 < 10_000);
  assert.deepEqual(await b.bridge.submit("blender_scene", {}, 5000), { ok: true, mode: "background" });
  assert.equal(b.started.length, 1);
});

test("a result sent twice changes nothing", async (t) => {
  const b = await start(t);
  const poll = () => request(b.port, "GET", "/poll");
  const first = poll();
  await until(() => b.bridge.getStatus().addonMode === "window", "the window");
  const one = b.bridge.submit("blender_scene", { action: "list" }, 5000);
  const cmd = await first;
  await request(b.port, "POST", `/result/${cmd.id}`, { ok: 1 });
  assert.deepEqual(await one, { ok: 1 });
  const second = poll();
  await delay(50);
  const two = b.bridge.submit("blender_scene", { action: "list" }, 5000);
  const cmd2 = await second;
  await request(b.port, "POST", `/result/${cmd.id}`, { ok: 1 });
  assert.equal(b.bridge.getStatus().inFlight, 1);
  await request(b.port, "POST", `/result/${cmd2.id}`, { ok: 2 });
  assert.deepEqual(await two, { ok: 2 });
});

test("what the runner says about the scene file is logged without its folder, and is in no result", async (t) => {
  const lines = [];
  const code = "console.error('boom'); console.error('Gaxia scene: not saved: ' + process.argv.at(-1) + ': No space left'); process.exit(1)";
  const b = await start(t, { headless: { command: { exe: process.execPath, args: ["-e", code, "--"] }, log: (l) => lines.push(l) } });
  const r = await b.bridge.submit("blender_scene", {}, 5000);
  assert.match(r.error, /: boom\. Open Blender/);
  const line = lines.find((l) => l.includes("Gaxia scene: not saved"));
  assert.match(line ?? "", /windowless\.blend: No space left/);
  assert.doesNotMatch(lines.join(), /blender-headless-test/);
});

test("the mark of an unfinished open goes when we ended Blender, and stays when it died", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "blender-mark-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const mark = join(dir, "windowless.opening");
  const b = await start(t, { headless: { scene: join(dir, "windowless.blend") } });
  const run = (payload, ms) => b.bridge.submit("blender_model", payload, ms);
  await run({}, 5000);
  writeFileSync(mark, "x");
  assert.equal((await run({ crash: true }, 5000)).code, "OUTCOME_UNKNOWN");
  assert.equal(existsSync(mark), true, "it died");
  await run({}, 5000);
  await run({ hold_ms: 60_000 }, 300);
  await until(() => b.running() === 0 && !existsSync(mark), "the limit's end to clear it", 2000);
  await run({}, 5000);
  writeFileSync(mark, "x");
  await b.bridge.close();
  assert.equal(existsSync(mark), false, "closed");

  const slow = await start(t, { headless: { command: fake("--never-polls"), startMs: 500, scene: join(dir, "windowless.blend") } });
  writeFileSync(mark, "x");
  assert.equal((await slow.bridge.submit("blender_scene", {}, 5000)).code, "BLENDER_START_FAILED");
  await until(() => slow.running() === 0, "it to end");
  await delay(100);
  assert.equal(existsSync(mark), true, "an open that takes the whole start counts");
});

test("a limit that passes while a window takes over: it is stopped, the window runs the rest", async (t) => {
  const b = await start(t);
  const long = b.bridge.submit("blender_view", { action: "render", hold_ms: 60_000 }, 1000);
  await until(() => b.bridge.getStatus().headless === "running" && b.bridge.getStatus().queued === 0, "it to take the command");
  const addon = windowAddon(t, b.port);
  await until(() => b.bridge.getStatus().addonMode === "window", "the window");
  assert.deepEqual(await b.bridge.submit("blender_scene", { action: "list" }, 5000), { ok: true, mode: "window", scene: "window" });
  assert.equal(b.running(), 1, "it still has its command");
  assert.match((await long).error, STOPPED(1));
  await until(() => b.running() === 0, "it to end", 2000);
  assert.deepEqual(await b.bridge.submit("blender_scene", { action: "list" }, 5000), { ok: true, mode: "window" });
  assert.equal(b.started.length, 1);
  assert.deepEqual(addon.seen.map((c) => c.payload.action), ["list", "list"]);
});

test("a limit that passes while the idle end is under way stops it too, and the waiting command runs", async (t) => {
  const b = await start(t, { headless: { idleMs: 200 } });
  const long = b.bridge.submit("blender_view", { action: "render", hold_ms: 60_000 }, 700);
  await until(() => b.headless.leaving, "the idle end");
  const waiting = b.bridge.submit("blender_scene", { action: "list" }, 5000);
  assert.equal((await long).code, "OUTCOME_UNKNOWN");
  assert.deepEqual(await waiting, { ok: true, mode: "background" });
  assert.equal(b.started.length, 2);
});

test("a background Blender that isn't ours gets no command; a bridge that starts none serves it", async (t) => {
  const b = await start(t);
  const stray = { "x-blender-mode": "background" };
  assert.deepEqual(await request(b.port, "GET", "/poll", undefined, stray), {});
  assert.equal(b.bridge.getStatus().pluginConnected, false);
  assert.equal(b.bridge.getStatus().addonMode, null);
  assert.deepEqual(await b.bridge.submit("blender_scene", {}, 5000), { ok: true, mode: "background" });
  assert.equal(b.started.length, 1, "ours was started for it");

  const port = await freePort();
  const off = createBlenderBridge({ port, log: quiet }); // BLENDER_HEADLESS=off, or no Blender found
  await off.listen();
  t.after(() => off.close());
  const child = nodeSpawn(process.execPath, [FAKE], { env: { ...process.env, BLENDER_MCP_PORT: String(port), BLENDER_MCP_TOKEN: "" }, stdio: ["pipe", "ignore", "ignore"], windowsHide: true });
  t.after(() => child.kill("SIGKILL"));
  assert.deepEqual(await off.submit("blender_scene", {}, 5000), { ok: true, mode: "background" });
  assert.equal(off.getStatus().addonMode, "background");
  assert.match((await off.submit("blender_view", { hold_ms: 1000 }, 200)).error, /^timeout after 200ms/);
  assert.equal(child.exitCode, null, "one it didn't start is never stopped");
});

// ── the server's end ──

const BLENDER_SERVER = fileURLToPath(new URL("../../../blender/server.mjs", import.meta.url));
const BLENDER_SDK = fileURLToPath(new URL("../../../blender/node_modules/@modelcontextprotocol/sdk", import.meta.url));

test("blender/server.mjs exits when its stdin ends, as a holder and as a cloud child", { skip: existsSync(BLENDER_SDK) ? false : "blender/ has no node_modules" }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "blender-headless-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const run = (port, env = {}) => {
    const child = nodeSpawn(process.execPath, [BLENDER_SERVER], {
      windowsHide: true, stdio: ["pipe", "ignore", "pipe"],
      env: { ...process.env, LOCALAPPDATA: dir, ROBLOX_MCP_TOKEN: "test-machine-token", BLENDER_MCP_PORT: String(port), BLENDER_HEADLESS: "off", BLENDER_MCP_TOKEN: "", ROBLOX_MCP_SESSION_KIND: "", ...env },
    });
    let text = "";
    child.stderr.on("data", (c) => { text += c; });
    t.after(() => child.kill("SIGKILL"));
    return { child, log: () => text };
  };
  const endsPromptly = async (child, what) => {
    const closed = once(child, "exit");
    const t0 = Date.now();
    child.stdin.end();
    const late = delay(5000).then(() => "late");
    assert.notEqual(await Promise.race([closed, late]), "late", `${what} still runs 5 s after its stdin ended`);
    assert.equal(child.exitCode, 0, what);
    assert.ok(Date.now() - t0 < 2500, `${what} took ${Date.now() - t0} ms`);
  };
  const port = await freePort();
  const holder = run(port);
  await until(() => holder.log().includes(`bridge on 127.0.0.1:${port}`), "the server to hold the port", 15_000);
  const cloud = run(port, { ROBLOX_MCP_SESSION_KIND: "cloud" });
  await until(() => new Promise((resolve) => holder.child.exitCode === null && request(port, "GET", "/health").then((h) => resolve(h.ok))), "the bridge");
  await delay(1000); // the cloud child is up and forwards
  await endsPromptly(cloud.child, "the cloud child");
  await endsPromptly(holder.child, "the holder");
  const probe = net.createServer().listen(port, "127.0.0.1");
  await once(probe, "listening"); // the port is free again
  await new Promise((r) => probe.close(r));

  const alone = run(port, { ROBLOX_MCP_SESSION_KIND: "cloud" }); // nobody holds the port
  await delay(1000);
  await endsPromptly(alone.child, "a cloud child without a holder");
});

// ── the scale dummy ──

test("the dummy action", () => {
  assert.match(validateBlenderCall("blender_view", { action: "dummy" }), /missing `show`/);
  assert.equal(validateBlenderCall("blender_view", { action: "dummy", show: false }), null);
  assert.deepEqual(checkCall("blender", "blender_view", { action: "dummy", show: true }), { ok: true });
});
