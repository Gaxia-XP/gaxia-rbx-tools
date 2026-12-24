import { test } from "node:test";
import assert from "node:assert/strict";
import { REF, GROW, DESIGN_TEXT, sMin, refNeed, refSpacing } from "../../lib/uikit/scale.mjs";
import { SCREENS } from "../../lib/uikit/verify.mjs";
import { minGap } from "../../lib/uikit/geometry.mjs";
import { loadTheme, TEXT_ROLES } from "../../lib/uikit/theme.mjs";

const screen = (name) => SCREENS.find((s) => s.name === name);

test("sMin: a box that is a fraction of the screen grows by at least min(W/640, H/360), up to the cap", () => {
  assert.deepEqual(REF, { w: 640, h: 360 });
  assert.equal(sMin(screen("phone_small")), 1);
  assert.equal(sMin(screen("desktop_hd")), 3);
  assert.equal(sMin(screen("desktop_hd"), GROW), GROW);
  assert.ok(Math.abs(sMin(screen("vr")) - 687 / 640) < 1e-12);
  assert.ok(Math.abs(sMin(screen("phone")) - 368 / 360) < 1e-12);
});

test("refNeed: the reference px that keeps a per-screen minimum everywhere", () => {
  assert.equal(refNeed(() => 44, GROW), 44); // phone_small sets the touch target
  assert.equal(refNeed((s) => (s.name === "desktop_hd" ? 16 : 0), GROW), 10); // 16 px at 1080p, where boxes stop at 1.6x
});

test("refSpacing at the growth cap: desktop_hd sets the plain gap, vr the gaps with strokes", () => {
  const sp = refSpacing(GROW);
  assert.equal(GROW, 1.6);
  assert.equal(sp.gap(), 7.5); // 12 px at 1080p / 1.6
  assert.ok(Math.abs(sp.gap(2) - (((12 * 678) / 1080 + 4) * 640) / 687) < 1e-9); // vr: 7.53 + 4 px of strokes, / 1.073
  assert.equal(sp.inset(), 4);
  assert.equal(sp.inset(2), 6);
  assert.equal(sp.target, 44);
});

test("a reference gap grown to each screen meets that screen's minimum drawn gap", () => {
  const sp = refSpacing(GROW);
  for (const k of [0, 2, 3]) {
    for (const s of SCREENS) {
      const drawn = sp.gap(k) * sMin(s, GROW) - 2 * k;
      assert.ok(drawn >= minGap(s.h) - 1e-9, `${s.name} k=${k}: ${drawn} < ${minGap(s.h)}`);
    }
  }
});

test("design text sizes sit inside every theme's role range", () => {
  assert.deepEqual(Object.keys(DESIGN_TEXT).sort(), [...TEXT_ROLES].sort());
  for (const name of ["after-hours", "candy-night"]) {
    const t = loadTheme(name);
    for (const role of TEXT_ROLES) assert.ok(DESIGN_TEXT[role] >= t.text[role].min && DESIGN_TEXT[role] <= t.text[role].max, `${name} ${role}`);
  }
});
