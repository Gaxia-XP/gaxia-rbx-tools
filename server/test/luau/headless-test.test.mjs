// script test: the harness, the output parser, finding Studio and the run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildHarness, parseOutput, findStudio, testArgError, runHeadlessTest, HEADLESS_ATTR } from "../../lib/luau/headless-test.mjs";
import { translate } from "../../lib/actions.mjs";

test("the harness compiles the code as chunk test, verbatim, and hides its marker from the echo", () => {
  const code = "print(1)\nlocal s = [[a]=]b]]\nerror('x')";
  const h = buildHarness(code, "abcd1234");
  assert.ok(h.includes(`loadstring([==[\n${code}]==],"=test")`), "a long string level the code doesn't close");
  assert.ok(!h.includes("GXTabcd1234|"), "marker is built at run time");
  assert.ok(h.includes(`"${HEADLESS_ATTR}"`));
  assert.ok(h.includes("setfenv(__gxF"), "print and warn are the harness's in the code's environment");
});

// What Studio writes to --outputFile: noise, the echo, then the output.
function studioOutput(id, harness, body) {
  const [first, ...rest] = harness.split("\n");
  return ["AssetQualityValidation Loaded!", `> ${first}`, ...rest, "", ...body].join("\r\n");
}

test("parseOutput reads marked lines, warns, the result and other plugins' lines", () => {
  const id = "0f0f0f0f";
  const h = buildHarness("print('a')", id);
  const m = `GXT${id}|`;
  const text = studioOutput(id, h, [
    `${m}b|`, `${m}o|hello`, `${m}o|second line`, `${m}w|careful`,
    "[VSC2RBX]: Failed to connect", "[Gaxia RBX Tools] Plugin v8.3.0 started - polling http://localhost:8765",
    `${m}r|{"ok":true,"value":"{\\"v\\":{\\"n\\":3}}"}`,
  ]);
  const r = parseOutput(text, id, h.split("\n").length);
  assert.equal(r.passed, true);
  assert.deepEqual(r.output, ["hello", "second line", { warn: "careful" }]);
  assert.deepEqual(r.return_value, { n: 3 });
  assert.deepEqual(r.other_output, ["[VSC2RBX]: Failed to connect"]);
});

test("parseOutput reports a caught error without the harness's frames, and a syntax error", () => {
  const id = "11112222";
  const h = buildHarness("error('boom')", id);
  const m = `GXT${id}|`;
  const failed = parseOutput(studioOutput(id, h, [`${m}b|`, `${m}r|{"ok":false,"error":"test:3: inner boom\\ntest:3 function inner\\ntest:5\\nRunScript:7\\n"}`]), id, h.split("\n").length);
  assert.equal(failed.passed, false);
  assert.equal(failed.error, "test:3: inner boom\ntest:3 function inner\ntest:5");
  const broken = parseOutput(studioOutput(id, h, [`${m}b|`, `${m}r|{"ok":false,"compile":"test:2: Expected ')' (to close '(' at line 1), got 'local'"}`]), id, h.split("\n").length);
  assert.equal(broken.passed, false);
  assert.equal(broken.error, "syntax error, nothing ran: test:2: Expected ')' (to close '(' at line 1), got 'local'");
});

test("findStudio picks the newest version folder, or ROBLOX_STUDIO_PATH", () => {
  const files = { "C:\\L\\Roblox\\Versions\\a\\RobloxStudioBeta.exe": 1, "C:\\L\\Roblox\\Versions\\b\\RobloxStudioBeta.exe": 5 };
  const fs = {
    existsSync: (p) => p.replace(/\//g, "\\") in files || p === "/x/studio",
    readdirSync: () => ["a", "b", "c"],
    statSync: (p) => ({ mtimeMs: files[p.replace(/\//g, "\\")] }),
  };
  const got = findStudio({ env: { LOCALAPPDATA: "C:\\L" }, platform: "win32", fs });
  assert.match(got.replace(/\//g, "\\"), /\\b\\RobloxStudioBeta\.exe$/);
  assert.equal(findStudio({ env: { ROBLOX_STUDIO_PATH: "/x/studio" }, platform: "linux", fs }), "/x/studio");
  assert.equal(findStudio({ env: {}, platform: "linux", fs }), null);
});

test("testArgError and translate check the arguments before Studio starts", () => {
  assert.match(testArgError({}), /code.*file/);
  assert.match(testArgError({ code: "x", file: "C:/a.luau" }), /not both/);
  assert.match(testArgError({ file: "a.luau" }), /absolute/);
  assert.match(testArgError({ code: "x", place: "C:/a.txt" }), /rbxl/);
  assert.match(testArgError({ code: "x", timeout: 5 }), /10-600/);
  assert.equal(testArgError({ code: "x", place: "/g/a.rbxlx", timeout: 30 }), null);
  assert.equal(translate("script", { action: "test" }).kind, "error");
});

function fakeStudio({ write, exit = true }) {
  const calls = [];
  const spawn = (exe, args) => {
    calls.push({ exe, args });
    const child = new EventEmitter();
    child.pid = 42;
    child.kill = () => {};
    if (exe === "studio.exe") {
      setImmediate(() => {
        const out = args[args.indexOf("--outputFile") + 1];
        let harness;
        try { harness = readFileSync(args[args.indexOf("--runScriptFile") + 1], "utf8"); } catch { return; } // the test already ended
        if (write) writeFileSync(out, write(harness));
        if (exit) child.emit("exit", 0);
      });
    }
    return child;
  };
  return { spawn, calls };
}

test("runHeadlessTest runs Studio with RunScript and a .log output file", async () => {
  const dir = mkdtempSync(join(tmpdir(), "gx-ht-"));
  try {
    const id = "deadbeef";
    const m = `GXT${id}|`;
    const { spawn, calls } = fakeStudio({ write: (h) => studioOutput(id, h, [`${m}b|`, `${m}o|ok`, `${m}r|{"ok":true}`]) });
    const r = await runHeadlessTest({ code: "print('ok')" }, { spawn, studio: "studio.exe", tmp: dir, id, platform: "win32" });
    assert.equal(r.passed, true);
    assert.deepEqual(r.output, ["ok"]);
    const args = calls[0].args;
    assert.deepEqual(args.slice(0, 2), ["--task", "RunScript"]);
    assert.ok(args.includes("--quitAfterExecution"));
    assert.match(args[args.indexOf("--outputFile") + 1], /\.log$/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("runHeadlessTest closes Studio after the timeout", async () => {
  const dir = mkdtempSync(join(tmpdir(), "gx-ht-"));
  try {
    const { spawn, calls } = fakeStudio({ exit: false });
    let t = 0;
    const realSetTimeout = globalThis.setTimeout;
    globalThis.setTimeout = (fn) => realSetTimeout(fn, 1);
    try {
      const r = await runHeadlessTest({ code: "while true do task.wait() end", timeout: 10 }, { spawn, studio: "studio.exe", tmp: dir, id: "aa", platform: "win32", now: () => (t += 5000) });
      assert.equal(r.passed, false);
      assert.match(r.error, /didn't finish within 10 s/);
      assert.equal(calls[1].exe, "taskkill");
    } finally { globalThis.setTimeout = realSetTimeout; }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("runHeadlessTest closes a Studio that stays open after the result", async () => {
  const dir = mkdtempSync(join(tmpdir(), "gx-ht-"));
  try {
    const id = "cafe0001";
    const m = `GXT${id}|`;
    const { spawn, calls } = fakeStudio({ exit: false, write: (h) => studioOutput(id, h, [`${m}b|`, `${m}r|{"ok":true}`]) });
    const r = await runHeadlessTest({ code: "return 1" }, { spawn, studio: "studio.exe", tmp: dir, id, platform: "win32", pollMs: 5, graceMs: 5 });
    assert.equal(r.passed, true);
    assert.match(r.note, /stayed open/);
    assert.equal(r.error, undefined);
    assert.equal(calls[1].exe, "taskkill");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("runHeadlessTest says when Studio isn't installed", async () => {
  const r = await runHeadlessTest({ code: "x" }, { env: {}, platform: "linux" });
  assert.equal(r.code, "STUDIO_NOT_FOUND");
});
