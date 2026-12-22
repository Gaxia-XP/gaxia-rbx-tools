// The shell tool of the companion (companion/shell.mjs, shell-host.ps1) and its switch in
// install.mjs. The commands run for real on Windows, in a temporary folder; elsewhere only
// the parts without PowerShell are tested.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { commandEnv, createShell, shellGrant, shellLog, SHELL_MARK } from "../../companion/shell.mjs";
import { allowShell, denyShell } from "../../companion/install.mjs";
import { openSettings } from "../../companion/settings.mjs";
import { createLink } from "../../companion/link.mjs";
import { SHELL_LIMITS } from "../shell-tool.mjs";

const onWindows = { timeout: 60_000, skip: process.platform === "win32" ? false : "Windows PowerShell only" };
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
  const { run, call, output, dir, logged } = setup(t, { platform: "win32", start: () => { throw new Error("started"); } });
  for (const [command, args] of [["", {}], [7, {}], ["x".repeat(SHELL_LIMITS.commandChars + 1), {}], ["1", { cwd: "relative" }], ["1", { cwd: join(dir, "nope") }], ["1", { cwd: 5 }],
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
  const env = commandEnv({ Path: "p", ROBLOX_OPEN_CLOUD_API_KEY: "k", roblox_mcp_token: "t", BLENDER_MCP_TOKEN: "b", HOME: "h" });
  assert.deepEqual(env, { Path: "p", HOME: "h", PYTHONIOENCODING: "utf-8", [SHELL_MARK]: "1" });
});

test("runs a command: text both ways, folder, exit code, both streams, the log", onWindows, async (t) => {
  const { run, dir, logged } = setup(t);
  const thai = await run("Write-Output 'สวัสดี “โลก” 🍄'; cmd /c echo เห็ด; (Get-Location).Path");
  assert.equal(thai.output, `สวัสดี “โลก” 🍄\r\nเห็ด\r\n${dir}\r\n`);
  assert.deepEqual([thai.exit_code, thai.running, thai.pc, thai.isError], [0, false, "Home PC", undefined]);
  assert.equal(thai.next, thai.output.length);
  for (const [command, code] of [["exit 3", 3], ["cmd /c exit 5", 5], ["throw 'no'", 1], ["Get-Item nope-nope", 1], ["cmd /c exit 5; 'fine'", 0], ["return", 0], ["if (", 1], ["'x' # a comment", 0]]) {
    assert.equal((await run(command)).exit_code, code, command);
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
  const file = join(dir, "ไทย.txt");
  writeFileSync(file, "ก่อน แก้\n");
  const answer = await run(`$path = '${file}'; $text = (Get-Content -Raw -Encoding UTF8 $path).Replace('ก่อน', 'หลัง'); [IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding $false))`);
  assert.equal(answer.exit_code, 0, answer.output);
  assert.equal(readFileSync(file, "utf8"), "หลัง แก้\n");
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
  assert.equal(answer.code, "SHELL_OFF");
  assert.equal(JSON.stringify(answer).includes("secret"), false);
  shell.allow();
  assert.equal((await output(kept.id)).code, "NOT_FOUND");
});

test("a killed companion takes its commands along", onWindows, async (t) => {
  const { dir } = setup(t);
  const script = join(dir, "companion.mjs");
  writeFileSync(script, `
    import { createShell, shellGrant } from ${JSON.stringify(pathToFileURL(fileURLToPath(new URL("../../companion/shell.mjs", import.meta.url))).href)};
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
  const script = fileURLToPath(new URL("../../companion/install.mjs", import.meta.url));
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
