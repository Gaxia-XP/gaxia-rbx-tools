import { test } from "node:test";
import assert from "node:assert/strict";
import { spriteLayout, gridScale, flipbookPlan } from "../../skills/pixel-fx/scripts/lib/layout.mjs";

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
