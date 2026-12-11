// The Studio window capture scripts, checked without running PowerShell: a fake
// spawn records the script and environment and plays the script's output.
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { studioWindowPicker, pickedWindow, captureStudioWindow, screenshotDiff, captureStudioBurst } from "../os-tools.mjs";

const b64 = (s) => Buffer.from(s, "utf8").toString("base64");

function fakeSpawn({ status = 0, stdout = "" } = {}) {
  const calls = [];
  const spawn = (cmd, args, opts) => {
    const script = args[args.length - 1];
    calls.push({ cmd, script, env: opts.env });
    if (status === 0) {
      // Write the image files the script would have saved.
      for (const m of script.matchAll(/\.Save\('([^']+)'|Capture\('([^']+)'\)/g)) {
        writeFileSync((m[1] || m[2]).replace(/\\\\/g, "\\").replace(/''/g, "'"), Buffer.from([1, 2, 3]));
      }
    }
    return { status, stdout, stderr: status ? "boom" : "" };
  };
  return { spawn, calls };
}

// ── studioWindowPicker / pickedWindow ──

test("studioWindowPicker: enumerates windows by the place name from the environment", () => {
  const ps = studioWindowPicker("W32");
  assert.match(ps, /public static class W32 \{/);
  assert.match(ps, /EnumWindows/);
  assert.match(ps, /IsWindowVisible/);
  assert.match(ps, /\$env:MCP_STUDIO_PLACE/);
  assert.match(ps, /place \+ " - Roblox Studio"/);
  assert.match(ps, /StartsWith\(place, StringComparison\.Ordinal\) && t\.Contains\("Roblox Studio"\)/);
  assert.match(ps, /PrintWindow/);
  assert.match(ps, /IsStudio\(h\)/, "only windows of a Roblox Studio process");
  assert.match(ps, /return \(exact\.Count > 0 \? exact : loose\)\.ToArray\(\)/, "exact titles win outright");
  assert.doesNotMatch(ps, /\$\{/, "no unfilled template slots");
});

test("studioWindowPicker: a local file's path title counts as the exact title", () => {
  const ps = studioWindowPicker("W32");
  assert.match(ps, /public static bool IsExact\(string t, string full\)/);
  assert.match(ps, /if \(IsExact\(t, full\)\) \{ if \(IsStudio\(h\)\) exact\.Add\(h\); \}/);
});

// Runs the picker's C# in real PowerShell (Windows only): the title rules, not the window list.
test("studioWindowPicker: IsExact title rules, compiled", { skip: process.platform !== "win32" }, () => {
  const ps = studioWindowPicker("W32X");
  const addType = ps.slice(ps.indexOf("Add-Type @\""), ps.indexOf("\"@") + 2);
  const sep = String.fromCharCode(92);
  const full = "Bench.rbxl - Roblox Studio";
  const cases = [
    [full, true],
    [["C:", "dev", "q", full].join(sep), true],
    ["/home/me/" + full, true],
    ["MyBench.rbxl - Roblox Studio", false],
    ["Bench.rbxl - Roblox Studio (2)", false],
    ["", false],
  ];
  const lines = cases.map(([t], i) => `Write-Output ("R${i}=" + [W32X]::IsExact('${t.replace(/'/g, "''")}', '${full}'))`);
  const r = spawnSync("powershell", ["-NoProfile", "-Command", `$ErrorActionPreference = 'Stop'\n${addType}\n${lines.join("\n")}`], { encoding: "utf8", windowsHide: true, timeout: 60_000 });
  assert.equal(r.status, 0, r.stderr);
  cases.forEach(([t, want], i) => assert.match(r.stdout, new RegExp(`R${i}=${want ? "True" : "False"}`), JSON.stringify(t)));
});

test("studioWindowPicker: falls back to the Studio process using the most memory", () => {
  const ps = studioWindowPicker("W32D");
  assert.match(ps, /if \(\$hwnd -eq \[IntPtr\]::Zero\)/);
  assert.match(ps, /Sort-Object -Property WorkingSet64 -Descending/);
  assert.match(ps, /\[W32D\]::ForPlace\(\$place\)/);
  assert.match(ps, /TITLE=/);
  assert.match(ps, /MATCHES=\$matchCount/);
  assert.match(ps, /"MATCH=" \+ \[W32D\]::Kind/);
});

test("pickedWindow: decodes the title (any script) and the match count", () => {
  const thai = "ด่าน 1 - Roblox Studio";
  const out = `WIDTH=800\r\nTITLE=${b64(thai)}\r\nMATCHES=2\r\nMATCH=prefix\r\n`;
  assert.deepEqual(pickedWindow(out), { title: thai, matches: 2, match: "prefix" });
  assert.deepEqual(pickedWindow(""), { title: null, matches: 0, match: "none" });
  assert.deepEqual(pickedWindow(undefined), { title: null, matches: 0, match: "none" });
});

// ── captureStudioWindow ──

test("captureStudioWindow: passes the place through the environment, never the script", () => {
  const place = `DEV'; Remove-Item C:\\x; '`;
  const f = fakeSpawn({ status: 1 });
  assert.throws(() => captureStudioWindow({ place, spawn: f.spawn }), /PrintWindow capture failed: boom/);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].env.MCP_STUDIO_PLACE, place);
  assert.ok(!f.calls[0].script.includes("Remove-Item"), "place text must not reach the script");
  assert.match(f.calls[0].script, /\[W32\]::ForPlace/);
  assert.match(f.calls[0].script, /\[W32\]::PrintWindow\(\$hwnd, \$hdc, 2\)/);
});

test("captureStudioWindow: no place -> empty variable (fallback window)", () => {
  const f = fakeSpawn({ status: 1 });
  assert.throws(() => captureStudioWindow({ spawn: f.spawn }));
  assert.equal(f.calls[0].env.MCP_STUDIO_PLACE, "");
});

test("captureStudioWindow: returns the captured window's title and rect", () => {
  const f = fakeSpawn({ stdout: `TITLE=${b64("DEV - Roblox Studio")}\nMATCHES=1\nMATCH=exact\nWIDTH=1920\nHEIGHT=1040\nLEFT=-8\nTOP=0\n` });
  const shot = captureStudioWindow({ place: "DEV", format: "png", spawn: f.spawn });
  assert.equal(shot.title, "DEV - Roblox Studio");
  assert.equal(shot.matches, 1);
  assert.equal(shot.match, "exact");
  assert.deepEqual(shot.window, { width: 1920, height: 1040, left: -8, top: 0 });
  assert.equal(shot.mimeType, "image/png");
  assert.equal(shot.sizeBytes, 3);
});

// ── screenshotDiff ──

test("captureStudioWindow: region crops the window capture, never the screen", () => {
  const f = fakeSpawn({ status: 1 });
  assert.throws(() => captureStudioWindow({ place: "DEV", region: { x: 100.7, y: "200; Remove-Item C:\\x", width: 50, height: 40 }, spawn: f.spawn }));
  const s = f.calls[0].script;
  assert.match(s, /\$cx = \[Math\]::Max\(0, 100 - \$rect\.Left\); \$cy = \[Math\]::Max\(0, 0 - \$rect\.Top\)/);
  assert.match(s, /\$bitmap\.Clone\(/);
  assert.ok(!s.includes("Remove-Item"));
  assert.doesNotMatch(s, /CopyFromScreen/);
});

test("screenshotDiff: picks the window by place and reports its title", () => {
  const f = fakeSpawn({ stdout: `TITLE=${b64("DEV - Roblox Studio")}\nMATCHES=1\nWIDTH=10\nHEIGHT=10\nTOTAL=4\nDIFF=1\n` });
  const r = screenshotDiff({ place: "DEV", delay_ms: 0, spawn: f.spawn });
  assert.equal(f.calls[0].env.MCP_STUDIO_PLACE, "DEV");
  assert.match(f.calls[0].script, /\[W32D\]::ForPlace/);
  assert.equal(r.window_title, "DEV - Roblox Studio");
  assert.equal(r.matches, 1);
  assert.equal(r.percent_changed, 25);
});

test("screenshotDiff never reads the screen", () => {
  const f = fakeSpawn({ stdout: "WIDTH=10\nHEIGHT=10\nTOTAL=4\nDIFF=0\n" });
  screenshotDiff({ delay_ms: 0, spawn: f.spawn });
  assert.match(f.calls[0].script, /PrintWindow/);
  assert.doesNotMatch(f.calls[0].script, /CopyFromScreen/);
});

// ── captureStudioBurst ──

test("captureStudioBurst: one process, numbers clamped to integers, place via env, one JPEG sheet", () => {
  const f = fakeSpawn({ stdout: `TITLE=${b64("DEV - Roblox Studio")}\nMATCHES=1\nWIDTH=1920\nHEIGHT=1040\nLEFT=0\nTOP=0\nTIMES=0,201,399\n` });
  const r = captureStudioBurst({ frames: "3; Remove-Item C:\\x", interval_ms: 200.9, place: `DEV'; Remove-Item C:\\x; '`, spawn: f.spawn });
  assert.equal(f.calls.length, 1, "every frame in one PowerShell process");
  const s = f.calls[0].script;
  assert.ok(!s.includes("Remove-Item"));
  assert.match(s, /for \(\$i = 0; \$i -lt 2; \$i\+\+\)/, "bad frames fall back to the minimum");
  assert.match(s, /\$due = \$i \* 200/);
  assert.match(s, /\[W32B\]::PrintWindow\(\$hwnd, \$hdc, 2\)/);
  assert.doesNotMatch(s, /CopyFromScreen/);
  assert.equal(f.calls[0].env.MCP_STUDIO_PLACE, `DEV'; Remove-Item C:\\x; '`);
  assert.deepEqual(r.times_ms, [0, 201, 399]);
  assert.equal(r.mimeType, "image/jpeg");
  assert.equal(r.title, "DEV - Roblox Studio");
});

test("captureStudioBurst: 16 frames at most, laid out 4x4", () => {
  const f = fakeSpawn({ stdout: "WIDTH=10\nHEIGHT=10\nTIMES=0\n" });
  const r = captureStudioBurst({ frames: 99, spawn: f.spawn });
  assert.equal(r.frames, 16);
  assert.equal(r.columns, 4);
  assert.equal(r.rows, 4);
});
