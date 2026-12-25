import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { designGenerate, designSketch, pickProvider, saveRef } from "../../lib/assets/design.mjs";

const fixture = (name) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));
const FLOW = fixture("fake-flow.mjs");
const WEBP = Buffer.from("UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoDAAIAAUAmJaQAA3AA/vz0AAA=", "base64");
const JPEG_SIZE = 285; // the picture the stand-in makes
const neverFetch = async () => { throw new Error("an image API was called"); };

// A design board of its own with both stand-ins: `flow` and `codex` pick their cases.
async function withBoard(fn) {
  const dir = mkdtempSync(join(tmpdir(), "gaxia-flow-test-"));
  const board = join(dir, "refs");
  const read = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
  const mark = join(dir, "local", "Roblox-MCP", "flow-refused.txt");
  const generate = async (flow, args = {}, { codex = "ok", env = {}, deps = {} } = {}) => {
    const r = await designGenerate({ prompt: "low-poly ice dragon", name: "dragon", ...args }, {
      dir: board,
      env: {
        ...process.env, ROBLOX_MCP_IMAGE_PROVIDER: "", ROBLOX_MCP_FLOW_CLI: FLOW, FAKE_FLOW: flow, FAKE_FLOW_LOG: join(dir, "flow"), LOCALAPPDATA: join(dir, "local"),
        CODEX_HOME: join(dir, "codex-home"), FAKE_CODEX: codex, FAKE_CODEX_LOG: join(dir, "codex"), ...env,
      },
      codex: { exe: process.execPath, args: [fixture("fake-codex.mjs")] }, agy: null, fetchImpl: neverFetch, ...deps,
    });
    const text = r.content[0].text;
    return { r, text, saved: r.isError ? undefined : JSON.parse(text).saved };
  };
  try {
    return await fn({ board, mark, generate, flowCalls: () => read("flow").filter((c) => c.event === "start"), flowLog: () => read("flow"), codexCalls: () => read("codex").filter((c) => c.args[0] === "exec") });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("Flow comes first once its program is set, with Codex behind it; a named provider stands alone", () => {
  const env = { ROBLOX_MCP_FLOW_CLI: "C:/tools/flow.mjs", OPENAI_API_KEY: "k", GEMINI_API_KEY: "g" };
  assert.deepEqual(pickProvider(undefined, env), { provider: "flow", script: "C:/tools/flow.mjs", backups: ["codex", "agy"] });
  assert.deepEqual(pickProvider("flow", env), { provider: "flow", script: "C:/tools/flow.mjs" });
  assert.deepEqual(pickProvider("codex", env), { provider: "codex" });
  assert.deepEqual(pickProvider(undefined, { ...env, ROBLOX_MCP_IMAGE_PROVIDER: "codex" }), { provider: "codex" });
  assert.equal(pickProvider(undefined, { ...env, ROBLOX_MCP_IMAGE_PROVIDER: "gemini" }).provider, "gemini");
  assert.match(pickProvider("flow", {}).error, /ROBLOX_MCP_FLOW_CLI/);
});

test("design generate saves the image Flow made, and Codex isn't started", () => withBoard(async ({ generate, flowCalls, codexCalls }) => {
  const { saved, r, text } = await generate("ok", { size: "1536x1024" });
  assert.equal(r.isError, undefined, text);
  assert.equal(saved.provider, "flow");
  assert.equal(saved.size, "3x2");
  assert.equal(saved.fallback, undefined);
  assert.equal(r.content[1].type, "image");
  const [call] = flowCalls();
  assert.deepEqual([call.cmd, call.input, call.size, call.count], ["image", "low-poly ice dragon", "1k", "1"]);
  assert.match(saved.file, /\.jpg$/);
  assert.equal(existsSync(call.out), false, "its folder is removed");
  assert.equal(codexCalls().length, 0);
}));

test("Flow gets the shape that was asked for, and so does Codex when it takes over, with the reference", () => withBoard(async ({ board, generate, flowCalls, codexCalls }) => {
  designSketch({ pixels: ["ab"], palette: { a: "#000", b: "#fff" }, scale: 4, name: "hero" }, { dir: board });
  const shapes = [[undefined, "1:1"], ["1024x1024", "1:1"], ["1536x1024", "3:2"], ["1024x1536", "2:3"]];
  for (const [size] of shapes) await generate("busy", { size, references: ["hero"] });
  assert.deepEqual(flowCalls().map((c) => c.ratio), shapes.map(([, ratio]) => ratio));
  codexCalls().forEach((c, i) => assert.ok(c.prompt.includes(shapes[i][1]), c.prompt));
  assert.deepEqual(codexCalls().map((c) => c.images), shapes.map(() => [true]));
}));

test("Flow never gets leave to spend credits, a key, or a prompt it could read as an option", () => withBoard(async ({ generate, flowCalls }) => {
  await generate("ok", {}, { env: { OPENAI_API_KEY: "k", GEMINI_API_KEY: "g", ROBLOX_OPEN_CLOUD_API_KEY: "r", GH_TOKEN: "t" } });
  await generate("ok", { prompt: "--yes" });
  await generate("ok", { prompt: "--out" });
  assert.deepEqual(flowCalls().map((c) => c.keys), flowCalls().map(() => []));
  const made = flowCalls().filter((c) => c.input !== null);
  assert.deepEqual(made.map((c) => [c.input, c.yes]), [["low-poly ice dragon", false]]);
}));

test("when Flow can't make it Codex does, and the result says why", () => withBoard(async ({ generate, codexCalls }) => {
  const cases = [
    ["credits", /12 เครดิต/],
    ["busy", /pid 4242/],
    ["signed-out", /locator\.click: Timeout 20000ms.*waiting for getByRole/],
    ["empty", /no picture/],
  ];
  for (const [kind, why] of cases) {
    const { saved, text } = await generate(kind);
    assert.equal(saved?.provider, "codex", text);
    assert.match(saved.fallback, why, kind);
    assert.match(saved.fallback, /Tell the user/, kind);
    assert.doesNotMatch(saved.fallback, /ภาพหน้าจอ|window\.png|\u001b/, `${kind}: the screenshot is gone with the folder`);
  }
  const missing = await generate("ok", {}, { env: { ROBLOX_MCP_FLOW_CLI: fixture("no-such-flow.mjs") } });
  assert.match(missing.saved.fallback, /ROBLOX_MCP_FLOW_CLI.*no-such-flow/);
  const hung = await generate("hang", {}, { deps: { flowTimeoutMs: 1000 } });
  assert.match(hung.saved.fallback, /no answer/);
  assert.equal(codexCalls().length, cases.length + 2);
}));

test("when neither can make it the error gives both causes; a named Flow has no backup", () => withBoard(async ({ generate, codexCalls }) => {
  const both = await generate("credits", {}, { codex: "limit" });
  assert.equal(both.r.isError, true);
  assert.match(both.text, /Flow.*12 เครดิต.*Codex.*usage limit/);
  assert.match(both.text, /No API key was used\. Tell the user/);
  const before = codexCalls().length;
  const named = await generate("credits", { provider: "flow" });
  assert.equal(named.r.isError, true);
  assert.match(named.text, /12 เครดิต.*Tell the user/);
  assert.equal(codexCalls().length, before);
}));

test("one PNG, JPEG or WebP from the board goes to Flow; more, or another kind, goes to Codex", () => withBoard(async ({ board, generate, flowCalls, codexCalls }) => {
  for (const name of ["hero", "villain"]) designSketch({ pixels: ["ab"], palette: { a: "#000", b: "#fff" }, scale: 4, name }, { dir: board });
  saveRef({ bytes: Buffer.from("GIF89a\x01\x00\x01\x00\x00\x00\x00"), mime: "image/gif", name: "spin", source: "test", kind: "web" }, board);
  saveRef({ bytes: WEBP, mime: "image/webp", name: "mood", source: "test", kind: "web" }, board);
  const one = await generate("ok", { name: "made", references: ["hero"] });
  assert.equal(one.saved?.provider, "flow", one.text);
  assert.equal((await generate("ok", { references: ["made"] })).saved?.provider, "flow", "a JPEG");
  assert.equal((await generate("ok", { references: ["mood"] })).saved?.provider, "flow", "a WebP");
  assert.deepEqual(flowCalls().map((c) => c.refBytes), [readFileSync(join(board, "hero.png")).length, JPEG_SIZE, WEBP.length]);
  for (const references of [["hero", "villain"], ["spin"]]) {
    const { saved, text } = await generate("ok", { references });
    assert.equal(saved?.provider, "codex", text);
    assert.match(saved.fallback, /one reference/);
  }
  assert.equal(flowCalls().length, 3);
  const other = await generate("ok", { references: [fileURLToPath(import.meta.url)] });
  assert.equal(other.r.isError, true);
  assert.match(other.text, /not on the design board/);
  assert.equal(flowCalls().length, 3);
  assert.equal(codexCalls().length, 2);
}));

test("images asked for together go through Flow one at a time", () => withBoard(async ({ generate, flowLog }) => {
  const all = await Promise.all(["a", "b", "c"].map((name) => generate("ok", { name })));
  assert.deepEqual(all.map((g) => g.saved?.provider), ["flow", "flow", "flow"]);
  assert.deepEqual(flowLog().map((c) => c.event), ["start", "end", "start", "end", "start", "end"]);
}));

test("a picture that Flow can't take goes to Codex without waiting for Flow's queue", () => withBoard(async ({ board, generate }) => {
  for (const name of ["hero", "villain"]) designSketch({ pixels: ["ab"], palette: { a: "#000", b: "#fff" }, scale: 4, name }, { dir: board });
  const order = [];
  const slow = generate("hang", { provider: "flow" }, { deps: { flowTimeoutMs: 5000 } }).then(() => order.push("slow"));
  await generate("ok", { references: ["hero", "villain"] }).then(() => order.push("two references"));
  await slow;
  assert.deepEqual(order, ["two references", "slow"]);
}));

test("after Flow refuses, no session tries it again for a day", () => withBoard(async ({ board, mark, generate, flowCalls }) => {
  const together = await Promise.all(["a", "b", "c"].map((name) => generate("refused", { name })));
  for (const { saved, text } of together) assert.match(saved?.fallback ?? text, /กิจกรรมที่ผิดปกติ.*Leave Flow alone/);
  assert.equal(flowCalls().length, 1, "the ones that were waiting don't ask it either");
  const quiet = async (args, options) => {
    const { saved, text } = await generate("ok", args, options);
    assert.match(saved?.fallback ?? text, /กิจกรรมที่ผิดปกติ.*Leave Flow alone, in the browser too, until \d{4}-/);
    assert.equal(flowCalls().length, 1);
  };
  await quiet({});
  await quiet({ provider: "flow" });
  await quiet({}, { deps: { dir: join(board, "..", "another-board") } });
  const hoursAgo = (h) => utimesSync(mark, Date.now() / 1000 - h * 3600, Date.now() / 1000 - h * 3600);
  hoursAgo(23.5);
  await quiet({});
  hoursAgo(24.5);
  assert.equal((await generate("ok")).saved.provider, "flow");
}));

test("a refusal counts wherever it stands in the output, and also when the program then hangs", async () => {
  const thai = /กิจกรรมที่ผิดปกติ/;
  for (const [kind, reason, deps] of [["refused-late", thai], ["refused-stdout", /unusual activity/], ["refused-hang", thai, { flowTimeoutMs: 5000 }]]) {
    await withBoard(async ({ mark, generate }) => {
      const { saved } = await generate(kind, {}, { deps });
      assert.match(saved.fallback, reason, kind);
      assert.equal(existsSync(mark), true, kind);
    });
  }
});

test("a prompt with words the program reads as a refusal or a price goes to Codex and pauses nothing", () => withBoard(async ({ mark, generate, flowCalls }) => {
  for (const words of ["Daily Limit 0/5", "Unusual activity", "กิจกรรมผิดปกติ", "ขีดจำกัดรายวัน", "ครบโควต้า", "500 credits", "ใช้ 20 เครดิต", "เครดิต 12"]) {
    const { saved, text } = await generate("ok", { prompt: `shop popup with a "${words}" label` });
    assert.equal(saved?.provider, "codex", text);
    assert.match(saved.fallback, /the prompt says/);
  }
  assert.equal(flowCalls().length, 0);
  assert.equal(existsSync(mark), false);
}));
