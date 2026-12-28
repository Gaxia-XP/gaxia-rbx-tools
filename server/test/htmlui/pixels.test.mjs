import { test } from "node:test";
import assert from "node:assert/strict";
import { syncBuiltinESMExports } from "node:module";
import zlib from "node:zlib";
import { bleed, cropped, hasColour, middleOf, oneColour, samePicture, squeezed, stretches, whiten } from "../../lib/htmlui/pixels.mjs";
import { encodePng } from "../../lib/studio/png.mjs";

const [RED, BLUE, MAGENTA] = [[255, 0, 0], [0, 0, 255], [255, 0, 255]];
const row = (...pixels) => Uint8Array.from(pixels.flat());
const pixel = (rgba, k) => [...rgba.slice(k * 4, k * 4 + 4)];

test("a clear pixel takes the colour of the nearest visible one", () => {
  const rgba = row([...RED, 255], [...MAGENTA, 0], [...MAGENTA, 0], [...MAGENTA, 0], [...BLUE, 255]);
  assert.equal(bleed(rgba, 5, 1), true);
  assert.deepEqual([pixel(rgba, 1), pixel(rgba, 3)], [[...RED, 0], [...BLUE, 0]]);
  assert.notDeepEqual(pixel(rgba, 2), [...MAGENTA, 0]);
  assert.deepEqual([0, 1, 2, 3, 4].map((k) => pixel(rgba, k)[3]), [255, 0, 0, 0, 255]);
});

test("the colour goes up, down and sideways, and not around the picture's sides", () => {
  // Red at the end of the first row, blue at the start of the last.
  const clear = [...MAGENTA, 0];
  const rgba = row(clear, clear, [...RED, 255], clear, clear, clear, [...BLUE, 255], clear, clear);
  bleed(rgba, 3, 3);
  assert.deepEqual([pixel(rgba, 1), pixel(rgba, 5), pixel(rgba, 3), pixel(rgba, 7)], [[...RED, 0], [...RED, 0], [...BLUE, 0], [...BLUE, 0]]);
});

test("alpha 8 and up keep their bytes; a fainter pixel takes the colour beside it and keeps its alpha", () => {
  const rgba = row([10, 20, 30, 255], [90, 80, 70, 8], [...MAGENTA, 7], [...MAGENTA, 1]);
  assert.equal(bleed(rgba, 4, 1), true);
  assert.deepEqual([0, 1, 2, 3].map((k) => pixel(rgba, k)), [[10, 20, 30, 255], [90, 80, 70, 8], [90, 80, 70, 7], [90, 80, 70, 1]]);
});

test("where all is faint, the most opaque pixels give the colour", () => {
  const rgba = row([...MAGENTA, 2], [...RED, 5], [...MAGENTA, 0]);
  assert.equal(bleed(rgba, 3, 1), true);
  assert.deepEqual([0, 1, 2].map((k) => pixel(rgba, k)), [[...RED, 2], [...RED, 5], [...RED, 0]]);
});

test("a picture with nothing visible, and one with nothing clear, stay as they are; so does one that has bled", () => {
  assert.equal(bleed(row([...MAGENTA, 0], [...RED, 0]), 2, 1), false);
  assert.equal(bleed(row([...MAGENTA, 255], [...RED, 255]), 2, 1), false);
  const once = row([...RED, 255], [...MAGENTA, 0]);
  assert.deepEqual([bleed(once, 2, 1), bleed(once, 2, 1)], [true, false]);
});

test("one colour: that of the most opaque pixel, when no pixel is seen as another", () => {
  assert.equal(oneColour(row([232, 69, 44, 200], [232, 69, 44, 255], [230, 70, 44, 90], [0, 0, 0, 0]), 4, 1), "#E8452C");
  // 60 of 255 off, in a pixel that shows 1/32 of it: under 2. And in one that shows a tenth.
  assert.equal(oneColour(row([232, 69, 44, 255], [172, 69, 44, 8]), 2, 1), "#E8452C");
  assert.equal(oneColour(row([232, 69, 44, 255], [172, 69, 44, 26]), 2, 1), null);
  assert.equal(oneColour(row([255, 255, 255, 255], [0, 0, 0, 31]), 2, 1), null);
  assert.equal(oneColour(row([...MAGENTA, 0]), 1, 1), null);
});

test("whitened, a picture keeps its alpha", () => {
  const rgba = row([...RED, 255], [...BLUE, 9]);
  assert.deepEqual([whiten(rgba), [...rgba], whiten(rgba)], [true, [255, 255, 255, 255, 255, 255, 255, 9], false]);
});

test("one level off is the same picture; a colour counts only where a pixel is seen", () => {
  const png = (...pixels) => encodePng(pixels.length, 1, row(...pixels));
  const first = png([100, 50, 0, 255], [100, 50, 0, 128], [100, 50, 0, 3]);
  assert.equal(samePicture(first, png([101, 49, 1, 255], [102, 48, 0, 127], [100, 50, 0, 3])), true);
  assert.equal(samePicture(first, png([102, 50, 0, 255], [100, 50, 0, 128], [100, 50, 0, 3])), false);
  assert.equal(samePicture(first, png([100, 50, 0, 255], [100, 50, 0, 126], [100, 50, 0, 3])), false);
  assert.equal(samePicture(first, png([100, 50, 0, 255], [100, 50, 0, 128])), false);
  // Alpha 7 took the colour beside it, alpha 8 kept its own: one level apart, before they were bled.
  assert.equal(samePicture(png([255, 0, 0, 255], [0, 0, 255, 8]), png([255, 0, 0, 255], [255, 0, 0, 7])), true);
  assert.equal(samePicture(first, Buffer.from("no PNG")), false);
});

test("pictures of two sizes are told apart by their headers, with nothing unpacked", (t) => {
  const inflate = t.mock.method(zlib, "inflateSync");
  syncBuiltinESMExports();
  t.after(() => {
    inflate.mock.restore();
    syncBuiltinESMExports();
  });
  const [one, two] = [encodePng(2, 3, new Uint8Array(24)), encodePng(3, 2, new Uint8Array(24))];
  assert.deepEqual([samePicture(one, two), inflate.mock.callCount()], [false, 0]);
  assert.deepEqual([samePicture(one, encodePng(2, 3, new Uint8Array(24).fill(1))), inflate.mock.callCount()], [true, 2]);
});

test("a picture still has the colour it had when it is one level off, as seen", () => {
  assert.equal(hasColour(row([232, 69, 44, 255], [230, 69, 44, 255]), 2, 1, "#E9452C"), true);
  assert.equal(hasColour(row([232, 69, 44, 255]), 1, 1, "#EA452C"), false);
  // At alpha 51 five levels are one that is seen.
  assert.deepEqual([[205, 0, 0, 51], [215, 0, 0, 51]].map((pixel) => hasColour(row(pixel), 1, 1, "#C80000")), [true, false]);
  assert.equal(hasColour(row([255, 0, 0, 255], [0, 0, 255, 255]), 2, 1, "#FF0000"), false);
});

/** `w` x 2 px: the ends slant, and between them each column is `step` levels lighter than the one before. */
const slanted = (w, end, step) => row(...[1, 0].flatMap((y) => Array.from({ length: w }, (_, x) => {
  const inside = x >= y * (end / 2) && x < w - (1 - y) * (end / 2);
  return [100 + Math.round(Math.min(Math.max(x - end, 0), w - 2 * end) * step), 0, 0, inside ? 255 : 0];
})));

test("the middle is the longest run of columns like the one before, a third of the width or more", () => {
  assert.deepEqual(middleOf(slanted(60, 10, 0), 60, 2), { left: 5, right: 5 });
  assert.deepEqual(middleOf(slanted(60, 10, 1), 60, 2), { left: 5, right: 5 });
  assert.equal(middleOf(slanted(60, 10, 2), 60, 2), null);
  // A gradient with Chrome's noise in it: up to 3 in a pixel, and under 1 a column.
  const noisy = slanted(60, 10, 0.5);
  noisy.forEach((n, k) => { if (k % 4 === 0) noisy[k] = n + (((k / 4) % 3) - 1) * (k < 240 ? 1 : -1); });
  assert.deepEqual(middleOf(noisy, 60, 2), { left: 5, right: 5 });
  // Alike by their colours, and one of them clear: that is no middle.
  assert.equal(middleOf(row(...Array.from({ length: 9 }, (_, x) => [255, 255, 255, x % 2 ? 255 : 0])), 9, 1), null);
});

test("a middle found before is still one when each column is a level off, and not with a line in it", () => {
  const off = slanted(60, 10, 1);
  // Two levels off its neighbours at each other column: as a new middle that is none.
  off.forEach((n, k) => { if (k % 8 === 0) off[k] = n + 2; });
  assert.deepEqual([middleOf(off, 60, 2), stretches(off, 60, 2, { left: 5, right: 5 })], [null, true]);
  for (const y of [0, 1]) off[(y * 60 + 30) * 4] += 40;
  assert.equal(stretches(off, 60, 2, { left: 5, right: 5 }), false);
  assert.equal(stretches(off, 60, 2, { left: 32, right: 5 }), true);
  assert.equal(stretches(slanted(20, 5, 0), 20, 2, { left: 15, right: 5 }), false, "there is nothing between them");
});

test("squeezed, the middle is 16 columns from all along it, and the ends are as they were", () => {
  const before = slanted(60, 10, 1);
  const { data, width } = squeezed(before, 60, 2, { left: 10, right: 10 });
  assert.deepEqual([width, data.length], [36, 36 * 2 * 4]);
  for (const y of [0, 1]) {
    for (let x = 0; x < 10; x += 1) assert.deepEqual([pixel(data, y * 36 + x), pixel(data, y * 36 + 26 + x)], [pixel(before, y * 60 + x), pixel(before, y * 60 + 50 + x)]);
  }
  const reds = Array.from({ length: 16 }, (_, k) => pixel(data, 10 + k)[0]);
  assert.deepEqual([reds[0] - 100, 140 - reds[15]].map((n) => n >= 0 && n <= 2), [true, true]);
  assert.ok(reds.every((red, k) => k === 0 || (red - reds[k - 1] >= 2 && red - reds[k - 1] <= 3)), reds.join());
});

test("a middle of 16 columns or fewer isn't squeezed", () => {
  const before = slanted(30, 10, 0);
  assert.deepEqual(squeezed(before, 30, 2, { left: 10, right: 10 }), { data: before, width: 30 });
});

test("cropped, a picture is its own top left part", () => {
  assert.deepEqual([...cropped(row([...RED, 1], [...BLUE, 2], [...MAGENTA, 3], [...RED, 4], [...BLUE, 5], [...MAGENTA, 6]), 3, [2, 2])], [...row([...RED, 1], [...BLUE, 2], [...RED, 4], [...BLUE, 5])]);
});
