// The shell tool of the companion (companion/shell.mjs, shell-host.ps1) and its switch in
// install.mjs. The commands run for real on Windows, in a temporary folder; elsewhere only
// the parts without PowerShell are tested.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { commandEnv, createShell, shellGrant, shellLog, SHELL_MARK } from "../../../companion/shell.mjs";
import { allowShell, askPerson, denyShell } from "../../../companion/install.mjs";
import { openSettings } from "../../../companion/settings.mjs";
import { createLink } from "../../../companion/link.mjs";
import { createPairing } from "../../../companion/pairing.mjs";
import { steadyClock } from "../../../companion/clock.mjs";
import { SHELL_LIMITS, SHELL_TOOLS } from "../../shell-tool.mjs";
import { encodePng, imageSize } from "../../lib/studio/png.mjs";

const onWindows = { timeout: 240_000, skip: process.platform === "win32" ? false : "Windows PowerShell only" };
const TOKEN = "device-token-for-tests";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

async function until(check, what, ms = 15_000) {
  const deadline = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > deadline) assert.fail(`timed out waiting for ${what}`);
    await sleep(50);
  }
}

function setup(t, { on = true, ...options } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "companion-shell-"));
  const settings = openSettings(join(dir, "companion.json"));
  settings.set({ token: TOKEN, device: "Home PC" });
  const logFile = join(dir, "logs", "shell.log");
  const clock = { ahead: 0 };
  const shell = createShell({ settings, log: shellLog(logFile), offHint: " HINT", now: () => Date.now() + clock.ahead, ...options });
  if (on) shell.allow();
  t.after(async () => {
    await shell.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  const open = (session = "session-one") => {
    const waiting = new Map();
    let ids = 0;
    const channel = shell.open({ session, client: "Claude", onMessage: (m) => waiting.get(m.id)(m) });
    const request = (method, params) => new Promise((resolve) => {
      waiting.set(++ids, resolve);
      channel.send({ jsonrpc: "2.0", id: ids, method, params });
    });
    const call = async (action, args) => {
      const { result } = await request("tools/call", { name: "shell", arguments: { action, ...args } });
      return { isError: result.isError, ...JSON.parse(result.content[0].text) };
    };
    return { call, request, channel, run: (command, args) => call("run", { command, cwd: dir, ...args }), output: (id, from) => call("output", { id, from }), stop: (id) => call("stop", { id }) };
  };
  const logged = () => (existsSync(logFile) ? readFileSync(logFile, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
  return { shell, settings, dir, clock, logFile, logged, open, ...open() };
}

// Starts a program whose parent is gone at once, writes its pid to `file`, and stays.
const orphan = (file) => `powershell -NoProfile -Command "(Start-Process ping -ArgumentList '-n','300','127.0.0.1' -WindowStyle Hidden -PassThru).Id" | Set-Content '${file}'; 'started'`;
async function orphanPid(dir) {
  const file = join(dir, "pid");
  let pid = 0;
  await until(() => {
    try { pid = Number(readFileSync(file, "latin1")); } catch {} // not there, or still being written
    return pid > 0;
  }, "the orphan");
  return pid;
}

test("off by default: every action is refused, nothing starts and nothing is logged", async (t) => {
  let starts = 0;
  const { call, run, logged, shell, settings } = setup(t, { on: false, start: () => { starts++; throw new Error("no"); } });
  for (const answer of [await run("1"), await call("output"), await call("stop", { id: "x" })]) {
    assert.equal(answer.code, "SHELL_OFF");
    assert.match(answer.error, /HINT$/);
    assert.equal(answer.isError, true);
  }
  assert.equal(starts, 0);
  assert.deepEqual(logged(), []);
  assert.equal(shell.isOn(), false);
  settings.set({ shell: true });
  assert.equal((await run("1")).code, "SHELL_OFF", "only the grant of this pairing counts");
});

test("the switch belongs to one pairing", (t) => {
  const { shell, settings } = setup(t);
  assert.equal(shell.isOn(), true);
  settings.set({ token: "another", device: "Home PC" });
  assert.equal(shell.isOn(), false);
  settings.set({ token: TOKEN });
  assert.equal(shell.isOn(), true);
  settings.clearPairing();
  assert.equal(settings.get().shell, undefined);
  assert.equal(shell.allow(), false, "nothing to allow without a pairing");
});

test("bad arguments start nothing", async (t) => {
  const { run, call, output, logged } = setup(t, { platform: "win32", start: () => { throw new Error("started"); } });
  for (const [command, args] of [["", {}], [7, {}], ["x".repeat(SHELL_LIMITS.commandChars + 1), {}], ["1", { cwd: "relative" }], ["1", { cwd: tmpdir() + "/x".repeat(1000) }], ["1", { cwd: 5 }],
    ["1", { timeout_s: 0 }], ["1", { timeout_s: SHELL_LIMITS.maxSeconds + 1 }], ["1", { timeout_s: "60" }]]) {
    assert.equal((await run(command, args)).code, "BAD_ARGUMENT", JSON.stringify(args));
  }
  assert.equal((await output("__proto__")).code, "NOT_FOUND");
  assert.equal((await call("nope")).code, "ACTION_UNKNOWN");
  assert.deepEqual(logged(), []);
});

test("a command doesn't run when its log line can't be written", async (t) => {
  let starts = 0;
  const { run } = setup(t, { platform: "win32", log: () => { throw Object.assign(new Error("full"), { code: "ENOSPC" }); }, start: () => { starts++; } });
  const answer = await run("1");
  assert.equal(answer.code, "LOG_FAILED");
  assert.match(answer.error, /ENOSPC/);
  assert.equal(starts, 0);
});

test("the log keeps an older half and no more", (t) => {
  const { dir } = setup(t);
  const file = join(dir, "big.log");
  writeFileSync(file, "x".repeat(5 * 1024 * 1024 + 1));
  const log = shellLog(file);
  log({ event: "start", command: "a\nb" });
  assert.equal(readFileSync(file, "utf8").trim().split("\n").length, 1);
  assert.equal(readFileSync(`${file}.old`).length, 5 * 1024 * 1024 + 1);
});

test("a command's environment has none of our keys", () => {
  const env = commandEnv({ Path: "p", ROBLOX_OPEN_CLOUD_API_KEY: "k", roblox_mcp_token: "t", BLENDER_MCP_TOKEN: "b", LUAU_CODE_SEARCH_KEY: "l", HOME: "h" });
  assert.deepEqual(env, { Path: "p", HOME: "h", PYTHONIOENCODING: "utf-8", [SHELL_MARK]: "1" });
});

test("runs a command: text both ways, folder, exit code, both streams, the log", onWindows, async (t) => {
  const { run, dir, logged } = setup(t);
  const thai = await run("Write-Output 'สวัสดี “โลก” 🍄'; cmd /c echo เห็ด; (Get-Location).Path");
  assert.equal(thai.output, `สวัสดี “โลก” 🍄\r\nเห็ด\r\n${dir}\r\n`);
  assert.deepEqual([thai.exit_code, thai.running, thai.pc, thai.isError], [0, false, "Home PC", undefined]);
  assert.equal(thai.next, thai.output.length);
  for (const [command, code] of [["exit 3", 3], ["cmd /c exit 5", 5], ["throw 'no'", 1], ["Get-Item nope-nope", 1], ["cmd /c exit 5; 'fine'", 0], ["return", 0], ["if (", 1],
    ["cmd /c 'echo p 1>&2' 2>&1", 0], ["cmd /c 'echo p 1>&2' 2>$null", 0], ["cmd /c 'echo p 1>&2' 2>&1 | Select-Object -Last 5", 0], ["cmd /c 'echo p 1>&2 & exit 4' 2>&1", 4],
    ["cmd /c 'echo p 1>&2' 2>&1; Get-Item nope-nope", 1],
    ["param([Parameter(Mandatory)]$z) 'ran'", 1], ["param([int]$x = 'abc') 'ran'", 1], ["param($x = 5) $x", 0],
    ["cmd /c exit -1", 4294967295], ["'x' # a comment", 0]]) {
    assert.equal((await run(command)).exit_code, code, command);
  }
  for (const cut of ["cmd /c dir /s C:\\Windows\\System32\\drivers | Select-Object -First 3", "cmd /c exit -1"]) {
    const answer = await run(cut);
    assert.equal(answer.exit_code, 4294967295);
    assert.match(answer.note, /Select-Object/);
  }
  assert.match((await run("[Console]::Error.WriteLine('bad'); 'good'")).output, /bad[^]*good|good[^]*bad/);
  assert.match((await run("Read-Host 'name'")).output, /NonInteractive/i, "a question gets no answer");
  assert.equal((await run("$env:GAXIA_SHELL_COMMAND")).output.trim(), "1");
  const [start, end] = logged();
  assert.equal(start.command, "Write-Output 'สวัสดี “โลก” 🍄'; cmd /c echo เห็ด; (Get-Location).Path");
  assert.deepEqual([start.event, start.cwd, start.session, start.client], ["start", dir, "session-one", "Claude"]);
  assert.deepEqual([end.event, end.id, end.exit_code], ["end", start.id, 0]);
  assert.equal(JSON.stringify(end).includes("สวัสดี"), false, "no output in the log");
});

test("the recipe of the tool's description keeps a UTF-8 file with Thai whole", onWindows, async (t) => {
  const { run, dir } = setup(t);
  const steps = ["$ErrorActionPreference='Stop'", "$text = [IO.File]::ReadAllText($path)", "[IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding $false))"];
  for (const step of steps) assert.ok(SHELL_TOOLS[0].description.includes(step), step);
  const [strict, read, write] = steps;
  const recipe = (path) => `$path = '${path}'; ${strict}; ${read}; $text = $text.Replace('ก่อน', 'หลัง'); ${write}`;
  for (const name of ["ไทย.txt", "[id].tsx"]) {
    const file = join(dir, name);
    writeFileSync(file, "ก่อน แก้\n");
    const answer = await run(recipe(file));
    assert.equal(answer.exit_code, 0, answer.output);
    assert.equal(readFileSync(file, "utf8"), "หลัง แก้\n");
  }
  const missing = join(dir, "missing.txt");
  assert.equal((await run(recipe(missing))).exit_code, 1);
  assert.equal(existsSync(missing), false);
});

test("a long command answers with an id, goes on without its chat and is read from another", onWindows, async (t) => {
  const { run, open, channel } = setup(t, { limits: { waitMs: 1500 } });
  const first = await run("'one'; [Console]::Out.Flush(); Start-Sleep 4; 'two'");
  assert.equal(first.running, true);
  assert.equal(first.exit_code, undefined);
  await channel.stop();
  const other = open("session-two");
  const { commands } = await other.call("output");
  assert.deepEqual(commands.map((c) => [c.id, c.running]), [[first.id, true]]);
  await until(async () => !(await other.output(first.id)).running, "the end");
  const all = await other.output(first.id);
  assert.equal(all.output, "one\r\ntwo\r\n");
  assert.equal((await other.output(first.id, 5)).output, "two\r\n");
  assert.equal((await other.output(first.id)).output, all.output, "reading takes nothing away");
  assert.equal((await other.output(first.id, all.next)).output, "");
  assert.equal((await other.output(first.id, -1)).code, "BAD_ARGUMENT");
});

test("much output: the middle is left out of an answer, and only the end is kept", onWindows, async (t) => {
  const { run, output } = setup(t, { limits: { keptChars: 50_000 } });
  const big = await run("$l = 'x' * 98; 1..1000 | % { $l }; 'last'");
  assert.equal(big.next, 100_006);
  assert.equal(big.lost_before, 50_006);
  assert.ok(big.output.endsWith("last\r\n") && big.output.length < 30_200);
  const from = Number(big.output.match(/from=(\d+)/)[1]);
  assert.equal(from, 65_006);
  assert.equal((await output(big.id, from)).output.length > 30_000, true);
});

test("four at once, a fifth is refused; stop ends one", onWindows, async (t) => {
  const { run, stop, shell } = setup(t, { limits: { waitMs: 50 } });
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push((await run("Start-Sleep 60")).id);
  assert.equal((await run("1")).code, "SHELL_BUSY");
  const stopped = await stop(ids[0]);
  assert.deepEqual([stopped.running, stopped.ended_by, stopped.exit_code], [false, "stopped by a stop call", null]);
  assert.equal(shell.count(), 3);
  assert.ok((await run("1")).id);
});

for (const [name, finish] of [
  ["stop", ({ stop }, id) => stop(id)],
  ["the time limit, by the clock", ({ clock }) => { clock.ahead = 11 * 60_000; }],
  ["deny-shell", ({ shell }) => shell.deny()],
  ["a loss of the cloud", ({ shell }) => shell.endAll("cloud")],
  ["closing the companion", ({ shell }) => shell.close()],
]) {
  test(`${name} ends a command and a program whose parent is gone`, onWindows, async (t) => {
    const it = setup(t, { limits: { waitMs: 50 } });
    const { id } = await it.run(`${orphan(join(it.dir, "pid"))}; Start-Sleep 300`);
    const pid = await orphanPid(it.dir);
    assert.ok(alive(pid));
    await finish(it, id);
    await until(() => !alive(pid), "the orphan's end");
    await until(() => it.shell.count() === 0, "the command's end");
    assert.equal(it.logged().at(-1).event, "end");
  });
}

test("a normal end closes what the command left running", onWindows, async (t) => {
  const it = setup(t);
  const answer = await it.run(orphan(join(it.dir, "pid")));
  assert.equal(answer.exit_code, 0);
  const pid = await orphanPid(it.dir);
  await until(() => !alive(pid), "the orphan's end");
});

test("turned off while a run waits: its output isn't given, nor is any kept", onWindows, async (t) => {
  const { run, output, shell } = setup(t);
  const kept = await run("'kept'");
  const waiting = run("'secret'; Start-Sleep 60");
  await until(() => shell.count() === 1, "the start");
  await shell.deny();
  const answer = await waiting;
  assert.equal(answer.code, "OUTCOME_UNKNOWN", "it ran in part, so not the answer of one that never started");
  assert.equal(JSON.stringify(answer).includes("secret"), false);
  shell.allow();
  assert.equal((await output(kept.id)).code, "NOT_FOUND");
});

test("a killed companion takes its commands along", onWindows, async (t) => {
  const { dir } = setup(t);
  const script = join(dir, "companion.mjs");
  writeFileSync(script, `
    import { createShell, shellGrant } from ${JSON.stringify(pathToFileURL(fileURLToPath(new URL("../../../companion/shell.mjs", import.meta.url))).href)};
    const shell = createShell({ settings: { get: () => ({ token: "t", shell: shellGrant("t") }) }, log() {} });
    shell.open({ session: "session-one", onMessage() {} }).send({ id: 1, method: "tools/call", params: { name: "shell", arguments: { action: "run", cwd: process.argv[2], command: process.argv[3] } } });
    setInterval(() => {}, 1000);`);
  const companion = spawn(process.execPath, [script, dir, `$PID | Set-Content host; ${orphan(join(dir, "pid"))}; Start-Sleep 300`], { stdio: "ignore", windowsHide: true });
  t.after(() => companion.kill("SIGKILL"));
  const pid = await orphanPid(dir);
  const host = Number(readFileSync(join(dir, "host"), "latin1"));
  assert.ok(alive(pid) && alive(host));
  companion.kill("SIGKILL");
  await until(() => !alive(pid) && !alive(host), "the end of both");
});

test("the link tells of a loss once, also when the first news after it is an answer", async (t) => {
  const clock = { ahead: 0 };
  const lost = [];
  const answers = [];
  const link = createLink({
    server: "http://cloud.test", token: "t", version: "1.0.0", now: () => Date.now() + clock.ahead, onLost: () => lost.push(1),
    fetch: () => new Promise((resolve, reject) => answers.push({
      ok: () => resolve(new Response(JSON.stringify({ relay: "r", events: [] }), { status: 200 })), no: () => reject(new Error("offline")),
    })),
  });
  t.after(() => link.stop());
  link.start();
  answers.shift().ok();
  await until(() => answers.length === 1, "a second poll");
  clock.ahead = 60_000;
  await sleep(1200);
  assert.equal(lost.length, 0);
  clock.ahead = 200_000;
  await until(() => lost.length === 1, "the loss");
  await sleep(1200);
  assert.equal(lost.length, 1);
});

test("allow-shell: a person's yes at a console, and a companion that runs", async () => {
  const said = [];
  const make = (status, person) => ({
    log: (line) => said.push(line), person: async () => person,
    ask: async (line) => { said.push(`ask ${line}`); return line === "status" ? status && JSON.stringify(status) : JSON.stringify({ shell: "on" }); },
  });
  const asked = () => said.includes("ask allow-shell");
  await assert.rejects(allowShell(make(null, "yes")), /isn't running/);
  await assert.rejects(allowShell(make({ state: "connected" }, "yes")), /too old/);
  await assert.rejects(allowShell(make({ shell: "off" }, null)), /real console/);
  await allowShell(make({ shell: "off" }, "y"));
  assert.equal(asked(), false);
  await allowShell(make({ shell: "off" }, " YES "));
  assert.equal(asked(), true);
  assert.ok(said.some((line) => /read your files, keys/.test(line)));
});

test("deny-shell works with no companion running, and with an older one", async (t) => {
  for (const answer of [null, '{"error":"unknown command"}']) {
    const { settings, shell } = setup(t);
    await denyShell({ ask: async () => answer, settings, log() {} });
    assert.equal(shell.isOn(), false);
    assert.equal(settings.get().token, TOKEN);
  }
  await assert.rejects(denyShell({ ask: async () => '{"error":"disk"}', log() {} }), /disk/);
});

test("a shell command can't change the companion's install or turn itself on", async () => {
  const script = fileURLToPath(new URL("../../../companion/install.mjs", import.meta.url));
  for (const command of ["install", "stop", "uninstall", "allow-shell"]) {
    const { code, text } = await new Promise((resolve) => {
      const child = spawn(process.execPath, [script, command], { env: { ...process.env, [SHELL_MARK]: "1" }, windowsHide: true });
      let said = "";
      child.stderr.on("data", (d) => { said += d; });
      child.on("close", (exit) => resolve({ code: exit, text: said }));
    });
    assert.equal(code, 1);
    assert.match(text, /can't run from a cloud session's shell command/);
  }
});

test("the grant isn't the token", () => assert.ok(!shellGrant(TOKEN).includes(TOKEN) && shellGrant(TOKEN).length === 64));

// ── from the security review ──

/** A PowerShell that says `hello` and then `output`; it ends by itself unless `stays`. */
function fakeHost({ hello = "ready\n", output = "", stays = false } = {}) {
  return () => {
    const child = new EventEmitter();
    Object.assign(child, { pid: 1, stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
    child.kill = () => setImmediate(() => child.emit("close", null));
    child.stdout.write(hello + output);
    if (!stays) setTimeout(() => child.emit("close", 0), 5);
    return child;
  };
}

test("nothing the cloud sends to a shell channel ends the companion, also while it is off", async (t) => {
  const { request, channel } = setup(t, { on: false });
  const odd = { toString: 1, valueOf: 1 };
  assert.equal(typeof (await request("initialize", { protocolVersion: odd })).result.protocolVersion, "string");
  assert.equal((await request("initialize", { protocolVersion: "2025-06-18" })).result.protocolVersion, "2025-06-18");
  assert.equal((await request("tools/list", odd)).result.tools[0].name, "shell");
  assert.equal((await request("nope", null)).error.code, -32601);
  for (const params of [undefined, null, 7, { arguments: null }, { arguments: "run" }, { arguments: { action: odd } }]) {
    assert.equal((await request("tools/call", params)).result.isError, true);
  }
  for (const message of [{}, { id: 1 }, { method: "notifications/cancelled", params: odd }]) channel.send(message);
});

test("off holds also when it can't be saved, until allowed again", async (t) => {
  const { shell, settings, run } = setup(t, { platform: "win32", start: fakeHost({ stays: true }), limits: { waitMs: 20 } });
  assert.equal((await run("1")).running, true);
  const { set } = settings;
  settings.set = () => { throw Object.assign(new Error("locked"), { code: "EPERM" }); };
  assert.throws(() => shell.deny(), /locked/);
  assert.equal(shell.isOn(), false);
  assert.equal((await run("1")).code, "SHELL_OFF");
  await until(() => shell.count() === 0, "the command's end");
  assert.throws(() => shell.allow(), /locked/);
  assert.equal(shell.isOn(), false);
  settings.set = set;
  shell.allow();
  assert.equal(shell.isOn(), true);
});

test("a new pairing turns it off, even with the same token", async (t) => {
  const { shell, settings } = setup(t);
  const answers = [{ code: "ABCD", token: TOKEN, expires_in: 600 }, { status: "paired", device: { name: "Home PC" } }];
  let paired;
  const done = new Promise((resolve) => { paired = resolve; });
  const pairing = createPairing({ settings, onPaired: paired, onChange() {}, log() {}, fetch: async () => new Response(JSON.stringify(answers.shift()), { status: 200, headers: { "content-type": "application/json" } }) });
  await pairing.start("https://other.example");
  await done;
  assert.equal(settings.get().token, TOKEN);
  assert.equal(shell.isOn(), false);
});

test("a stop call that waits while it is turned off gets no output", async (t) => {
  const { shell, run, stop } = setup(t, { platform: "win32", start: fakeHost({ output: "secret", stays: true }), limits: { waitMs: 20 } });
  const { id } = await run("1");
  const stopping = stop(id);
  shell.deny();
  const answer = await stopping;
  assert.equal(answer.code, "OUTCOME_UNKNOWN");
  assert.equal(JSON.stringify(answer).includes("secret"), false);
});

test("administrator rights: nothing runs", async (t) => {
  const { run, logged } = setup(t, { platform: "win32", start: fakeHost({ hello: "elevated\n", stays: true }) });
  assert.equal((await run("1")).code, "ELEVATED");
  assert.equal(logged().at(-1).failed, "ELEVATED");
});

test("the list: running ones first, then the newest, within one answer; the oldest are forgotten", async (t) => {
  let stays = true;
  const { run, call, output } = setup(t, { platform: "win32", start: () => fakeHost({ output: "ก".repeat(1000), stays })(), limits: { waitMs: 30, keptCommands: 100, keptTotalChars: 90_000 } });
  const { id } = await run("the running one");
  stays = false;
  const ids = [];
  for (let i = 0; i < 95; i++) ids.push((await run(`${i} ${"\\".repeat(300)}`)).id);
  const list = await call("output");
  assert.equal(list.commands[0].id, id);
  assert.equal(list.commands[1].id, ids.at(-1));
  assert.ok(JSON.stringify(list).length < SHELL_LIMITS.answerChars + 200);
  assert.equal(list.commands.length + list.older_not_listed, 91);
  assert.equal((await output(ids[0])).code, "NOT_FOUND");
  assert.equal((await output(id)).running, true);
});

test("an answer never ends in half a character", async (t) => {
  const { run } = setup(t, { platform: "win32", start: fakeHost({ output: `x${"🍄".repeat(20_000)}` }) });
  const { output } = await run("1");
  assert.ok(output.isWellFormed());
  assert.ok(output.includes("characters left out"));
});

test("a clock set back gives no extra time", async (t) => {
  let at = 1_000_000;
  const clock = steadyClock(() => at);
  at += 5_000;
  assert.equal(clock(), 5_000);
  at -= 3_600_000;
  assert.equal(clock(), 5_000);
  at += 2_000;
  assert.equal(clock(), 7_000);

  const it = setup(t, { platform: "win32", start: fakeHost({ stays: true }), limits: { waitMs: 20 } });
  const { id } = await it.run("1", { timeout_s: 2 });
  it.clock.ahead = -3_600_000;
  await until(async () => !(await it.output(id)).running, "the time limit", 6_000);
  assert.ok((await it.output(id)).seconds >= 0);
});

test("folders: [ and ] in the name, one that isn't there, and one on a server that isn't", onWindows, async (t) => {
  const { run, dir, logged } = setup(t, { limits: { waitMs: 500 } });
  const odd = join(dir, "app [id]");
  mkdirSync(odd);
  const answer = await run("(Get-Location).Path; [IO.Path]::GetFullPath('.'); cmd /c cd; 'x' > made.txt", { cwd: odd });
  const done = answer.running ? null : answer;
  await until(() => existsSync(join(odd, "made.txt")), "the file in that folder");
  if (done) assert.equal(done.output, `${odd}\r\n`.repeat(3));
  assert.equal(logged()[0].cwd, odd);

  const far = setup(t, { limits: { waitMs: 500 } });
  let longest = 0;
  let last = Date.now();
  const beat = setInterval(() => { longest = Math.max(longest, Date.now() - last); last = Date.now(); }, 20);
  await far.run("'ran' > ran.txt", { cwd: "\\\\192.0.2.1\\share\\project" });
  clearInterval(beat);
  assert.ok(longest < 1500, `the companion stood still for ${longest} ms`);

  const missing = setup(t);
  const refused = await missing.run("'ran'", { cwd: join(missing.dir, "nope") });
  assert.equal(refused.code, "BAD_ARGUMENT");
  assert.match(refused.error, /didn't run/);
});

test("a table is whole, and so is what comes after it", onWindows, async (t) => {
  const { run } = setup(t);
  const { output, exit_code: code } = await run("'before'; Get-Process -Id $PID | Select-Object Name,Id; 'after'");
  assert.match(output, /before[^]*powershell[^]*after/);
  assert.equal(code, 0);
  assert.match((await run("[pscustomobject]@{ Fruit = 'mango' }")).output, /mango/);
});

test("allow-shell asks nobody without a real console", async () => {
  const { stdin } = process;
  const tty = stdin.isTTY;
  stdin.isTTY = false;
  try { assert.equal(await askPerson("?"), null); } finally { stdin.isTTY = tty; }
});

test("deny-shell with a companion that doesn't answer saves it and says so", async (t) => {
  const { settings, shell } = setup(t);
  await assert.rejects(denyShell({ ask: async (_line, _ms, late) => late, settings, log() {} }), /doesn't answer/);
  assert.equal(shell.isOn(), false);
});

test("after a poll without an answer the link asks for one at once, which counts as contact", async (t) => {
  const bodies = [];
  const answers = [];
  const link = createLink({
    server: "http://cloud.test", token: "t", version: "1.0.0",
    fetch: (_url, { body }) => new Promise((resolve, reject) => {
      bodies.push(JSON.parse(body));
      answers.push({ ok: () => resolve(new Response(JSON.stringify({ relay: "r", events: [] }), { status: 200 })), no: () => reject(new Error("offline")) });
    }),
  });
  t.after(() => link.stop());
  link.start();
  answers[0].ok();
  await until(() => answers.length === 2, "the second poll");
  answers[1].no();
  await until(() => answers.length === 3, "the third poll");
  answers[2].ok();
  await until(() => answers.length === 4, "the fourth poll");
  assert.deepEqual(bodies.map((b) => b.back), [undefined, undefined, true, undefined]);
});

test("a program that floods its output doesn't hold up the off switch or the time limit", onWindows, async (t) => {
  const { run, dir, shell, output } = setup(t, { limits: { waitMs: 100 } });
  writeFileSync(join(dir, "flood.mjs"), "import { writeSync } from 'node:fs'; const b = Buffer.alloc(65536, 'x'); const end = Date.now() + 40_000; while (Date.now() < end) writeSync(1, b);");
  let longest = 0;
  let last = Date.now();
  const beat = setInterval(() => { longest = Math.max(longest, Date.now() - last); last = Date.now(); }, 20);
  t.after(() => clearInterval(beat));
  const flood = "Start-Process -NoNewWindow -Wait node -ArgumentList flood.mjs";
  const { id } = await run(flood, { timeout_s: 5 });
  await until(async () => (await output(id)).running === false, "the time limit", 9_000);
  await Promise.all([run(flood), run("node flood.mjs"), run("cmd /c node flood.mjs")]);
  await sleep(4_000);
  shell.deny();
  await until(() => shell.count() === 0, "their end", 4_000);
  assert.ok(longest < 1_500, `the companion stood still for ${longest} ms`);
});

test("off is saved later when it couldn't be at once", async (t) => {
  const { shell, settings, clock } = setup(t);
  const { set } = settings;
  settings.set = () => { throw new Error("locked"); };
  shell.off();
  await sleep(1_100);
  assert.ok(settings.get().shell);
  settings.set = set;
  clock.ahead = 15_000;
  await until(() => settings.get().shell === undefined, "the save", 5_000);
});

test("the list says from when it is complete", async (t) => {
  const { call, shell } = setup(t, { platform: "win32" });
  const { since, commands } = await call("output");
  assert.deepEqual(commands, []);
  assert.ok(Math.abs(Date.parse(since) - Date.now()) < 5_000);
  await sleep(20);
  shell.deny();
  shell.allow();
  assert.ok(Date.parse((await call("output")).since) > Date.parse(since));
});

test("a command that is forgotten, by age or by number, moves the time the list is complete from", async (t) => {
  const { run, call, clock } = setup(t, { platform: "win32", start: fakeHost(), limits: { keptCommands: 2 } });
  const newest = async () => (await call("output")).commands[0]?.started;
  await run("1");
  const first = Date.parse(await newest());
  await sleep(20);
  await run("2");
  assert.ok(Date.parse((await call("output")).since) <= first);
  await sleep(20);
  await run("3");
  assert.ok(Date.parse((await call("output")).since) > first);
  const last = Date.parse(await newest());
  clock.ahead = 61 * 60_000;
  await until(async () => (await call("output")).commands.length === 0, "the forgetting");
  assert.ok(Date.parse((await call("output")).since) > last);
});

// ── pictures ──

test("picture: bad paths, no log line and a full house read nothing", async (t) => {
  const reads = [];
  const read = (path) => { reads.push(path); return new Promise(() => {}); };
  const { call, logged } = setup(t, { platform: "win32", read });
  for (const path of [undefined, 7, "", "relative.png", `${tmpdir()}${"/x".repeat(1000)}`]) assert.equal((await call("picture", { path })).code, "BAD_ARGUMENT");
  assert.deepEqual([reads, logged()], [[], []]);
  const file = join(tmpdir(), "a.png");
  for (let n = 0; n < SHELL_LIMITS.atOnce; n++) call("picture", { path: file });
  assert.equal((await call("picture", { path: file })).code, "SHELL_BUSY");
  assert.deepEqual([reads.length, logged().length, logged()[0].event, logged()[0].path], [SHELL_LIMITS.atOnce, SHELL_LIMITS.atOnce, "picture", file]);
  const full = setup(t, { platform: "win32", read, log: () => { throw Object.assign(new Error("full"), { code: "ENOSPC" }); } });
  assert.equal((await full.call("picture", { path: file })).code, "LOG_FAILED");
  assert.equal(reads.length, SHELL_LIMITS.atOnce);
});

test("picture: turned off while it is read, it isn't given", async (t) => {
  let stop;
  const { call, shell } = setup(t, { platform: "win32", read: (_path, signal) => new Promise((resolve) => { stop = signal; signal.addEventListener("abort", () => resolve({ type: "image/png", data: "AAAA" })); }) });
  const asked = call("picture", { path: join(tmpdir(), "a.png") });
  await until(() => stop, "the read");
  shell.deny();
  assert.equal((await asked).code, "SHELL_OFF");
});

test("picture: small ones as they are, large ones as a smaller copy, and no other file", onWindows, async (t) => {
  const { request, dir, call } = setup(t);
  const save = (name, bytes) => { const file = join(dir, name); writeFileSync(file, bytes); return file; };
  const show = async (path) => {
    const { result } = await request("tools/call", { name: "shell", arguments: { action: "picture", path } });
    assert.equal(result.isError, undefined, result.content[0].text);
    return { info: JSON.parse(result.content[0].text), mime: result.content[1].mimeType, bytes: Buffer.from(result.content[1].data, "base64") };
  };
  const small = encodePng(3, 2, Buffer.alloc(24, 200));
  const same = await show(save("เห็ด [1] & 'a'.png", small));
  assert.deepEqual([same.info.width, same.info.height, same.info.bytes, same.info.note, same.info.pc, same.mime], [3, 2, small.length, undefined, "Home PC", "image/png"]);
  assert.ok(same.bytes.equals(small));

  const clear = encodePng(3000, 1500, Buffer.alloc(3000 * 1500 * 4)); // see-through all over
  const file = save("wide.png", clear);
  const wide = await show(file);
  assert.deepEqual([wide.mime, imageSize(wide.bytes), wide.info.width], ["image/jpeg", { width: 1568, height: 784 }, 3000]);
  assert.match(wide.info.note, /1568x784/);
  assert.ok(readFileSync(file).equals(clear));

  const noise = await show(save("noise.png", encodePng(800, 800, randomBytes(800 * 800 * 4).map((b, i) => (i % 4 === 3 ? 255 : b))))); // 2.5 MB
  assert.deepEqual([noise.mime, imageSize(noise.bytes)], ["image/jpeg", { width: 800, height: 800 }]);

  for (const [path, code] of [[save("secret.txt", "password"), "NOT_A_PICTURE"], [save("empty.png", ""), "NOT_A_PICTURE"], [save("broken.png", small.subarray(0, 20)), "NOT_A_PICTURE"],
    [join(dir, "gone.png"), "NOT_FOUND"], [dir, "NOT_FOUND"], [save("large.webp", Buffer.concat([Buffer.from("RIFF0000WEBP"), Buffer.alloc(SHELL_LIMITS.pictureBytes)])), "PICTURE_TOO_BIG"]]) {
    assert.equal((await call("picture", { path })).code, code, path);
  }
});
