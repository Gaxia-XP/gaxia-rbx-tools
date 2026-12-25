import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { findAgy } from "../../lib/assets/agy-image.mjs";
import { designGenerate, designSketch, pickProvider, saveRef } from "../../lib/assets/design.mjs";

const fixture = (name) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));
const standIn = (name) => ({ exe: process.execPath, args: [fixture(name)] });
const neverFetch = async () => { throw new Error("an image API was called"); };

// A design board of its own with all three stand-ins; `agy` picks agy's case. Codex is at its limit unless told otherwise.
async function withBoard(fn) {
  const dir = mkdtempSync(join(tmpdir(), "gaxia-agy-test-"));
  const board = join(dir, "refs");
  const read = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
  const generate = async (agy, args = {}, { codex = "limit", flow, env = {}, deps = {} } = {}) => {
    const r = await designGenerate({ prompt: "low-poly ice dragon", name: "dragon", ...args }, {
      dir: board,
      env: {
        ...process.env, ROBLOX_MCP_IMAGE_PROVIDER: "", ROBLOX_MCP_FLOW_CLI: flow ? fixture("fake-flow.mjs") : "", FAKE_FLOW: flow, FAKE_FLOW_LOG: join(dir, "flow"),
        LOCALAPPDATA: join(dir, "local"), CODEX_HOME: join(dir, "codex-home"), FAKE_CODEX: codex, FAKE_CODEX_LOG: join(dir, "codex"),
        USERPROFILE: dir, HOME: dir, FAKE_AGY: agy, FAKE_AGY_LOG: join(dir, "agy"), ...env,
      },
      codex: standIn("fake-codex.mjs"), agy: standIn("fake-agy.mjs"), fetchImpl: neverFetch, ...deps,
    });
    const text = r.content[0].text;
    return { r, text, saved: r.isError ? undefined : JSON.parse(text).saved };
  };
  try {
    return await fn({ board, generate, agyCalls: () => read("agy"), agyRuns: () => read("agy").filter((c) => c.args[0] !== "login") });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("agy is the last of the default ways, after Flow and Codex; named, it stands alone", () => {
  const flow = { ROBLOX_MCP_FLOW_CLI: "C:/tools/flow.mjs" };
  assert.deepEqual(pickProvider(undefined, {}), { provider: "codex", backups: ["agy"] });
  assert.deepEqual(pickProvider(undefined, flow), { provider: "flow", script: "C:/tools/flow.mjs", backups: ["codex", "agy"] });
  assert.deepEqual(pickProvider("agy", flow), { provider: "agy" });
  assert.deepEqual(pickProvider(undefined, { ...flow, ROBLOX_MCP_IMAGE_PROVIDER: "agy" }), { provider: "agy" });
});

test("agy makes the image when Codex can't, and the result says why", () => withBoard(async ({ generate, agyRuns }) => {
  const { r, text, saved } = await generate("ok", { size: "1536x1024" });
  assert.equal(r.isError, undefined, text);
  assert.equal(saved.provider, "agy");
  assert.equal(saved.size, "3x2", "the newest picture of its conversation");
  assert.match(saved.fallback, /usage limit.*so agy made this one on the Google plan.*Tell the user/);
  assert.equal(r.content[1].type, "image");
  const [{ prompt }] = agyRuns();
  assert.match(prompt, /exactly one picture/);
  assert.match(prompt, /landscape 3:2/);
  assert.match(prompt, /low-poly ice dragon/);
}));

test("after Flow and Codex both fail the result gives both causes; when Codex can, agy isn't started", () => withBoard(async ({ generate, agyCalls }) => {
  const { saved } = await generate("ok", {}, { flow: "busy" });
  assert.equal(saved.provider, "agy");
  assert.match(saved.fallback, /Flow.*pid 4242.*Codex.*usage limit.*so agy made/);
  const before = agyCalls().length;
  assert.equal((await generate("ok", {}, { flow: "busy", codex: "ok" })).saved.provider, "codex");
  assert.equal(agyCalls().length, before);
}));

test("agy runs strict, in a folder of its own, without commands, web pages, MCP servers, credits, a cloud project or any key", () => withBoard(async ({ generate, agyCalls, agyRuns }) => {
  await generate("ok", { provider: "agy" }, {
    env: {
      OPENAI_API_KEY: "k", GEMINI_API_KEY: "g", GOOGLE_API_KEY: "g", ROBLOX_OPEN_CLOUD_API_KEY: "r", GH_TOKEN: "t",
      AGY_ADC_AUTH: "1", GOOGLE_GENAI_USE_VERTEXAI: "true", GOOGLE_CLOUD_PROJECT: "p", ANTIGRAVITY_LS_ADDRESS: "x", CLOUDSDK_CORE_PROJECT: "p",
    },
  });
  const [{ args, settings, cwd }] = agyRuns();
  assert.deepEqual(agyCalls().map((c) => c.keys), [[], []]);
  assert.deepEqual(agyCalls().map((c) => c.updates), [false, false], "no updater is left behind");
  assert.ok(!args.some((a) => a.includes("dangerously")));
  for (const flag of ["--no-server", "--disable-slash-commands"]) assert.ok(args.includes(flag), flag);
  assert.equal(args[args.indexOf("--print-timeout") + 1], "5m");
  const { permissions, ...rest } = settings;
  assert.deepEqual(rest, { agentMode: "", toolPermission: "strict", allowNonWorkspaceAccess: false, useG1Credits: false, modelProvider: "", gcp: {} });
  assert.deepEqual(permissions, { deny: ["command(*)", "execute_url(*)", "read_url(*)", "mcp(*)"] });
  assert.notEqual(cwd, process.cwd());
  assert.equal(existsSync(cwd), false, "its folder is removed");
}));

test("up to 3 PNG, JPEG or WebP board references go to agy, and nothing else does", () => withBoard(async ({ board, generate, agyRuns }) => {
  designSketch({ pixels: ["ab"], palette: { a: "#000", b: "#fff" }, scale: 4, name: "hero" }, { dir: board });
  saveRef({ bytes: Buffer.from("GIF89a\x01\x00\x01\x00\x00\x00\x00"), mime: "image/gif", name: "spin", source: "test", kind: "web" }, board);
  const { saved, text } = await generate("ok", { references: ["hero", "hero", "hero"] });
  assert.equal(saved?.provider, "agy", text);
  assert.deepEqual(agyRuns()[0].images, [true, true, true]);
  for (const references of [Array(4).fill("hero"), ["spin"]]) {
    const { r, text: why } = await generate("ok", { references, provider: "agy" });
    assert.equal(r.isError, true);
    assert.match(why, /at most 3 references \(PNG, JPEG or WebP\)/);
  }
  assert.match((await generate("ok", { references: [fileURLToPath(import.meta.url)] })).text, /not on the design board/);
  assert.equal(agyRuns().length, 1);
}));

test("an agy that can't make the image is an error that says why, never a switch to an API key", () => withBoard(async ({ generate, agyRuns }) => {
  const cases = [
    ["limit", /quota reached.*2026-12-28/],
    ["signed-out", /`agy login`.*\(agy is at .*node/i],
    ["cloud", /isn't signed in with a Google plan/],
    ["refused", /I can't make that picture/],
    ["asked", /it wanted a permission that it doesn't get here/],
    ["asked-two", /it wanted a permission that it doesn't get here/],
    ["asked-approval", /it wanted a permission that it doesn't get here/],
    ["no-status", /couldn't check its sign-in.*flag provided but not defined/],
    ["old", /flag provided but not defined/],
    ["odd-id", /made no image/],
  ];
  for (const [kind, why] of cases) {
    const before = agyRuns().length;
    const { r, text } = await generate(kind, {}, { env: { OPENAI_API_KEY: "k", GEMINI_API_KEY: "g" } });
    assert.equal(r.isError, true, kind);
    assert.match(text, /Codex.*usage limit/, `${kind}: Codex's cause is there too`);
    assert.match(text, why, kind);
    assert.match(text, /No API key was used\. Tell the user/, kind);
    assert.doesNotMatch(text, /player@example\.com|dangerously/, kind);
    if (["signed-out", "cloud", "no-status"].includes(kind)) assert.equal(agyRuns().length, before, `${kind} never starts a run`);
  }
  for (const kind of ["hang", "login-hang"]) {
    const { text } = await generate(kind, {}, { deps: { agyTimeoutMs: 1500 } });
    assert.match(text, /agy gave no answer/, kind);
  }
}));

test("without agy on this computer the error is Codex's alone, unless agy was named", () => withBoard(async ({ generate }) => {
  const none = await generate("ok", {}, { deps: { agy: null } });
  assert.equal(none.r.isError, true);
  assert.doesNotMatch(none.text, /agy/);
  assert.match((await generate("ok", { provider: "agy" }, { deps: { agy: null } })).text, /agy.*wasn't found/);
}));

test("findAgy looks in PATH, then where agy's installers put it", () => {
  const dir = mkdtempSync(join(tmpdir(), "gaxia-agy-find-"));
  try {
    const own = join(dir, ".gemini", "bin");
    const bin = join(dir, "bin");
    for (const d of [own, bin]) {
      mkdirSync(d, { recursive: true });
      for (const name of ["agy.exe", "agy"]) writeFileSync(join(d, name), "");
    }
    assert.deepEqual(findAgy({ PATH: bin, USERPROFILE: dir }, "win32"), { exe: join(bin, "agy.exe"), args: [] });
    assert.deepEqual(findAgy({ PATH: "", USERPROFILE: dir }, "win32"), { exe: join(own, "agy.exe"), args: [] });
    assert.deepEqual(findAgy({ PATH: "", HOME: dir }, "linux"), { exe: join(own, "agy"), args: [] });
    const local = join(dir, "local");
    const unix = join(dir, "unix");
    for (const [d, name] of [[join(local, "agy", "bin"), "agy.exe"], [join(unix, ".local", "bin"), "agy"]]) {
      mkdirSync(d, { recursive: true });
      writeFileSync(join(d, name), "");
    }
    assert.deepEqual(findAgy({ PATH: "", LOCALAPPDATA: local, USERPROFILE: join(dir, "none") }, "win32"), { exe: join(local, "agy", "bin", "agy.exe"), args: [] });
    assert.deepEqual(findAgy({ PATH: "", HOME: unix }, "darwin"), { exe: join(unix, ".local", "bin", "agy"), args: [] });
    assert.equal(findAgy({ PATH: "", HOME: join(dir, "none"), USERPROFILE: join(dir, "none") }, "linux"), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
