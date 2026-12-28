// The page beside Studio: the tiles that ui_picture gives, and the picture that shows both. Studio is a fake here.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { withBrowser } from "../../lib/htmlui/browser.mjs";
import { BACKDROP, LABEL, drawCompare, studioTiles } from "../../lib/htmlui/compare.mjs";
import { decodePng } from "../../lib/studio/burst.mjs";
import { encodePng } from "../../lib/studio/png.mjs";
import { pageWith, pixelOf, skip } from "./page.mjs";

let page;
let close;
before(async () => {
  if (skip) return;
  await new Promise((ready, fail) => {
    withBrowser(async (browser) => {
      page = await browser.newPage({ width: 844, height: 390 });
      ready();
      await new Promise((done) => (close = done));
    }).catch(fail);
  });
});
after(() => close?.());

const GREEN = [0x5b, 0x8c, 0x5a];
/** A picture that is known at every point: soft waves, so that no two parts of it are alike. */
const known = (x, y) => [128 + 100 * Math.sin(x / 23), 128 + 100 * Math.sin(y / 17), 128 + 100 * Math.sin((x + 2 * y) / 41)].map(Math.round);
/** What Studio gives of that: a tile in the top left of its view, at `scale` picture px a page px. */
function tileOf({ width, height, x, y, max_width, max_height }, view, scale) {
  const [w, h] = [Math.min(width - x, view[0], max_width), Math.min(height - y, view[1], max_height)];
  const [pw, ph] = [Math.ceil(w * scale - 0.001), Math.ceil(h * scale - 0.001)];
  const rgba = Buffer.alloc(pw * ph * 4, 255);
  for (let j = 0; j < ph; j += 1) for (let i = 0; i < pw; i += 1) rgba.set(known(x + (i + 0.5) / scale, y + (j + 0.5) / scale), (j * pw + i) * 4);
  return { ok: true, format: "png", frames: [{ width: pw, height: ph, data: encodePng(pw, ph, rgba).toString("base64") }], x, y, width: w, height: h, scale };
}
const ASKED = { paths: ["StarterGui.Hud", "StarterGui.Panel"], width: 750, height: 369, backdrop: BACKDROP };
/** Both halves of a comparison, each as a picture of its own. */
function halvesOf(png, width, height) {
  const all = decodePng(png);
  assert.deepEqual([all.width, all.height], [width, 2 * (LABEL + height)]);
  return [LABEL, 2 * LABEL + height].map((top) => ({ width, height, data: all.data.subarray(top * width * 4, (top + height) * width * 4) }));
}
/** How far the joined tiles are from the known picture: on average for each channel, and in the worst column and row. */
function errorsOf(half) {
  const sums = [0, 0, 0];
  const [columns, rows] = [new Array(half.width).fill(0), new Array(half.height).fill(0)];
  for (let y = 0; y < half.height; y += 1) {
    for (let x = 0; x < half.width; x += 1) {
      const [got, want] = [pixelOf(half, x, y), known(x + 0.5, y + 0.5)];
      got.forEach((n, k) => {
        const off = Math.abs(n - want[k]);
        sums[k] += off;
        columns[x] += off / 3 / half.height;
        rows[y] += off / 3 / half.width;
      });
    }
  }
  return { mean: sums.map((sum) => sum / half.width / half.height), column: Math.max(...columns), row: Math.max(...rows) };
}

test("a page larger than the view is taken in tiles and joined without a seam", { skip }, async () => {
  const calls = [];
  const send = async (command, payload, timeoutMs) => {
    calls.push({ command, payload, timeoutMs });
    return tileOf(payload, [331, 200], 1.024);
  };
  const { tiles, problem } = await studioTiles(send, ASKED);
  assert.equal(problem, undefined);
  assert.equal(tiles.length, 6);
  assert.ok(calls.every(({ command, timeoutMs }) => command === "ui_picture" && timeoutMs === 60_000));
  assert.ok(calls.every(({ payload }) => payload.paths === ASKED.paths && payload.width === 750 && payload.height === 369 && payload.backdrop === "#5B8C5A"));
  const [, below] = halvesOf(await drawCompare(page, { ...ASKED, file: pageWith(""), kind: "phone", tiles }), 750, 369);
  const { mean, column, row } = errorsOf(below);
  assert.ok(Math.max(...mean) <= 8, `mean ${mean}`);
  assert.ok(Math.max(column, row) <= 8, `worst column ${column}, worst row ${row}`);
});

test("a view that gets smaller between two tiles leaves no hole", { skip }, async () => {
  let taken = 0;
  const { tiles } = await studioTiles(async (_, payload) => tileOf(payload, (taken += 1) === 1 ? [400, 300] : [260, 140], 1), ASKED);
  const [, below] = halvesOf(await drawCompare(page, { ...ASKED, file: pageWith(""), kind: "phone", tiles }), 750, 369);
  assert.ok(Math.max(...Object.values(errorsOf(below)).flat()) <= 8);
});

test("TILE_TOO_BIG halves the tile and goes on", { skip }, async () => {
  const asked = [];
  const send = async (_, payload) => {
    const tile = tileOf(payload, [1000, 1000], 1);
    asked.push([tile.width, tile.height]);
    return tile.width * tile.height > 100_000 ? { error: "more than Studio can send", code: "TILE_TOO_BIG", width: tile.width, height: tile.height } : tile;
  };
  const { tiles } = await studioTiles(send, ASKED);
  assert.deepEqual(asked.slice(0, 3), [[750, 369], [375, 369], [188, 369]]);
  assert.equal(tiles.reduce((sum, { width, height }) => sum + width * height, 0), 750 * 369);
  assert.ok(asked.slice(3).every(([w, h]) => w * h <= 100_000), "the size that went through stays");
  const [, below] = halvesOf(await drawCompare(page, { ...ASKED, file: pageWith(""), kind: "phone", tiles }), 750, 369);
  assert.ok(Math.max(...Object.values(errorsOf(below)).flat()) <= 8);
});

test("a tile that stays too big however small it is ends with a problem", async () => {
  let calls = 0;
  const { problem } = await studioTiles(async (_, { max_width: width, max_height: height }) => {
    calls += 1;
    return { error: "more than Studio can send", code: "TILE_TOO_BIG", width, height };
  }, ASKED);
  assert.match(problem, /more than Studio can send/);
  assert.ok(calls < 12, `${calls} calls`);
});

test("no picture: each reason comes with what to do", async () => {
  const problemOf = async (answer) => (await studioTiles(async () => answer, ASKED)).problem;
  assert.match(await problemOf({ error: "a play test runs", code: "CAPTURE_IN_PLAY" }), /play test.*stop it.*ui convert again/);
  assert.match(await problemOf({ error: "Studio isn't drawing its view", code: "VIEW_NOT_READY" }), /isn't drawing.*window.*display.*ui convert again/);
  assert.match(await problemOf({ error: "Studio's view changed size while the picture was taken: call again", code: "VIEW_CHANGED" }), /^Studio's view changed size[^:]*: leave its window as it is, then call ui convert again/);
  const lost = await problemOf({ error: "1 of 3 images didn't load", code: "IMAGES_NOT_LOADED", failed: [{ path: "StarterGui.Hud.Coin", image: "rbxassetid://7" }] });
  assert.match(lost, /StarterGui\.Hud\.Coin \(rbxassetid:\/\/7\).*wait.*ui convert again.*tell the user/);
  const many = Array.from({ length: 9 }, (_, k) => ({ path: `StarterGui.Hud.P${k}`, image: "rbxassetid://7" }));
  assert.match(await problemOf({ error: "9 of 9", code: "IMAGES_NOT_LOADED", failed: many }), /P4 .* and 4 more/);
  assert.match(await problemOf({ error: "unknown command: ui_picture" }), /plugin is older.*update it.*reload it.*ui convert again/);
  assert.match(await problemOf({ error: "STUDIO_GONE", code: "STUDIO_GONE", message: "that Studio is closed", hint: "open it" }), /that Studio is closed\. open it.*ui convert again/);
  assert.match(await problemOf(undefined), /no answer/);
});

test("the page half shows no mock and the same backdrop", { skip }, async () => {
  const file = pageWith(
    `<div data-ui="Card" style="left:300px;top:100px;width:100px;height:100px;background:#e02020;transform:rotate(45deg)"></div>
     <div data-mock style="left:0;top:300px;width:60px;height:60px;background:#00f"><b style="visibility:visible;color:#00f">M</b></div>
     <div class="label" style="left:600px;top:0;width:60px;height:60px;background:#00f"></div>
     <i data-ui="Fade" style="left:500px;top:200px;width:80px;height:80px;background:#fff;transition:opacity 9s;animation:in 9s both"></i>`,
    `body,.stage{background:#00f}.stage::before{content:"";position:absolute;inset:0;background:#00f}@keyframes in{from{opacity:0}to{opacity:1}}
     .notch{position:absolute;left:47px;top:0;width:90px;height:90px;background:#00f;z-index:9}.beside{position:absolute;right:47px;bottom:21px;width:90px;height:90px;background:#00f;z-index:9}
     .safe .label::after{content:"";position:absolute;left:0;top:70px;width:20px;height:20px;background:#00f;visibility:visible}`,
  );
  writeFileSync(file, readFileSync(file, "utf8").replace('<div class="safe">', '<div class="notch"></div><div class="beside"></div>loose words<div class="safe">'));
  // The reader's changes to an earlier page don't show: it is loaded anew.
  await page.goto("about:blank");
  const { tiles } = await studioTiles(async (_, payload) => tileOf(payload, [2000, 2000], 1), ASKED);
  const [above] = halvesOf(await drawCompare(page, { ...ASKED, file, kind: "phone", tiles }), 750, 369);
  for (const [x, y] of [[5, 5], [60, 60], [20, 330], [8, 308], [630, 30], [605, 75], [700, 330], [745, 365], [400, 20]]) assert.deepEqual(pixelOf(above, x, y), GREEN, `${x},${y}`);
  // Tilted as designed: its corners are where the upright box has none, and that one's are clear.
  assert.deepEqual(pixelOf(above, 350, 85), [0xe0, 0x20, 0x20]);
  assert.deepEqual(pixelOf(above, 350, 150), [0xe0, 0x20, 0x20]);
  assert.deepEqual(pixelOf(above, 304, 104), GREEN);
  // At rest: what fades in is there.
  assert.deepEqual(pixelOf(above, 540, 240), [255, 255, 255]);
  let blue = 0;
  for (let i = 0; i < above.data.length; i += 4) if (above.data[i] < 40 && above.data[i + 1] < 40 && above.data[i + 2] > 200) blue += 1;
  assert.equal(blue, 0);
});

test("a page with no .safe: its .stage is the screen, and its own backdrop isn't shown", { skip }, async () => {
  const file = pageWith("");
  writeFileSync(file, `<!doctype html><style>*{box-sizing:border-box}body{margin:0}.stage{position:relative;width:1280px;height:720px;background:#00f;border:4px solid #00f}
    .stage::after{content:"";position:absolute;inset:40px;background:#00f;z-index:-1}.card{position:absolute;left:96px;top:96px;width:100px;height:100px;background:#fff}</style><div class="stage"><div class="card" data-ui="Card"></div></div>`);
  const asked = { ...ASKED, width: 1280, height: 720 };
  const { tiles } = await studioTiles(async (_, payload) => tileOf(payload, [2000, 2000], 1), asked);
  const [above] = halvesOf(await drawCompare(page, { ...asked, file, kind: "desktop", tiles }), 1280, 720);
  for (const [x, y] of [[1, 1], [20, 20], [640, 360], [1278, 718], [98, 98]]) assert.deepEqual(pixelOf(above, x, y), GREEN, `${x},${y}`);
  assert.deepEqual(pixelOf(above, 150, 150), [255, 255, 255]);
});

test("each half has its name over it", { skip }, async () => {
  const { tiles } = await studioTiles(async (_, payload) => tileOf(payload, [2000, 2000], 1), ASKED);
  const { width, data } = decodePng(await drawCompare(page, { ...ASKED, file: pageWith(""), kind: "phone", tiles }));
  const inkIn = (top) => new Set(Array.from({ length: LABEL * width }, (_, i) => data[(top * width + i) * 4])).size;
  assert.ok(inkIn(0) > 5 && inkIn(LABEL + 369) > 5, "letters in both");
});
