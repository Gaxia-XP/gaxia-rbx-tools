import { test } from "node:test";
import assert from "node:assert/strict";
import { SMALLEST, builtIn, drawnBox, fitBlock, fitInside, fitLines, fitPhone, predict } from "../../lib/htmlui/fit.mjs";

const near = (got, want, by) => got.forEach((n, k) => assert.ok(Math.abs(n - want[k]) <= by, `${got} is not ${want}`));
const at = (box, parent) => ({ box, parent });
const dash = fitBlock(at([676, 281, 66, 66], [750, 369]), at([1153.7, 573.7, 102.3, 102.3], [1280, 720]));

test("a block passes through both pages, pinned to its corner", () => {
  assert.deepEqual(dash, { Size: [0.068, 15, 0.105691, 27], Position: [0.969333, 15, 0.937669, 1], AnchorPoint: [1, 1], aspect: 1, min: [56.3, 56.3], max: null, block: true });
  near(predict(dash, [750, 369]), [676, 281, 66, 66], 0.5);
  near(predict(dash, [1280, 720]), [1153.7, 573.7, 102.3, 102.3], 0.5);
  near(predict(dash, [640, 360]), [576.9, 280, 58.5, 58.5], 0.1); // Studio drew 576.85, 280.04, 58.52
});

test("a block of any shape is within half a pixel of both pages", () => {
  const screens = [[750, 369], [1280, 720]];
  // Its size on the desktop page: as large as the screen makes it, and a little off that.
  for (const shape of [10, 7.88, 4.46, 2, 1.04, 1, 0.9, 0.5, 0.1]) {
    for (const long of [57.3, 131, 268.4, 340.7]) {
      for (const grown of [1.2, 1.55, 1.717]) {
        const [w, h] = shape > 1 ? [long, long / shape] : [long * shape, long];
        for (const [left, top] of [[0, 0], [0.5, 0.5], [1, 1], [0, 0.5]]) {
          const boxes = screens.map(([W, H], k) => [w, h].map((n) => (k === 0 ? n : n * grown))).map(([bw, bh], k) => [(screens[k][0] - bw) * left, (screens[k][1] - bh) * top, bw, bh]);
          const fit = fitBlock(...boxes.map((box, k) => at(box, screens[k])));
          assert.equal(fit.block, true);
          near(predict(fit, screens[0]), boxes[0], 0.01);
          near(predict(fit, screens[1]), boxes[1], 0.5);
        }
      }
    }
  }
});

test("a block whose shape differs a little on the desktop page has its longer side from there", () => {
  // 7.8 to 1 on the phone page. There 8 to 1 and 7.65 to 1.
  for (const high of [150, 156.9]) {
    const [, , w, h] = predict(fitBlock(at([24, 270, 702, 90], [750, 369]), at([40, 540, 1200, high], [1280, 720])), [1280, 720]);
    near([w, h], [1200, 1200 / 7.8], 0.5);
  }
  const [, , w, h] = predict(fitBlock(at([24, 20, 40, 300], [750, 369]), at([40, 40, 81, 600], [1280, 720])), [1280, 720]);
  near([w, h], [80, 600], 0.5);
});

test("a block in an element that is about as wide on both pages has the size of both, and no steep line", () => {
  const screens = [[0, 0, 750, 369], [0, 0, 1280, 720]];
  // The element around it: as wide on both pages, a little wider or a little narrower there, or as high.
  for (const [here, there] of [[[151, 60], [152, 104]], [[152.67, 60], [150, 104]], [[150.67, 60], [150.67, 104]], [[151, 60], [151, 104]], [[140, 60], [262, 60]], [[140, 60], [262, 61.3]], [[140, 60.4], [262, 59.2]]]) {
    const cards = [[200.3, 100.7, ...here], [341.6, 200.2, ...there]];
    const card = builtIn(fitLines(...cards.map((box, k) => at(box, screens[k].slice(2)))), screens[1]);
    // Its shape on the desktop page: the same, and 2.4 % off.
    for (const [w, h] of [[137.6, 34.4], [137.6, 33.6]]) {
      for (const [from, to] of [[[86, 21.5], [w, h]], [[w, h], [86, 21.5]]]) {
        const boxes = [[cards[0][0] + 7.3, cards[0][1] + 8.1, ...from], [cards[1][0] + 5.8, cards[1][1] + 12.9, ...to]];
        const fit = fitBlock(at([7.3, 8.1, ...from], here), at([boxes[1][0] - card[0], boxes[1][1] - card[1], ...to], card.slice(2)));
        const where = JSON.stringify({ here, there, from, to, fit });
        assert.equal(fit.block, true);
        near(predict(fit, here), [7.3, 8.1, ...from], 0.01);
        const [x, , wide, high] = builtIn(fit, card);
        const least = from[0] * SMALLEST;
        assert.ok(Math.abs(wide - Math.max(least, to[0])) <= 0.5 && Math.abs(high - Math.max(least, to[0]) * (from[1] / from[0])) <= 0.5, where);
        // In one of the very same width a Position can't tell the pages apart.
        assert.ok(card[2] === here[0] || Math.abs(x - boxes[1][0]) <= 0.5, where);
        assert.ok(Math.abs(fit.Size[0]) <= 2 && Math.abs(fit.Size[2]) <= 2, where);
      }
    }
  }
});

test("what is as large as its element is that on both pages, also where that is built a part of a px off", () => {
  for (const wide of [1231.6, 1232, 1232.4]) assert.deepEqual(fitLines(at([0, 0, 720, 40], [720, 40]), at([0, 0, 1232, 80], [wide, 80])).Size, [1, 0, 1, 0]);
});

test("a part that nothing holds to its shape has each side of its own", () => {
  const fit = fitLines(at([24, 270, 702, 90], [750, 369]), at([40, 540, 1200, 150], [1280, 720]));
  assert.deepEqual([fit.aspect, fit.min, fit.block], [null, null, false]);
  near(predict(fit, [1280, 720]), [40, 540, 1200, 150], 0.8);
});

test("a part that is much larger on the desktop page never gets smaller than 640/750 of its phone size", () => {
  const screens = [[750, 369], [1280, 720]];
  const fit = fitLines(at([300, 100, 40, 20], screens[0]), at([500, 200, 200, 30], screens[1]));
  assert.deepEqual([fit.min, fit.aspect, fit.block], [[34.1, 0], null, false]);
  near(predict(fit, screens[0]), [300, 100, 40, 20], 0.01);
  near(predict(fit, screens[1]), [500, 200, 200, 30], 0.6);
  // The line alone would leave 7 px of it.
  assert.equal(predict(fit, [640, 360])[2], 34.1);
  // Upright, and in an element that is about as wide on both pages.
  assert.deepEqual(fitLines(at([300, 20, 30, 60], screens[0]), at([500, 20, 40, 400], screens[1])).min, [0, 51.2]);
  assert.deepEqual(fitLines(at([10, 5, 60, 20], [150, 60]), at([10, 5, 100, 20], [152, 60])).min, [51.2, 0]);
  // In one that is narrower on the desktop page, and so wider on a small phone: the line goes down that way.
  const narrows = [[700, 40], [400, 40]];
  const tag = fitLines(at([320, 10, 60, 20], narrows[0]), at([50, 10, 300, 20], narrows[1]));
  assert.deepEqual(tag.min, [51.2, 0]);
  near(predict(tag, narrows[0]), [320, 10, 60, 20], 0.01);
  near(predict(tag, narrows[1]), [50, 10, 300, 20], 0.6);
  assert.equal(predict(tag, [762, 40])[2], 51.2);
  // One that the desktop page has smaller yet stops at that size.
  assert.deepEqual(fitLines(at([10, 5, 60, 20], [150, 60]), at([10, 5, 20, 20], [140, 60])).min, [20, 0]);
  // The line alone would leave 11 px of it on a screen larger than the desktop page.
  const shrinks = fitLines(at([20, 20, 100, 40], screens[0]), at([20, 20, 60, 40], screens[1]));
  assert.deepEqual([shrinks.min, predict(shrinks, screens[0])[2], predict(shrinks, screens[1])[2], predict(shrinks, [1920, 1080])[2]].map((n) => (Array.isArray(n) ? n : Math.round(n))), [[60, 0], 100, 60, 60]);
  // Not where the line is no smaller there and for a fill that a script sizes.
  assert.equal(fitLines(at([300, 100, 100, 20], screens[0]), at([500, 200, 120, 30], screens[1])).min, null);
  assert.equal(fitLines(at([0, 0, 40, 20], screens[0]), at([0, 0, 200, 30], screens[1]), [0, 0.5]).min, null);
});

test("a bar that changes shape follows both pages and is no block", () => {
  const bar = fitBlock(at([4, 285, 742, 80], [750, 369]), at([6, 594, 1268, 120], [1280, 720]));
  assert.deepEqual([bar.block, bar.aspect, bar.min, bar.AnchorPoint], [false, null, null, [0.5, 1]]);
  near(predict(bar, [640, 360]), [3.6, 277.1, 632.9, 79], 0.1);
});

test("a block never gets smaller than 640/750 of its phone size", () => {
  const icon = fitBlock(at([10, 10, 40, 40], [750, 369]), at([20, 20, 200, 200], [1280, 720]));
  assert.deepEqual(predict(icon, [320, 180]).slice(2), [34.1, 34.1]);
});

test("in a parent of one size there is no offset", () => {
  const same = fitBlock(at([10, 5, 40, 20], [100, 50]), at([10, 5, 40, 20], [100, 50]));
  assert.deepEqual([same.Size, same.Position], [[0.4, 0, 0.4, 0], [0.1, 0, 0.1, 0]]);
  // One that grows or shrinks in that has no way to: it is as on the phone page.
  for (const by of [0.9, 1.5]) near(predict(fitBlock(at([10, 5, 40, 20], [100, 50]), at([10, 5, 40 * by, 20 * by], [100, 50])), [100, 50]), [10, 5, 40, 20], 0.01);
});

test("in a parent of one size that is built a rounding larger or smaller, a part is as on the phone page there too", () => {
  for (const off of [-0.0004, -0.0001, 0, 0.0001, 0.0004]) {
    const [here, there] = [[194, 134], [194 + off, 134 - off]];
    // One that moves, one that grows, one that shrinks, and a block of each.
    for (const [from, to] of [[[4, 9, 40, 16], [24, 30, 40, 16]], [[4, 9, 60, 16], [4, 9, 120, 30]], [[4, 9, 120, 30], [4, 9, 60, 20]], [[4, 9, 20, 20], [14, 20, 30, 30]], [[14, 20, 90, 20], [4, 9, 89, 19.78]]]) {
      const fit = fitBlock(at(from, here), at(to, there));
      const where = JSON.stringify({ off, from, to, fit });
      // The element is built that much off on the phone page too.
      for (const parent of [here, there]) predict(fit, parent).forEach((n, k) => assert.ok(Math.abs(n - from[k]) <= 0.05, `${predict(fit, parent)} ${where}`));
      assert.ok([fit.Size, fit.Position].every(([x, , y]) => Math.abs(x) <= 1 && Math.abs(y) <= 1), where);
    }
  }
});

test("inside a block everything is a Scale around its centre", () => {
  const fit = fitInside([20, 30, 10, 20], [10, 10, 100, 50]);
  assert.deepEqual(fit, { Size: [0.1, 0, 0.4, 0], Position: [0.15, 0, 0.6, 0], AnchorPoint: [0.5, 0.5], aspect: null, min: null, max: null, block: false });
  near(predict(fit, [200, 100]), [20, 40, 20, 40], 0.001);
});

test("without a desktop page a block grows by the smaller axis, up to 1.6x", () => {
  const corner = fitPhone([650, 319, 100, 50], [750, 369]);
  assert.deepEqual([corner.AnchorPoint, corner.aspect, corner.min, corner.max, corner.block], [[1, 1], 2, [85.3, 42.7], [160, 80], true]);
  assert.deepEqual([corner.Size[1], corner.Size[3], corner.Position[1], corner.Position[3]], [0, 0, 0, 0]);
  near(predict(corner, [750, 369]), [650, 319, 100, 50], 0.01);
  near(predict(corner, [1920, 1080]), [1760, 1000, 160, 80], 0.01);
  near(predict(corner, [640, 360]), [554.7, 317.3, 85.3, 42.7], 0.1);
  // Between the two it goes with the smaller axis: 900 is 1.2 times as wide, 900 high is far more.
  near(predict(corner, [900, 900]).slice(2), [120, 60], 0.01);
  near(predict(corner, [3000, 442.8]).slice(2), [120, 60], 0.01);
  // Never smaller than on the smallest phone. One in the middle stays there, and the caller can say where it is pinned.
  near(predict(corner, [320, 180]).slice(2), [85.3, 42.7], 0.1);
  near(predict(fitPhone([325, 160, 100, 50], [750, 370]), [1920, 1080]), [880, 500, 160, 80], 0.01);
  assert.deepEqual(fitPhone([0, 0, 100, 50], [100, 50], [1, 1]).AnchorPoint, [1, 1]);
});

test("a wrapper with no height takes the box around its children", () => {
  const node = (i, parent, box, more) => ({ i, parent, box, shown: true, mock: false, ...more });
  const nodes = [node(0, -1, [476, 3, 274, 0]), node(1, 0, [476, 3, 274, 12]), node(2, 0, [478, 10, 64, 96]), node(3, 2, [0, 0, 1, 1])];
  assert.deepEqual(drawnBox(nodes[0], nodes), [476, 3, 274, 103]);
  assert.deepEqual(drawnBox(nodes[2], nodes), [478, 10, 64, 96]);
  // A hidden child and a mock one don't count; a child with no area of its own gives what it holds.
  const nested = [node(0, -1, [5, 5, 0, 0]), node(1, 0, [5, 5, 20, 0]), node(2, 1, [6, 6, 10, 10]), node(3, 0, [900, 0, 9, 9], { shown: false }), node(4, 0, [900, 0, 9, 9], { mock: true })];
  assert.deepEqual(drawnBox(nested[0], nested), [6, 6, 10, 10]);
});

test("a wrapper with no size takes in its own text, and hidden parts when it holds nothing else", () => {
  const node = (i, parent, box, more) => ({ i, parent, box, textBox: null, shown: true, mock: false, ...more });
  assert.deepEqual(drawnBox(node(0, -1, [50, 5, 0, 20], { textBox: [40, 5, 20, 20] }), []), [40, 5, 20, 20]);
  const toast = [node(0, -1, [5, 5, 0, 0]), node(1, 0, [5, 5, 80, 20], { shown: false })];
  assert.deepEqual(drawnBox(toast[0], toast), [5, 5, 80, 20]);
});
