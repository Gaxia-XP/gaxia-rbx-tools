import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spriteLayout, gridScale, flipbookPlan } from "../../../skills/pixel-fx/scripts/lib/layout.mjs";
import { unionBox, crop, padToCenter, upscale, bleed } from "../../../skills/pixel-fx/scripts/lib/pixels.mjs";
import { prepareFrames, buildSprite, buildFlipbook, calibrationSheet, CAL_COLORS, encodePage } from "../../../skills/pixel-fx/scripts/lib/sheets.mjs";
import { imageSize } from "../../lib/studio/png.mjs";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname, parse } from "node:path";
import { readManifest, upsertAsset, recordUpload, readComposeManifest, writeComposeManifest, unverifiedWarnings, defaultName, checkName, pageClash, SCHEMA } from "../../../skills/pixel-fx/scripts/lib/manifest.mjs";
import { sheetsModule } from "../../../skills/pixel-fx/scripts/lib/luau.mjs";
import { pixelfxPaths, setup, ensureStage, assertReady, customId, isBodySource, flipbookHint, loadFx, withStageLock, PIXELFX_SHA } from "../../../skills/pixel-fx/scripts/lib/pixelfx.mjs";

const RED = [255, 0, 0, 255], BLUE = [0, 0, 255, 255];
function img(w, h, pixels) {
  const a = new Uint8ClampedArray(w * h * 4);
  for (const [x, y, c] of pixels) a.set(c, (y * w + x) * 4);
  return a;
}
const px = (rgba, w, x, y) => [...rgba.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)];

test("spriteLayout: crit-hit cells fit one page (obby's 1080x816 sheet overflowed)", () => {
  assert.deepEqual(spriteLayout(216, 136, 27), { cols: 4, rows: 7, framesPerPage: 27, pages: 1, pageW: 864, pageH: 952, lastPageH: 952, warnings: [] });
});
test("spriteLayout: ties on area go to the squarer page", () => {
  const l = spriteLayout(100, 50, 10);
  assert.equal(l.cols, 2); assert.equal(l.rows, 5);
});
test("spriteLayout: pages, last page height, warning above 4 pages", () => {
  const four = spriteLayout(100, 100, 360);
  assert.deepEqual([four.framesPerPage, four.pages, four.lastPageH, four.warnings.length], [100, 4, 600, 0]);
  const five = spriteLayout(100, 100, 401);
  assert.equal(five.pages, 5); assert.match(five.warnings[0], /5 pages.*--fps/);
});
test("spriteLayout: a cell over 1024 throws", () => assert.throws(() => spriteLayout(1100, 50, 3), /over 1024/));
test("gridScale", () => assert.deepEqual([gridScale(4, 40), gridScale(4, 10), gridScale(2, 300), gridScale(2, 600)], [6, 8, 1, 0]));
test("flipbookPlan: one-shot 40x40", () => {
  const p = flipbookPlan({ w: 40, h: 40, duration: 0.9, loop: false, naturalFrames: 28 });
  assert.deepEqual([p.grid, p.cells, p.k, p.sheet, p.cellPx, p.soft], [4, 16, 6, 1024, 256, false]);
  assert.ok(Math.abs(p.fps - 16 / 0.9) < 1e-9); assert.equal(p.framerate, 17.78); // rounded to 2 dp, <= 30
});
test("flipbookPlan: small art stops at k = 8 on a 512 sheet", () => {
  const p = flipbookPlan({ w: 10, h: 10, duration: 0.9, loop: false, naturalFrames: 28 });
  assert.deepEqual([p.cells, p.k, p.sheet, p.cellPx], [16, 8, 512, 128]);
});
test("flipbookPlan: loop 24x24", () => {
  const p = flipbookPlan({ w: 24, h: 24, duration: 1.2, loop: true, naturalFrames: 36 });
  assert.deepEqual([p.grid, p.cells, p.k, p.sheet], [4, 16, 8, 1024]);
});
test("flipbookPlan: a loop over 30 fps drops to the next N; explicit --frames over the cap throws", () => {
  const p = flipbookPlan({ w: 10, h: 10, duration: 0.5, loop: true, naturalFrames: 40 });
  assert.equal(p.cells, 4); assert.equal(p.fps, 8); assert.match(p.warnings[0], /30/);
  assert.throws(() => flipbookPlan({ w: 10, h: 10, duration: 0.4, loop: true, naturalFrames: 12, frames: 16 }), /30 fps.*--frames 4/);
});
test("flipbookPlan: explicit 64 cells on a one-shot (framerate capped, OneShot ignores it)", () => {
  const p = flipbookPlan({ w: 20, h: 20, duration: 0.9, loop: false, naturalFrames: 28, frames: 64 });
  assert.deepEqual([p.grid, p.cells, p.k, p.framerate], [8, 64, 6, 30]);
});
test("flipbookPlan: too big -> refuse, soft only with allowSoft", () => {
  assert.throws(() => flipbookPlan({ w: 300, h: 200, duration: 0.9, loop: false, naturalFrames: 28 }), /too big for a crisp flipbook: export as sprite, or pass --allow-soft/);
  const s = flipbookPlan({ w: 300, h: 200, duration: 0.9, loop: false, naturalFrames: 28, allowSoft: true });
  assert.deepEqual([s.grid, s.cells, s.k, s.sheet, s.soft], [2, 4, 1, 1024, true]);
  assert.throws(() => flipbookPlan({ w: 600, h: 100, duration: 1, loop: false, naturalFrames: 30, allowSoft: true }), /too big for a flipbook/);
});
test("flipbookPlan: fewer than 4 natural frames still makes 4 cells", () => {
  assert.equal(flipbookPlan({ w: 8, h: 8, duration: 0.1, loop: false, naturalFrames: 3 }).cells, 4);
});

test("unionBox grows 1 px around every frame's pixels", () => {
  assert.deepEqual(unionBox([img(6, 6, [[2, 2, RED]]), img(6, 6, [[3, 4, RED]])], 6, 6), { x: 1, y: 1, w: 4, h: 5 });
  assert.equal(unionBox([img(4, 4, [])], 4, 4), null);
});
test("crop pads outside the source with transparency", () => {
  const out = crop(img(2, 2, [[0, 0, RED], [1, 0, RED], [0, 1, RED], [1, 1, RED]]), 2, 2, { x: -1, y: -1, w: 4, h: 4 });
  assert.deepEqual(px(out, 4, 1, 1), RED); assert.equal(px(out, 4, 0, 0)[3], 0); assert.equal(px(out, 4, 3, 3)[3], 0);
});
test("padToCenter puts the pivot in the middle", () => {
  const r = padToCenter(img(10, 8, [[0, 0, RED]]), 10, 8, 3, 6);
  assert.deepEqual([r.w, r.h, r.px, r.py], [14, 12, 7, 6]); assert.deepEqual(px(r.rgba, 14, 4, 0), RED);
});
test("upscale is nearest neighbour", () => {
  const out = upscale(img(2, 1, [[0, 0, RED], [1, 0, BLUE]]), 2, 1, 3);
  assert.deepEqual([px(out, 6, 2, 2), px(out, 6, 3, 0)], [RED, BLUE]);
});
test("bleed colours transparent pixels from the nearest opaque one and keeps alpha", () => {
  const src = img(4, 1, [[0, 0, RED], [3, 0, BLUE]]), out = bleed(src, 4, 1);
  assert.deepEqual([px(out, 4, 1, 0), px(out, 4, 2, 0)], [[255, 0, 0, 0], [0, 0, 255, 0]]);
  for (let i = 3; i < src.length; i += 4) assert.equal(out[i], src[i]);
  assert.deepEqual([...bleed(img(3, 3, []), 3, 3)], [...img(3, 3, [])]);
});
test("prepareFrames drops an empty last one-shot frame only, and shifts the pivot", () => {
  const render = (last) => ({ w: 10, h: 10, fps: 30, n: 3, frames: [{ clear: img(10, 10, [[4, 4, RED]]) }, { clear: img(10, 10, [[5, 5, RED]]) }, { clear: last }] });
  const a = prepareFrames(render(img(10, 10, [])), { loop: false, origin: [5, 5], anchor: "pivot" });
  assert.equal(a.frames.length, 2); assert.deepEqual([a.w, a.h, a.pivotX, a.pivotY], [4, 4, 2, 2]);
  assert.equal(prepareFrames(render(img(10, 10, [[6, 6, RED]])), { loop: false, origin: [5, 5], anchor: "pivot" }).frames.length, 3);
  assert.equal(prepareFrames(render(img(10, 10, [])), { loop: false, origin: [5, 5], anchor: "pivot", keepLast: true }).frames.length, 3);
  assert.throws(() => prepareFrames({ w: 2, h: 2, fps: 30, n: 1, frames: [{ clear: img(2, 2, []) }] }, { loop: true, origin: [1, 1], anchor: "pivot" }), /draws nothing/);
});
test("buildSprite copies opaque pixels unchanged (straight alpha) and stays within 1024", () => {
  const { pages, geometry } = buildSprite(prepared27, { fps: 30, loop: false });
  assert.deepEqual([pages.length, geometry.cols, geometry.framesPerPage], [1, 4, 27]);
  for (let i = 0; i < 27; i++) for (const [x, y] of samplePoints(i)) {
    const cx = (i % 4) * 216 + x, cy = Math.floor(i / 4) * 136 + y;
    assert.deepEqual(px(pages[0].rgba, pages[0].w, cx, cy), px(prepared27.frames[i], 216, x, y)); // incl. the 50% pixel's RGB
  }
  assert.ok(pages.every((p) => p.w <= 1024 && p.h <= 1024));
});
test("buildFlipbook centres k-scaled art in row-major cells with a transparent gutter", () => {
  const prep = { frames: Array.from({ length: 16 }, () => img(10, 10, [[0, 0, RED]])), w: 10, h: 10, pivotX: 5, pivotY: 5 };
  const { page, geometry } = buildFlipbook(prep, flipbookPlan({ w: 10, h: 10, duration: 0.9, loop: false, naturalFrames: 28 }));
  assert.deepEqual([page.w, geometry.k, geometry.cellPx], [512, 8, 128]);
  assert.deepEqual(px(page.rgba, 512, 24, 24), RED); assert.deepEqual(px(page.rgba, 512, 31, 31), RED);
  assert.equal(px(page.rgba, 512, 23, 24)[3], 0);
  assert.deepEqual(px(page.rgba, 512, 128 + 24, 128 + 24), RED); // frame 5 = row 1, col 1
});
test("buildFlipbook re-checks the scale for the prepared size (R2)", () => {
  const plan = flipbookPlan({ w: 10, h: 10, duration: 0.9, loop: false, naturalFrames: 28 });
  const big = (side) => ({ frames: [img(side, side, [[0, 0, RED]])], w: side, h: side, pivotX: 0, pivotY: 0 });
  assert.throws(() => buildFlipbook(big(200), plan), /too big for a crisp flipbook: export as sprite, or pass --allow-soft/);
  assert.throws(() => buildFlipbook(big(300), plan), /too big for a flipbook/);
});
test("calibrationSheet numbers 16 cells row-major", () => {
  const c = calibrationSheet(4, 512);
  assert.deepEqual([c.w, c.h], [512, 512]); assert.deepEqual(px(c.rgba, 512, 4, 4), CAL_COLORS[0]);
  assert.deepEqual(px(c.rgba, 512, 3 * 128 + 4, 4), CAL_COLORS[3]); assert.equal(new Set(CAL_COLORS.map(String)).size, 16);
});
test("encodePage returns a PNG of the page's size and a stable sha256", () => {
  const p = { rgba: img(3, 2, [[0, 0, RED]]), w: 3, h: 2 }, a = encodePage(p);
  assert.deepEqual(imageSize(a.png), { width: 3, height: 2 }); assert.match(a.sha256, /^[0-9a-f]{64}$/); assert.equal(encodePage(p).sha256, a.sha256);
});

function samplePoints(i) { return [[i, 2 * i], [i + 1, 2 * i]]; }
const prepared27 = {
  frames: Array.from({ length: 27 }, (_, i) => img(216, 136, [[i, 2 * i, [i, 100, 200, 255]], [i + 1, 2 * i, [10, 20, 30, 128]]])),
  w: 216, h: 136, pivotX: 84, pivotY: 106,
};

// ---- manifest and Luau data module ----

const tmp = mkdtempSync(join(tmpdir(), "pixelfx-manifest-"));
after(() => rmSync(tmp, { recursive: true, force: true }));
let tmpN = 0;
function writeTmp(obj) { const p = join(tmp, `f${tmpN++}.json`); writeFileSync(p, JSON.stringify(obj)); return p; }
const FIXTURE = new URL("../fixtures/pixel-fx/manifest.json", import.meta.url);
const EXAMPLE = new URL("../../../skills/pixel-fx/runtime/PixelFxSheets.example.luau", import.meta.url);
const spriteAsset = (name, shas) => ({ name, target: "sprite", source: { effect: "x/y", pixelfx: "p", options: {}, seed: 1, fps: 30 },
  geometry: { cellW: 10, cellH: 10, cols: 1, rows: shas.length, frames: shas.length, framesPerPage: 1, fps: 30, loop: false, pivotX: 5, pivotY: 5 },
  pages: shas.map((sha256, i) => ({ file: `${name}-${i + 1}.png`, sha256, width: 10, height: 10 })) });
const flipbookAsset = (name) => ({ name, target: "flipbook", source: { effect: "x/y", pixelfx: "p", options: {}, seed: 1, fps: 30 },
  geometry: { grid: 4, cells: 16, k: 6, cellPx: 64, sheet: 512 }, pages: [{ file: `${name}-1.png`, sha256: "ff", width: 512, height: 512 }],
  recipe: { oneShot: true, fps: 10, startRandom: false, lifetime: 1 } });
const usageErr = (re) => (e) => e.usage === true && re.test(e.message);

test("names", () => {
  assert.equal(defaultName("impacts/crit-hit"), "CritHit"); assert.equal(defaultName("C:/g/art/pixel-fx/effects/testfx/ring.js"), "Ring");
  assert.throws(() => checkName("9bad"), usageErr(/Luau identifier/)); assert.throws(() => checkName("a-b"), usageErr(/Luau identifier/));
  for (const word of ["end", "local", "nil", "function", "true", "and", "while"]) assert.throws(() => checkName(word), usageErr(/Luau keyword/));
  assert.equal(checkName("Ok_1"), "Ok_1"); assert.equal(checkName("End"), "End"); assert.equal(checkName("continue"), "continue");
});
test("readManifest: new, wrong schema, no positive pxStuds", () => {
  assert.deepEqual(readManifest(join(tmp, "none.json")), { schema: SCHEMA, pxStuds: 0.145, assets: {} });
  assert.throws(() => readManifest(writeTmp({ schema: "other/1" })), usageErr(/gaxia\.pixelfx\.manifest\/1/));
  assert.throws(() => readManifest(writeTmp({ schema: SCHEMA, assets: {} })), usageErr(/pxStuds must be a positive number/));
  assert.throws(() => readManifest(writeTmp({ schema: SCHEMA, pxStuds: 0, assets: {} })), usageErr(/pxStuds/));
});
test("upsertAsset keeps upload ids for unchanged pages and marks changed ones stale", () => {
  let m = readManifest(join(tmp, "none.json"));
  m = upsertAsset(m, spriteAsset("A", ["aa"])).manifest;
  m = recordUpload(m, { name: "A", page: 1, decalId: 1, imageId: 2, served: [10, 10] });
  const same = upsertAsset(m, spriteAsset("A", ["aa"]));
  assert.equal(same.stale, false); assert.equal(same.manifest.assets.A.pages[0].imageId, 2);
  const changed = upsertAsset(same.manifest, spriteAsset("A", ["bb"]));
  assert.equal(changed.stale, true); assert.equal(changed.manifest.assets.A.pages[0].imageId, undefined);
  assert.equal(changed.manifest.assets.A.stale, true);
  const fixed = recordUpload(changed.manifest, { name: "A", page: 1, decalId: 3, imageId: 4, served: null });
  assert.equal(fixed.assets.A.stale, undefined);
});
test("upsertAsset target clash", () => {
  const m = upsertAsset(readManifest(join(tmp, "none.json")), spriteAsset("A", ["aa"])).manifest;
  assert.throws(() => upsertAsset(m, flipbookAsset("A")), /already a sprite asset/);
});
test("pageClash: a page file another asset owns, ignoring case; the asset's own old pages are fine", () => {
  const pages = (name, n) => Array.from({ length: n }, (_, i) => ({ file: n === 1 ? `${name}.png` : `${name}_p${i + 1}.png`, sha256: "aa", width: 10, height: 10 }));
  const m = { schema: SCHEMA, pxStuds: 0.145, assets: { Burst: { ...spriteAsset("Burst", ["aa", "bb"]), pages: pages("Burst", 2) }, Torch: { ...spriteAsset("Torch", ["aa"]), pages: pages("Torch", 1) } } };
  assert.deepEqual(pageClash(m, ["Burst_p1.png"], ["Burst_p1"]), { file: "Burst_p1.png", owner: "Burst" });
  assert.deepEqual(pageClash(m, ["torch.png"], ["torch"]), { file: "torch.png", owner: "Torch" });
  const single = { ...m, assets: { Burst: { ...m.assets.Burst, pages: pages("Burst", 1) } } };
  assert.deepEqual(pageClash(single, ["burst.png"], ["burst"]), { file: "burst.png", owner: "Burst" });
  assert.equal(pageClash(m, ["Burst.png"], ["Burst"]), null); // re-exporting Burst as one page
  assert.equal(pageClash(m, ["Burst_p1.png", "Burst_p2.png"], ["Burst"]), null);
  assert.equal(pageClash(m, ["Spark.png", "SparkFlipbook.png"], ["Spark", "SparkFlipbook"]), null);
});
test("recordUpload: served size", () => {
  const m = upsertAsset(readManifest(join(tmp, "none.json")), spriteAsset("A", ["aa"])).manifest; // page 10x10
  assert.throws(() => recordUpload(m, { name: "A", page: 1, decalId: 1, imageId: 2, served: [9, 10] }), /scaled/);
  assert.equal(recordUpload(m, { name: "A", page: 1, decalId: 1, imageId: 2, served: null }).assets.A.pages[0].servedVerified, false);
  assert.throws(() => recordUpload(m, { name: "B", page: 1, decalId: 1, imageId: 2, served: null }), usageErr(/no asset B/));
  assert.throws(() => recordUpload(m, { name: "A", page: 2, decalId: 1, imageId: 2, served: null }), usageErr(/page 2/));
});
test("unverifiedWarnings names every uploaded page without a measured size", () => {
  let m = upsertAsset(readManifest(join(tmp, "none.json")), spriteAsset("A", ["aa", "bb", "cc"])).manifest;
  m = recordUpload(m, { name: "A", page: 1, decalId: 1, imageId: 2, served: [10, 10] });
  m = recordUpload(m, { name: "A", page: 2, decalId: 3, imageId: 4, served: null }); // page 3 not uploaded
  assert.deepEqual(unverifiedWarnings(m), ["A page 2: served size not verified; measure it and run record --served"]);
  assert.deepEqual(unverifiedWarnings(readManifest(FIXTURE)), []);
});
test("sheetsModule matches the committed example", () => {
  assert.equal(sheetsModule(readManifest(FIXTURE)), readFileSync(EXAMPLE, "utf8").replace(/\r\n/g, "\n"));
});
test("sheetsModule: stale page has no id", () => {
  const src = sheetsModule(readManifest(FIXTURE));
  assert.match(src, /Torch = \{\s*images = \{ "rbxassetid:\/\/\d+", "" \}/);
});
test("sheetsModule: flipbook Size follows the manifest's current pxStuds", () => {
  const m = readManifest(FIXTURE);
  m.assets.CoinSpray.recipe.size = 3.0933; // a size stored by an earlier export must not win
  const src = sheetsModule({ ...m, pxStuds: 0.29 });
  assert.match(src, /const PX_STUDS = 0\.29\n/); assert.match(src, /size = 6\.1867, lifetime = 0\.9/); // (1024 / 4 / 6) * 0.29 / 2
});
test("writeComposeManifest keeps other roles and adds flipbooks with ids", () => {
  const path = writeTmp({ schema: "gaxia.vfx.manifest/1", textures: { smoke: "rbxassetid://5" }, meshes: { orb: "rbxassetid://6" } });
  const warnings = writeComposeManifest(path, readManifest(FIXTURE));
  const doc = JSON.parse(readFileSync(path, "utf8"));
  assert.deepEqual(doc.textures, { smoke: "rbxassetid://5", CoinSpray: { id: "rbxassetid://222" } }); assert.deepEqual(doc.meshes, { orb: "rbxassetid://6" });
  assert.deepEqual(warnings, []);
});
test("writeComposeManifest warns for a flipbook without an image id", () => {
  const m = upsertAsset(readManifest(join(tmp, "none.json")), flipbookAsset("CoinSpin")).manifest;
  const warnings = writeComposeManifest(join(tmp, "new-compose.json"), m);
  assert.match(warnings[0], /CoinSpin.*no image id/); assert.match(warnings[0], /run record with --compose-manifest/);
});
test("writeComposeManifest drops a stale flipbook's old id and keeps other roles", () => {
  const path = writeTmp({ schema: "gaxia.vfx.manifest/1", textures: { smoke: { id: "rbxassetid://5" } }, meshes: {} });
  let m = upsertAsset(readManifest(join(tmp, "none.json")), flipbookAsset("CoinSpin")).manifest;
  m = recordUpload(m, { name: "CoinSpin", page: 1, decalId: 7, imageId: 8, served: [512, 512] });
  writeComposeManifest(path, m);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")).textures.CoinSpin, { id: "rbxassetid://8" });
  const changed = flipbookAsset("CoinSpin"); changed.pages[0].sha256 = "00"; // a re-export with other pixels
  const warnings = writeComposeManifest(path, upsertAsset(m, changed).manifest);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")).textures, { smoke: { id: "rbxassetid://5" } });
  assert.match(warnings[0], /CoinSpin: no image id yet, so its old id was removed/);
});
test("readComposeManifest refuses bad JSON, another schema and a texture list, naming the file", () => {
  const broken = join(tmp, "broken-compose.json"); writeFileSync(broken, '{"schema": "gaxia.vfx');
  assert.throws(() => readComposeManifest(broken), usageErr(/broken-compose\.json is not valid JSON/));
  assert.throws(() => readComposeManifest(writeTmp({ schema: "other/1", textures: {} })), usageErr(/expected gaxia\.vfx\.manifest\/1/));
  assert.throws(() => readComposeManifest(writeTmp({ textures: [{ role: "x" }] })), usageErr(/expected gaxia\.vfx\.manifest\/1/));
  assert.throws(() => readComposeManifest(writeTmp({ schema: "gaxia.vfx.manifest/1", textures: [] })), usageErr(/textures must be a table/));
  assert.deepEqual(readComposeManifest(join(tmp, "no-compose.json")), { schema: "gaxia.vfx.manifest/1", textures: {}, meshes: {} });
});

test("pixelfxPaths", () => {
  const p = pixelfxPaths({ LOCALAPPDATA: "C:/L" });
  assert.equal(p.root, join("C:/L", "Roblox-MCP", "pixelfx", PIXELFX_SHA)); assert.equal(p.stage, p.root + "-stage");
  assert.equal(pixelfxPaths({ LOCALAPPDATA: "C:/L", PIXELFX_DIR: "D:/px" }).root, resolve("D:/px"));
  assert.equal(pixelfxPaths({ LOCALAPPDATA: "C:/L" }, "E:/x").root, resolve("E:/x"));
  assert.equal(pixelfxPaths({ HOME: "/h" }).root, join("/h", ".local", "share", "Roblox-MCP", "pixelfx", PIXELFX_SHA));
  // a trailing separator, `.` or a filesystem root never puts the stage inside the checkout
  const slash = pixelfxPaths({ PIXELFX_DIR: "px/" });
  assert.deepEqual([slash.root, slash.stage], [resolve("px"), resolve("px") + "-stage"]);
  const dot = pixelfxPaths({ PIXELFX_DIR: "." });
  assert.equal(dot.root, resolve(".")); assert.equal(dirname(dot.stage), dirname(dot.root));
  assert.throws(() => pixelfxPaths({ PIXELFX_DIR: parse(process.cwd()).root }), usageErr(/filesystem root/));
  assert.throws(() => pixelfxPaths({}, parse(process.cwd()).root), usageErr(/filesystem root/));
});
test("setup with fake git: clones, checks out the pin, refuses another commit", () => {
  const calls = [], git = (args) => (calls.push(args.join(" ")), { status: 0, stdout: args[0] === "rev-parse" ? "deadbeef\n" : "", stderr: "" });
  assert.throws(() => setup({ root: join(tmp, "px"), stage: join(tmp, "px-stage") }, { git, log: () => {} }), /expected 5294518/);
  assert.ok(calls.some((c) => c.startsWith("clone")) && calls.some((c) => c.includes(`checkout --detach ${PIXELFX_SHA}`)));
});
test("setup: a failed git command is one line, its last stderr line", () => {
  const git = () => ({ status: 128, stdout: "", stderr: "Cloning into 'px'...\nfatal: unable to access 'https://github.com/patch-gg/pixelfx/':   Could not resolve host\n\n" });
  assert.throws(() => setup({ root: join(tmp, "offline"), stage: join(tmp, "offline-stage") }, { git, log: () => {} }),
    (e) => e.message === "git clone failed: fatal: unable to access 'https://github.com/patch-gg/pixelfx/': Could not resolve host");
});
test("stage rebuilds on marker change", () => {
  const root = join(tmp, "fake"), stage = root + "-stage";
  mkdirSync(join(root, "src", "fx", "a"), { recursive: true }); mkdirSync(join(root, ".git"));
  writeFileSync(join(root, "src", "fx", "a", "b.js"), "x");
  ensureStage({ root, stage });
  assert.equal(readFileSync(join(stage, ".pixelfx-stage"), "utf8").trim(), PIXELFX_SHA); assert.ok(!existsSync(join(stage, ".git")));
  writeFileSync(join(stage, ".pixelfx-stage"), "old"); writeFileSync(join(stage, "stray.txt"), "s");
  ensureStage({ root, stage });
  assert.ok(!existsSync(join(stage, "stray.txt"))); assert.equal(readFileSync(join(stage, "src", "fx", "a", "b.js"), "utf8"), "x");
});
test("assertReady says to run setup", () => {
  assert.throws(() => assertReady({ root: join(tmp, "none"), stage: join(tmp, "none-stage") }), (e) => e.usage === true && /run .*setup/.test(e.message));
});
test("assertReady refuses a stage from another pin", () => {
  const root = join(tmp, "pinned"), stage = root + "-stage";
  mkdirSync(root, { recursive: true }); mkdirSync(stage, { recursive: true });
  writeFileSync(join(stage, ".pixelfx-stage"), "0123abc\n");
  assert.throws(() => assertReady({ root, stage }), usageErr(/from 0123abc, expected 5294518.*run .*setup/));
  writeFileSync(join(stage, ".pixelfx-stage"), PIXELFX_SHA + "\n");
  assert.doesNotThrow(() => assertReady({ root, stage }));
});

// A fake pixelfx tree (its fxlib imports the effect like the real one), so loadFx runs offline.
const FAKE_FXLIB = `import { pathToFileURL } from "node:url";
import { join } from "node:path";
let loads = 0;
export async function loadEffect(id, dir) {
  const mod = await import(pathToFileURL(join(dir, id + ".js")).href + "?v=" + ++loads);
  if (!mod.meta) throw new Error(id + ": no meta export");
  return { id, meta: mod.meta, mod };
}
export function renderFrames(fx, opts) { return fx.mod.draw(opts); }
`;
test("loadFx offline: library ids, stale custom categories, an effect inside the stage, custom effect errors", async () => {
  const root = join(tmp, "pxlib"), stage = root + "-stage", p = { root, stage };
  mkdirSync(join(root, "src", "fx", "impacts"), { recursive: true }); mkdirSync(join(root, "tools", "lib"), { recursive: true });
  writeFileSync(join(root, "package.json"), '{ "type": "module" }\n');
  writeFileSync(join(root, "tools", "lib", "fxlib.mjs"), FAKE_FXLIB);
  writeFileSync(join(root, "src", "fx", "impacts", "hit.js"), "export const meta = { size: [4, 4] };\n");
  writeFileSync(join(root, "src", "fx", "impacts", "_lib.js"), "export const x = 1;\n");
  ensureStage(p);
  const fx = (...parts) => join(stage, "src", "fx", ...parts);
  // a category left in the stage by an earlier custom export
  mkdirSync(fx("oldcat"), { recursive: true }); writeFileSync(fx("oldcat", "spark.js"), "export const meta = { size: [1, 1] };\n");

  const hit = await loadFx(p, "impacts/hit");
  assert.deepEqual([hit.id, hit.custom], ["impacts/hit", false]);
  assert.ok(!existsSync(fx("oldcat")), "stale custom categories are removed from the stage");
  mkdirSync(fx("oldcat"), { recursive: true }); writeFileSync(fx("oldcat", "spark.js"), "export const meta = { size: [1, 1] };\n");
  for (const id of ["oldcat/spark", "impacts/_lib", "impacts/nope", "impacts/hit/x"]) {
    await assert.rejects(() => loadFx(p, id), usageErr(/unknown pixelfx effect/), id);
  }

  // an effect file inside the stage's own copy of its category
  mkdirSync(fx("mine"), { recursive: true }); writeFileSync(fx("mine", "glow.js"), "export const meta = { size: [2, 2] };\n");
  const glow = await loadFx(p, fx("mine", "glow.js"));
  assert.deepEqual([glow.id, glow.custom], ["mine/glow", true]); assert.ok(existsSync(fx("mine", "glow.js")));

  // a custom effect that does not parse, or throws while drawing: one usage line with the game's file and line
  const game = join(tmp, "game", "effects", "badfx");
  mkdirSync(game, { recursive: true });
  writeFileSync(join(game, "broken.js"), "export const meta = { size: [2, 2] };\nexport function draw( {\n");
  await assert.rejects(() => loadFx(p, join(game, "broken.js")), usageErr(/broken\.js:\d+: SyntaxError: /));
  writeFileSync(join(game, "broken.js"), "export const meta = { size: [2, 2] };\nexport function draw() {\n  return nope;\n}\n");
  const loaded = await loadFx(p, join(game, "broken.js"));
  assert.throws(() => loaded.render({}), usageErr(/broken\.js:3: ReferenceError: nope is not defined$/));
  writeFileSync(join(game, "broken.js"), "export const size = 1;\n");
  await assert.rejects(() => loadFx(p, join(game, "broken.js")), usageErr(/broken\.js: badfx\/broken: no meta export$/));
});
// ---- the stage lock (fake { root, stage } in temp dirs) ----

const lockPaths = () => { const d = mkdtempSync(join(tmp, "lock-")); return { root: join(d, "px"), stage: join(d, "px-stage") }; };
const holdLock = (p, pid, extra = {}) => {
  mkdirSync(p.stage + ".lock", { recursive: true });
  writeFileSync(join(p.stage + ".lock", "owner.json"), JSON.stringify({ pid, started: Date.now(), command: "export", ...extra }));
};
test("withStageLock returns fn's result and removes the lock, also when fn throws", async () => {
  const p = lockPaths(), lock = p.stage + ".lock";
  assert.equal(await withStageLock(p, async () => { assert.ok(existsSync(join(lock, "owner.json"))); return 42; }), 42);
  assert.ok(!existsSync(lock));
  await assert.rejects(() => withStageLock(p, () => { throw new Error("boom"); }), /boom/);
  assert.ok(!existsSync(lock));
});
test("withStageLock waits for a live holder, then names it", async () => {
  const p = lockPaths(), lock = p.stage + ".lock";
  holdLock(p, process.pid);
  await assert.rejects(() => withStageLock(p, () => assert.fail("ran under a held lock"), { timeoutMs: 300, pollMs: 50 }),
    (e) => /another pixelfx-rbx run \(pid \d+, export\) has used the pixelfx stage since .*; waited [\d.]+ s/.test(e.message) && e.message.endsWith(`delete ${lock}`));
  assert.ok(existsSync(join(lock, "owner.json")), "a lock it did not take is left alone");
});
test("withStageLock takes over a lock whose holder is gone or too old", async () => {
  const dead = spawnSync(process.execPath, ["-e", ""]).pid;
  const p = lockPaths(), lock = p.stage + ".lock";
  holdLock(p, dead);
  assert.equal(await withStageLock(p, () => "ran", { timeoutMs: 300, pollMs: 50 }), "ran");
  assert.ok(!existsSync(lock));
  holdLock(p, process.pid, { started: Date.now() - 60000 });
  assert.equal(await withStageLock(p, () => "ran", { timeoutMs: 300, pollMs: 50, staleMs: 1000 }), "ran");
  assert.ok(!existsSync(lock));
});
test("withStageLock: overlapping holders in one process take turns", async () => {
  const p = lockPaths(), order = [];
  const hold = (tag) => withStageLock(p, async () => { order.push(`${tag} start`); await new Promise((r) => setTimeout(r, 100)); order.push(`${tag} end`); }, { pollMs: 20 });
  await Promise.all([hold("a"), hold("b")]);
  assert.deepEqual(order, ["a start", "a end", "b start", "b end"]);
});
test("customId", () => {
  assert.equal(customId("C:/g/art/pixel-fx/effects/testfx/ring.js", ["impacts"]), "testfx/ring");
  assert.equal(customId(String.raw`C:\g\effects\testfx\ring.js`, ["impacts"]), "testfx/ring");
  assert.throws(() => customId("C:/g/effects/impacts/my-hit.js", ["impacts"]), /library category/);
  assert.throws(() => customId("C:/g/ring.txt", []), /\.js/);
  assert.throws(() => customId("C:/g/effects/Test FX/ring.js", []), /kebab-case/);
  assert.throws(() => customId("C:/g/effects/Test FX/ring.js", []), (e) => e.usage === true);
});
test("isBodySource", () => {
  assert.equal(isBodySource("const a = o.actor;"), true); assert.equal(isBodySource("p.px(0, 0, C[1]);"), false);
  assert.equal(isBodySource('import { rise } from "./_lib.js";', "export const rise = (o) => o.actor"), true);
});
test("flipbookHint", () => assert.deepEqual([flipbookHint([56, 56]), flipbookHint([300, 200]), flipbookHint([600, 100])], ["crisp", "soft", "no"]));
