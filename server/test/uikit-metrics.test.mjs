import { test } from "node:test";
import assert from "node:assert/strict";
import { FONTS, MARGIN, textWidth, oneLineFits, largestOneLine } from "../lib/uikit/metrics.mjs";

// Whole strings measured in Studio at size 100 (docs/notes/2026-10-04-studio-layout-probes.md).
const MEASURED = {
  SourceSans: { "Iron Sword": 368, "Legendary Blade": 563, "[ BUY ]": 216, "Lv 12": 170, "1,250": 180 },
  SourceSansBold: { "Iron Sword": 391, "Legendary Blade": 592, "[ BUY ]": 231, "Lv 12": 179, "1,250": 192 },
  RobotoMono: { "Iron Sword": 460, "Legendary Blade": 690, "[ BUY ]": 322, "Lv 12": 230, "1,250": 230 },
  FredokaOne: { "Iron Sword": 426, "Legendary Blade": 680, "[ BUY ]": 272, "Lv 12": 197, "1,250": 200 },
  BuilderSansBold: { "Iron Sword": 407, "Legendary Blade": 638, "[ BUY ]": 257, "Lv 12": 188, "1,250": 201 },
};

test("the tables cover the five theme fonts", () => {
  assert.deepEqual([...FONTS].sort(), Object.keys(MEASURED).sort());
});

test("summed advances never fall more than 1% short of Studio's whole strings (kerning only narrows)", () => {
  for (const [font, strings] of Object.entries(MEASURED)) {
    for (const [s, w] of Object.entries(strings)) {
      const est = textWidth(s, font, 100);
      assert.ok(est >= w * 0.99 && est <= w * 1.06, `${font} "${s}": ${est} vs ${w}`);
    }
  }
});

test("width scales with the text size", () => {
  assert.equal(textWidth("Lv 12", "RobotoMono", 20), 46);
  assert.equal(textWidth("", "SourceSans", 30), 0);
});

test("non-ASCII characters count as 0.6 em each (a safe guess for Thai and others)", () => {
  assert.equal(textWidth("ร้าน", "SourceSans", 100), 4 * 60);
});

test("an unknown font is an error", () => {
  assert.throws(() => textWidth("x", "Comic", 10), /unknown font Comic/);
});

test("oneLineFits keeps the 5% margin and the line height", () => {
  const w = textWidth("Iron Sword", "SourceSansBold", 20); // 78.2
  assert.equal(MARGIN, 1.05);
  assert.equal(oneLineFits("Iron Sword", "SourceSansBold", 20, w * 1.05 + 0.01, 20), true);
  assert.equal(oneLineFits("Iron Sword", "SourceSansBold", 20, w, 20), false);
  assert.equal(oneLineFits("Iron Sword", "SourceSansBold", 20, 200, 19), false);
});

test("largestOneLine: the size TextScaled reaches on one line, clamped, or null under the minimum", () => {
  // 200x40 box: height-limited at 40, then the max clamp
  assert.equal(largestOneLine("Iron Sword", "SourceSansBold", 200, 40, { min: 12, max: 24 }), 24);
  assert.equal(largestOneLine("Iron Sword", "SourceSansBold", 200, 40, { min: 12, max: 100 }), 40);
  // 100x40: width-limited, 100 / (3.91 * 1.05) = 24.36
  assert.equal(Math.floor(largestOneLine("Iron Sword", "SourceSansBold", 100, 40, { min: 12, max: 100 })), 24);
  // too narrow for the minimum
  assert.equal(largestOneLine("Legendary Blade of Night", "SourceSansBold", 60, 20, { min: 14, max: 24 }), null);
});

test("TextScaled shows whole sizes: the largest whole size that fits (P13: a box 11.9998 px tall shows 11 px)", () => {
  assert.equal(largestOneLine("HP", "BuilderSansBold", 14.1089, 11.9998, { min: 11, max: 22 }), 11);
  assert.equal(largestOneLine("HP", "BuilderSansBold", 14.1089, 12.0002, { min: 11, max: 22 }), 12);
  assert.equal(largestOneLine("Iron Sword", "SourceSansBold", 100, 40, { min: 12, max: 100 }), 24);
  assert.equal(largestOneLine("HP", "BuilderSansBold", 14.1089, 10.9, { min: 11, max: 22 }), null);
});

// Probe 2026-10-07 (TextService:GetTextSize at 100 px): an emoji is 91 px wide in every font, and its
// variation selector (U+FE0F, as in 🗡️ and ❤️) draws nothing.
test("an emoji is 0.91 em wide in any font, and a variation selector adds nothing", () => {
  for (const font of FONTS) {
    assert.ok(Math.abs(textWidth("🥚", font, 100) - 91) < 1e-9, font);
    assert.ok(Math.abs(textWidth("🗡️", font, 100) - 91) < 1e-9, font);
    assert.ok(Math.abs(textWidth("🥚🥚", font, 100) - 182) < 1e-9, font);
  }
});
