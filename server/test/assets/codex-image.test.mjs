import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { findCodex } from "../../lib/assets/codex-image.mjs";
import { designGenerate, designSketch, pickProvider, saveRef } from "../../lib/assets/design.mjs";

const FAKE = { exe: process.execPath, args: [fileURLToPath(new URL("../fixtures/fake-codex.mjs", import.meta.url))] };
const neverFetch = async () => { throw new Error("an image API was called"); };

// Runs `design generate` against the stand-in; returns the result and the calls it got.
async function generate(kind, args = {}, { env = {}, deps = {}, board } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "gaxia-codex-test-"));
  const file = join(dir, "calls.jsonl");
  try {
    board?.(join(dir, "refs"));
    const r = await designGenerate({ prompt: "low-poly ice dragon", name: "dragon", ...args }, {
      dir: join(dir, "refs"),
      env: { ...process.env, ROBLOX_MCP_FLOW_CLI: "", ROBLOX_MCP_IMAGE_PROVIDER: "", CODEX_HOME: join(dir, "codex"), FAKE_CODEX: kind, FAKE_CODEX_LOG: file, ...env },
      codex: FAKE, fetchImpl: neverFetch, ...deps,
    });
    const calls = existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
    return { r, text: r.content[0].text, calls, exec: calls.find((c) => c.args[0] === "exec") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("Codex is the default provider, even with API keys set", () => {
  const keys = { OPENAI_API_KEY: "k", GEMINI_API_KEY: "g" };
  assert.deepEqual(pickProvider(undefined, {}), { provider: "codex" });
  assert.deepEqual(pickProvider(undefined, keys), { provider: "codex" });
  assert.equal(pickProvider("gemini", keys).provider, "gemini");
  assert.equal(pickProvider("openai", keys).provider, "openai");
  assert.equal(pickProvider(undefined, { ...keys, ROBLOX_MCP_IMAGE_PROVIDER: "gemini" }).provider, "gemini");
  assert.equal(pickProvider("codex", { ...keys, ROBLOX_MCP_IMAGE_PROVIDER: "gemini" }).provider, "codex");
});

test("design generate saves the image Codex made on the board", async () => {
  const { r, text, exec } = await generate("ok", { size: "1536x1024" });
  assert.equal(r.isError, undefined, text);
  const { saved } = JSON.parse(text);
  assert.equal(saved.provider, "codex");
  assert.equal(saved.size, "3x2");
  assert.equal(r.content[1].type, "image");
  assert.match(exec.prompt, /\$imagegen/);
  assert.match(exec.prompt, /landscape 3:2/);
  assert.match(exec.prompt, /low-poly ice dragon/);
});

test("Codex runs read-only, in a folder of its own, without commands, connectors, the user's config or any key", async () => {
  const { exec, calls } = await generate("ok", {}, {
    env: { OPENAI_API_KEY: "k", CODEX_API_KEY: "c", GEMINI_API_KEY: "g", ROBLOX_OPEN_CLOUD_API_KEY: "r", GH_TOKEN: "t" },
  });
  for (const flag of ["--ignore-user-config", "--ignore-rules", "--ephemeral", "--skip-git-repo-check"]) assert.ok(exec.args.includes(flag), flag);
  const off = exec.args.filter((_, i) => exec.args[i - 1] === "--disable");
  assert.deepEqual(off.sort(), ["apps", "hooks", "plugins", "remote_plugin", "shell_tool"]);
  assert.equal(exec.args[exec.args.indexOf("--sandbox") + 1], "read-only");
  assert.ok(!exec.args.some((a) => a.includes("dangerously")));
  assert.notEqual(exec.cwd, process.cwd());
  assert.equal(existsSync(exec.cwd), false, "its folder is removed");
  for (const c of calls) assert.deepEqual(c.keys, []);
});

test("board references go to Codex as attached files, and nothing else does", async () => {
  const board = (dir) => designSketch({ pixels: ["ab"], palette: { a: "#000", b: "#fff" }, scale: 4, name: "hero" }, { dir });
  const ok = await generate("ok", { references: ["hero"] }, { board });
  assert.equal(ok.r.isError, undefined, ok.text);
  assert.deepEqual(ok.exec.images, [true]);
  const other = await generate("ok", { references: [fileURLToPath(import.meta.url)] }, { board });
  assert.match(other.text, /not on the design board/);
  assert.equal(other.exec, undefined);
  const svg = await generate("ok", { references: ["logo"] }, {
    board: (dir) => saveRef({ bytes: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), mime: "image/svg+xml", name: "logo", source: "test", kind: "web" }, dir),
  });
  assert.match(svg.text, /logo.*image\/svg\+xml/, "Codex would leave it out without a word");
  assert.equal(svg.exec, undefined);
  const many = await generate("ok", { references: Array(6).fill("hero") }, { board });
  assert.match(many.text, /at most 5/);
  assert.equal(many.exec, undefined);
});

test("a Codex that can't make the image is an error that says why, never a switch to an API key", async () => {
  const cases = [
    ["limit", /usage limit.*Dec 27th, 2026 5:04 AM/],
    ["signed-out", /codex login/],
    ["api-key", /ChatGPT plan/],
    ["bad-config", /Error loading configuration/],
    ["refused", /I can't make that picture/],
    ["old", /unexpected argument/],
    ["odd-thread", /no image/],
  ];
  await Promise.all(cases.map(async ([kind, why]) => {
    const { r, text, exec } = await generate(kind, {}, { env: { OPENAI_API_KEY: "k", GEMINI_API_KEY: "g" } });
    assert.equal(r.isError, true, kind);
    assert.match(text, why, kind);
    assert.match(text, /Tell the user/, kind);
    assert.doesNotMatch(text, /sk-proj/, kind);
    if (["signed-out", "api-key", "bad-config"].includes(kind)) assert.equal(exec, undefined, `${kind} never starts a turn`);
  }));
});

test("the image run signs in from the place where the ChatGPT sign-in was found", async () => {
  assert.equal((await generate("ok")).exec.store, "file");
  const { r, text, exec } = await generate("keyring");
  assert.equal(r.isError, undefined, text);
  assert.equal(exec.store, "keyring");
});

test("no Codex on this computer, or one that can't start or hangs, is an error too", async () => {
  const none = await generate("ok", {}, { deps: { codex: null } });
  assert.equal(none.r.isError, true);
  assert.match(none.text, /Codex CLI wasn't found/);
  const broken = await generate("ok", {}, { deps: { codex: { exe: fileURLToPath(new URL("no-such-codex", import.meta.url)), args: [] } } });
  assert.equal(broken.r.isError, true);
  assert.match(broken.text, /didn't start/);
  const hung = await generate("hang", {}, { deps: { codexTimeoutMs: 1500 } });
  assert.equal(hung.r.isError, true);
  assert.match(hung.text, /no answer/);
  const alive = () => { try { return process.kill(hung.exec.worker, 0); } catch { return false; } };
  for (let i = 0; i < 50 && alive(); i++) await sleep(100);
  assert.equal(alive(), false, "the program under the launcher is stopped too");
});

test("findCodex finds an npm install and a plain program, without a shell", () => {
  const dir = mkdtempSync(join(tmpdir(), "gaxia-codex-find-"));
  try {
    const npm = join(dir, "npm");
    const js = join(npm, "node_modules", "@openai", "codex", "bin", "codex.js");
    mkdirSync(join(js, ".."), { recursive: true });
    writeFileSync(js, "");
    writeFileSync(join(npm, "codex.cmd"), '@ECHO off\r\n"%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n');
    const pnpm = join(dir, "pnpm");
    const pnpmJs = join(pnpm, "global", "5", "node_modules", "@openai", "codex", "bin", "codex.js");
    mkdirSync(join(pnpmJs, ".."), { recursive: true });
    writeFileSync(pnpmJs, "");
    writeFileSync(join(pnpm, "codex.cmd"), '@"%~dp0\\node.exe"  "%~dp0\\global\\5\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n');
    const bin = join(dir, "bin");
    mkdirSync(bin);
    for (const name of ["codex.exe", "codex"]) writeFileSync(join(bin, name), "");
    const path = (...dirs) => ({ PATH: dirs.join(delimiter) });
    assert.deepEqual(findCodex(path(join(dir, "none"), npm), "win32"), { exe: process.execPath, args: [js] });
    assert.deepEqual(findCodex(path(pnpm), "win32"), { exe: process.execPath, args: [pnpmJs] });
    assert.deepEqual(findCodex({ APPDATA: dir }, "win32"), { exe: process.execPath, args: [js] });
    assert.deepEqual(findCodex(path(bin), "win32"), { exe: join(bin, "codex.exe"), args: [] });
    assert.deepEqual(findCodex(path(bin), "linux"), { exe: join(bin, "codex"), args: [] });
    assert.equal(findCodex(path(join(dir, "none")), "linux"), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
