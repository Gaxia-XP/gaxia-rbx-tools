import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { crc32, parseColor, renderPixels, renderShapes, imageSize, sniffImageType, encodePng } from "../../lib/studio/png.mjs";
import {
  isPrivateAddress, assertPublicUrl, safeFetch, extractImageUrls, slug, pickProvider,
  buildOpenAIRequest, buildGeminiRequest, designFetch, designSketch, designList, designShow, designGenerate, refsDir,
} from "../../lib/assets/design.mjs";

const tmp = () => mkdtempSync(join(tmpdir(), "gaxia-rbx-tools-design-"));

// ── png ────────────────────────────────────────────────────────────────────
test("crc32 matches the standard check value", () => {
  assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
});

test("parseColor handles hex, short hex, alpha, names, and 0-1 / 0-255 lists", () => {
  assert.deepEqual(parseColor("#ff8800"), [255, 136, 0, 255]);
  assert.deepEqual(parseColor("#f80"), [255, 136, 0, 255]);
  assert.deepEqual(parseColor("#ff880080"), [255, 136, 0, 128]);
  assert.deepEqual(parseColor("white"), [255, 255, 255, 255]);
  assert.deepEqual(parseColor("transparent"), [0, 0, 0, 0]);
  assert.deepEqual(parseColor([255, 0, 0]), [255, 0, 0, 255]);
  assert.deepEqual(parseColor([1, 0.5, 0]), [255, 128, 0, 255]);
  assert.equal(parseColor("nope"), null);
  assert.equal(parseColor([1, 2]), null);
});

test("encodePng writes a PNG that imageSize and sniffImageType read back", () => {
  const png = encodePng(3, 2, new Uint8Array(3 * 2 * 4).fill(255));
  assert.equal(sniffImageType(png), "image/png");
  assert.deepEqual(imageSize(png), { width: 3, height: 2 });
});

test("renderPixels scales pixel art and reports unknown palette keys", () => {
  const r = renderPixels(["ab.", "ba?"], { a: "#000000", b: "#ffffff" }, 4);
  assert.deepEqual(r.grid, { width: 3, height: 2 });
  assert.deepEqual(imageSize(r.png), { width: 12, height: 8 });
  assert.deepEqual(r.unknown, ["?"]);
  assert.throws(() => renderPixels([], {}), /non-empty/);
});

test("renderShapes draws every shape type and reports bad ones", () => {
  const r = renderShapes([
    { type: "rect", x: 10, y: 10, w: 100, h: 50, fill: "#3b82f6", r: 8 },
    { type: "circle", x: 200, y: 100, r: 30, stroke: "red", width: 3 },
    { type: "ellipse", x: 100, y: 200, rx: 40, ry: 20, fill: "green" },
    { type: "line", x: 0, y: 0, x2: 256, y2: 256 },
    { type: "polygon", points: [[10, 250], [60, 200], [110, 250]], fill: "orange" },
    { type: "text", x: 20, y: 20, text: "PLAY", size: 14, fill: "white" },
    { type: "star" },
  ], { width: 256, height: 256, background: "#1e293b" });
  assert.deepEqual(imageSize(r.png), { width: 256, height: 256 });
  assert.equal(r.problems.length, 1);
  assert.match(r.problems[0], /unknown type star/);
});

// ── network guard ──────────────────────────────────────────────────────────
test("isPrivateAddress covers loopback, private, link-local, CGNAT, and IPv6 ranges", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.1.1", "100.64.0.1", "0.0.0.0", "::1", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "224.0.0.1", "198.18.0.1", "240.0.0.1"]) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ["8.8.8.8", "172.32.0.1", "93.184.216.34", "2606:4700::1111"]) assert.equal(isPrivateAddress(ip), false, ip);
});

test("isPrivateAddress sees IPv4 hidden inside IPv6 addresses", () => {
  // new URL("http://[::ffff:127.0.0.1]/") normalizes the host to ::ffff:7f00:1.
  for (const ip of ["::", "::ffff:7f00:1", "::ffff:a00:1", "::7f00:1", "64:ff9b::7f00:1", "2002:c0a8:101::", "2001::1", "ff02::1"]) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ["::ffff:8.8.8.8", "::ffff:808:808", "64:ff9b::808:808", "2002:808:808::1"]) assert.equal(isPrivateAddress(ip), false, ip);
  assert.equal(isPrivateAddress("not-an-ip"), true);
});

test("assertPublicUrl refuses local targets and non-http schemes", async () => {
  const publicResolver = async () => [{ address: "93.184.216.34" }];
  const privateResolver = async () => [{ address: "10.0.0.5" }];
  await assert.doesNotReject(assertPublicUrl("https://example.com/a.png", publicResolver));
  await assert.rejects(assertPublicUrl("https://evil.example/a.png", privateResolver), /private\/local/);
  await assert.rejects(assertPublicUrl("http://localhost:8765/poll", publicResolver), /local address/);
  await assert.rejects(assertPublicUrl("http://127.0.0.1:8765/", publicResolver), /private\/local/);
  await assert.rejects(assertPublicUrl("http://[::ffff:127.0.0.1]:8765/", publicResolver), /private\/local/);
  await assert.rejects(assertPublicUrl("http://2130706433:8765/", publicResolver), /private\/local/); // 127.0.0.1
  await assert.rejects(assertPublicUrl("file:///etc/passwd", publicResolver), /only http and https/);
  await assert.rejects(assertPublicUrl("not a url", publicResolver), /not a valid URL/);
});

function fakeFetch(routes) {
  return async (url) => {
    const r = routes[url];
    if (!r) return new Response("missing", { status: 404 });
    if (r.redirect) return new Response(null, { status: 302, headers: { location: r.redirect } });
    return new Response(r.body, { status: 200, headers: { "content-type": r.type || "application/octet-stream" } });
  };
}
const resolver = async (host) => [{ address: host === "internal.test" ? "192.168.0.10" : "93.184.216.34" }];

test("safeFetch checks the address it connects to (no second DNS answer to rebind to)", async () => {
  let lookups = 0;
  const rebinding = async () => { lookups++; return [{ address: "127.0.0.1" }]; };
  await assert.rejects(safeFetch("http://rebind.test:9/x", { resolver: rebinding, timeoutMs: 5000 }), /private\/local.*127\.0\.0\.1/);
  assert.equal(lookups, 1); // resolved once, by the socket itself
  const never = async () => { throw new Error("must not resolve an IP literal"); };
  await assert.rejects(safeFetch("http://[::ffff:7f00:1]:9/", { resolver: never }), /private\/local/);
});

// A body that never ends and ignores abort signals.
const endless = (chunk = 16, everyMs = 10) => new ReadableStream({
  async pull(controller) {
    await new Promise((r) => setTimeout(r, everyMs));
    controller.enqueue(new Uint8Array(chunk));
  },
});

test("safeFetch's timeout covers the body, and the size cap applies while it streams", async () => {
  const slow = async () => new Response(endless(), { status: 200, headers: { "content-type": "image/png" } });
  const t0 = Date.now();
  await assert.rejects(safeFetch("https://site.test/slow.png", { fetchImpl: slow, resolver, timeoutMs: 200 }), /took longer than/);
  assert.ok(Date.now() - t0 < 3000, "the timeout ended the read");
  const flood = async () => new Response(endless(4096, 1), { status: 200 });
  await assert.rejects(safeFetch("https://site.test/flood", { fetchImpl: flood, resolver, maxBytes: 20_000, timeoutMs: 10_000 }), /larger than 20000/);
});

test("safeFetch re-checks every redirect hop", async () => {
  const fetchImpl = fakeFetch({ "https://site.test/go": { redirect: "http://internal.test/secret" } });
  await assert.rejects(safeFetch("https://site.test/go", { fetchImpl, resolver }), /private\/local/);
  const big = fakeFetch({ "https://site.test/big": { body: Buffer.alloc(2000) } });
  await assert.rejects(safeFetch("https://site.test/big", { fetchImpl: big, resolver, maxBytes: 1000 }), /larger than/);
});

test("extractImageUrls prefers og:image, takes the largest srcset entry, and skips icons", () => {
  const html = `
    <meta property="og:image" content="/hero.jpg">
    <img src="/favicon.png"><img src="data:image/png;base64,xx"><img src="/logo.svg">
    <img width="32" height="32" src="/tiny.png">
    <img srcset="/s-480.jpg 480w, /s-1200.jpg 1200w" src="/s-480.jpg">
    <img src="/art.png">`;
  assert.deepEqual(extractImageUrls(html, "https://site.test/page", 5), [
    "https://site.test/hero.jpg", "https://site.test/s-1200.jpg", "https://site.test/art.png",
  ]);
});

// ── design actions (local board) ───────────────────────────────────────────
const PNG = renderPixels(["a"], { a: "#ff0000" }, 2).png;

test("design fetch saves a direct image and shows it", async () => {
  const dir = tmp();
  try {
    const fetchImpl = fakeFetch({ "https://site.test/castle.png": { body: PNG, type: "image/png" } });
    const r = await designFetch({ url: "https://site.test/castle.png", note: "mood" }, { dir, fetchImpl, resolver });
    assert.equal(r.isError, undefined);
    const info = JSON.parse(r.content[0].text);
    assert.equal(info.saved[0].name, "castle");
    assert.equal(info.saved[0].note, "mood");
    assert.equal(r.content[1].type, "image");
    assert.ok(existsSync(info.saved[0].file));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("design fetch pulls the main images out of a page", async () => {
  const dir = tmp();
  try {
    const fetchImpl = fakeFetch({
      "https://site.test/gallery": { body: '<meta property="og:image" content="/a.png"><img src="/b.png">', type: "text/html" },
      "https://site.test/a.png": { body: PNG, type: "image/png" },
      "https://site.test/b.png": { body: PNG, type: "image/png" },
    });
    const r = await designFetch({ url: "https://site.test/gallery", name: "ui ref" }, { dir, fetchImpl, resolver });
    const info = JSON.parse(r.content[0].text);
    assert.deepEqual(info.saved.map((s) => s.name), ["ui-ref", "ui-ref-2"]);
    assert.equal(r.content.filter((c) => c.type === "image").length, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("design sketch, list, and show round-trip through the manifest", () => {
  const dir = tmp();
  try {
    const s = designSketch({ pixels: ["ab", "ba"], palette: { a: "#000", b: "#fff" }, scale: 8, name: "Checker", note: "test" }, { dir });
    const saved = JSON.parse(s.content[0].text).saved;
    assert.equal(saved.name, "checker");
    assert.equal(saved.size, "16x16");
    const again = designSketch({ shapes: [{ type: "rect", x: 1, y: 1, w: 5, h: 5 }], width: 32, height: 32, name: "Checker" }, { dir });
    assert.equal(JSON.parse(again.content[0].text).saved.name, "checker-2");
    const list = JSON.parse(designList({ dir }).content[0].text);
    assert.equal(list.count, 2);
    const show = designShow({ name: "checker" }, { dir });
    assert.equal(show.content[1].type, "image");
    assert.equal(designShow({ name: "nope" }, { dir }).isError, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("design generate picks a provider from the keys and saves the concept", async () => {
  assert.equal(pickProvider(undefined, { OPENAI_API_KEY: "k" }).provider, "openai");
  assert.equal(pickProvider(undefined, { GEMINI_API_KEY: "g" }).provider, "gemini");
  assert.equal(pickProvider("gemini", { OPENAI_API_KEY: "k", GEMINI_API_KEY: "g" }).provider, "gemini");
  assert.match(pickProvider("openai", {}).error, /OPENAI_API_KEY/);
  assert.match(pickProvider(undefined, {}).error, /no image provider/);
  assert.equal(buildOpenAIRequest("castle", "1536x1024", {}).body.size, "1536x1024");
  const g = buildGeminiRequest("castle", "1024x1536", [{ mime: "image/png", bytes: PNG }], {});
  assert.equal(g.body.contents[0].parts.length, 2);
  assert.match(g.body.contents[0].parts[1].text, /portrait/);

  const dir = tmp();
  try {
    const fetchImpl = async () => new Response(JSON.stringify({ data: [{ b64_json: PNG.toString("base64") }] }), { status: 200 });
    const r = await designGenerate({ prompt: "low-poly castle, front view", name: "castle" }, { dir, env: { OPENAI_API_KEY: "k" }, fetchImpl });
    const saved = JSON.parse(r.content[0].text).saved;
    assert.equal(saved.provider, "openai");
    assert.equal(r.content[1].type, "image");
    const none = await designGenerate({ prompt: "x" }, { dir, env: {}, fetchImpl });
    assert.equal(none.isError, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("design generate's default models are current, and the env vars override them", () => {
  assert.equal(buildOpenAIRequest("castle", undefined, {}).body.model, "gpt-image-2.6-flare");
  assert.match(buildGeminiRequest("castle", undefined, [], {}).url, /\/models\/gemini-nano-banana-3:generateContent$/);
  assert.equal(buildOpenAIRequest("castle", undefined, { ROBLOX_MCP_OPENAI_IMAGE_MODEL: "o-x" }).body.model, "o-x");
  assert.match(buildGeminiRequest("castle", undefined, [], { ROBLOX_MCP_GEMINI_IMAGE_MODEL: "g-x" }).url, /\/models\/g-x:/);
});

test("design generate says which model is retired or unknown, how to change it, and to tell the user", async () => {
  const run = (env, status, error) => designGenerate({ prompt: "castle" }, {
    dir: "unused", env, fetchImpl: async () => new Response(JSON.stringify({ error }), { status }),
  });
  const openai = { OPENAI_API_KEY: "k", ROBLOX_MCP_OPENAI_IMAGE_MODEL: "old-o" };
  const gemini = { GEMINI_API_KEY: "g", ROBLOX_MCP_GEMINI_IMAGE_MODEL: "old-g" };
  for (const [env, status, error, model, envVar] of [
    [openai, 404, { code: "model_not_found", message: "The model 'old-o' does not exist." }, /old-o/, /ROBLOX_MCP_OPENAI_IMAGE_MODEL/],
    [openai, 400, { code: "invalid_value", param: "model", message: "Invalid value." }, /old-o/, /ROBLOX_MCP_OPENAI_IMAGE_MODEL/],
    [openai, 400, { message: "The model has been deprecated." }, /old-o/, /ROBLOX_MCP_OPENAI_IMAGE_MODEL/],
    [gemini, 404, { status: "NOT_FOUND", message: "Not found for API version v1beta." }, /old-g/, /ROBLOX_MCP_GEMINI_IMAGE_MODEL/],
  ]) {
    const r = await run(env, status, error);
    assert.equal(r.isError, true);
    const said = r.content[0].text;
    assert.ok(said.includes(error.message), said); // the provider's own words stay
    assert.match(said, model);
    assert.match(said, envVar);
    assert.match(said, /tell the user/i);
  }
  for (const [env, status, error] of [
    [openai, 401, { code: "invalid_api_key", message: "Incorrect API key." }],
    [openai, 400, { code: "moderation_blocked", message: "Blocked by the safety system." }],
    [gemini, 429, { status: "RESOURCE_EXHAUSTED", message: "Quota exceeded for model old-g." }],
  ]) {
    assert.doesNotMatch((await run(env, status, error)).content[0].text, /_IMAGE_MODEL/, error.message);
  }
});

test("design generate skips Gemini's thought parts and saves the final image", async () => {
  const dir = tmp();
  try {
    const draft = renderPixels(["a"], { a: "#0000ff" }, 3).png;
    const image = (bytes) => ({ inlineData: { mimeType: "image/png", data: bytes.toString("base64") } });
    const parts = [{ thought: true, text: "planning" }, { thought: true, ...image(draft) }, { text: "Done." }, image(PNG)];
    const fetchImpl = async () => new Response(JSON.stringify({ candidates: [{ content: { parts } }] }), { status: 200 });
    const r = await designGenerate({ prompt: "castle" }, { dir, env: { GEMINI_API_KEY: "g" }, fetchImpl });
    const saved = JSON.parse(r.content[0].text).saved;
    assert.equal(saved.size, "2x2");
    assert.equal(saved.model_note, "Done.");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("design generate only sends images saved on the board to the provider", async () => {
  const dir = tmp();
  try {
    designSketch({ pixels: ["ab"], palette: { a: "#000", b: "#fff" }, scale: 4, name: "hero" }, { dir });
    const secret = join(dir, "token.txt");
    writeFileSync(secret, "sk-not-an-image");
    const sent = [];
    const fetchImpl = async (_url, init) => {
      sent.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: PNG.toString("base64") } }] } }] }), { status: 200 });
    };
    const env = { GEMINI_API_KEY: "g" };
    for (const ref of [secret, join(tmpdir(), "elsewhere.png"), "nope"]) {
      const r = await designGenerate({ prompt: "castle", references: [ref] }, { dir, env, fetchImpl });
      assert.equal(r.isError, true, ref);
      assert.match(r.content[0].text, /not on the design board/);
    }
    assert.equal(sent.length, 0);
    const ok = await designGenerate({ prompt: "castle", references: ["hero"] }, { dir, env, fetchImpl });
    assert.equal(ok.isError, undefined);
    assert.equal(sent[0].contents[0].parts[0].inlineData.mimeType, "image/png");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("refsDir honours ROBLOX_MCP_REFS_DIR, then LOCALAPPDATA", () => {
  assert.equal(refsDir({ ROBLOX_MCP_REFS_DIR: "/tmp/refs" }), resolve("/tmp/refs")); // C:\tmp\refs on Windows
  assert.equal(refsDir({ LOCALAPPDATA: "/data" }), join("/data", "Roblox-MCP", "refs"));
  assert.equal(slug("Hello, World!"), "hello-world");
  assert.equal(slug("", "fallback"), "fallback");
});
