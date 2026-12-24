import { test } from "node:test";
import assert from "node:assert/strict";
import {
  rect, gap, contains, union, grow, contrast, minGap, textPx, legibleDistance, project, sampleCameras, screenRectOfBillboard,
} from "../../lib/uikit/geometry.mjs";

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test("gap is the edge-to-edge distance; negative when rects overlap", () => {
  assert.equal(gap(rect(0, 0, 10, 10), rect(22, 0, 10, 10)), 12);
  assert.equal(gap(rect(0, 0, 10, 10), rect(0, 15, 10, 10)), 5);
  assert.equal(gap(rect(0, 0, 10, 10), rect(6, 6, 10, 10)), -4);
});

test("contains allows 1 px of rounding", () => {
  assert.equal(contains(rect(0, 0, 100, 100), rect(-0.5, 10, 50, 50)), true);
  assert.equal(contains(rect(0, 0, 100, 100), rect(-2, 10, 50, 50)), false);
});

test("union and grow", () => {
  assert.deepEqual(union(rect(0, 0, 10, 10), rect(20, 5, 10, 10)), { l: 0, t: 0, r: 30, b: 15 });
  assert.deepEqual(union(null, rect(1, 1, 1, 1)), rect(1, 1, 1, 1));
  assert.deepEqual(grow(rect(10, 10, 10, 10), 2), { l: 8, t: 8, r: 22, b: 22 });
});

test("contrast follows WCAG 2.x", () => {
  near(contrast("#000000", "#FFFFFF"), 21, 1e-9);
  near(contrast("#FFFFFF", "#FFFFFF"), 1, 1e-9);
  // After Hours prints ink on paper as 16.49 (palette.mjs ALLOWED)
  assert.equal(contrast("#050C0A", "#E2EDEA").toFixed(2), "16.49");
});

test("minGap is 12 px at 1080 and never under 4 px", () => {
  assert.equal(minGap(1080), 12);
  assert.equal(minGap(360), 4);
  near(minGap(720), 8);
  assert.equal(minGap(200), 4);
});

test("textPx: a text h studs tall at d studs on a screen H px tall (vertical FOV 70)", () => {
  // 0.75 studs at 16 studs on 360 px: 0.75 * 360 / (2 * 16 * tan 35deg) = 12.05
  near(textPx(0.75, 16, 360), 12.05, 0.01);
  near(textPx(1, 10, 1080), 1080 / (2 * 10 * Math.tan(35 * Math.PI / 180)), 1e-9);
  // legibleDistance inverts it
  near(legibleDistance(0.75, 12, 360), 16.06, 0.01);
});

test("project: a point straight ahead lands in the screen centre; behind the camera is null", () => {
  const cam = { pos: [0, 0, 10], look: [0, 0, 0], fov: 70, w: 640, h: 360 };
  const c = project(cam, [0, 0, 0]);
  near(c.x, 320); near(c.y, 180); near(c.depth, 10);
  // a point 1 stud up at 10 studs: 180 - (180 / tan35) * 0.1
  const up = project(cam, [0, 1, 0]);
  near(up.y, 180 - (180 / Math.tan(35 * Math.PI / 180)) * 0.1, 1e-6);
  const right = project(cam, [1, 0, 0]);
  assert.ok(right.x > 320);
  assert.equal(project(cam, [0, 0, 20]), null);
  assert.equal(project(cam, [0, 0, 10.5]), null); // half a stud behind
  assert.equal(project(cam, [3, 0, 10]), null); // on the camera's own plane
});

test("sampleCameras: distances x directions, looking at the target from 15 degrees above", () => {
  const cams = sampleCameras([0, 5, 0], { distances: [10, 20], directions: 4, pitch: 15 });
  assert.equal(cams.length, 8);
  for (const c of cams) {
    const dx = c.pos[0], dy = c.pos[1] - 5, dz = c.pos[2];
    const d = Math.hypot(dx, dy, dz);
    assert.ok(Math.abs(d - 10) < 1e-9 || Math.abs(d - 20) < 1e-9);
    near(Math.asin(dy / d) * 180 / Math.PI, 15, 1e-9);
    assert.deepEqual(c.look, [0, 5, 0]);
  }
});

test("screenRectOfBillboard: a pixel-sized billboard is centred on its projected anchor", () => {
  const cam = { pos: [0, 0, 10], look: [0, 0, 0], fov: 70, w: 640, h: 360 };
  assert.deepEqual(screenRectOfBillboard(cam, [0, 0, 0], [160, 40]), { l: 240, t: 160, r: 400, b: 200 });
  assert.equal(screenRectOfBillboard(cam, [0, 0, 30], [160, 40]), null);
});
