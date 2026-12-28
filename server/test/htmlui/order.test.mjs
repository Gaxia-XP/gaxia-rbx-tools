import { test } from "node:test";
import assert from "node:assert/strict";
import { withBrowser } from "../../lib/htmlui/browser.mjs";
import { drawOrder, lettersOf, paintOrder, sortSiblings, wrongWay } from "../../lib/htmlui/order.mjs";
import { readPage } from "../../lib/htmlui/read.mjs";
import { pageWith, skip } from "./page.mjs";

const part = (i, ...boxes) => ({ i, solid: boxes, all: boxes });
const paintOf = (...order) => new Map(order.map((i, at) => [i, at]));

test("siblings keep their ZIndex while the page has them so", () => {
  const siblings = [{ z: 2, parts: [part(0, [0, 0, 50, 50])] }, { z: 1, parts: [part(1, [40, 0, 50, 50])] }, { z: 2, parts: [part(2, [80, 0, 50, 50])] }];
  assert.deepEqual(sortSiblings(siblings, paintOf(1, 0, 2)), { z: [2, 1, 2], order: [1, 0, 2] });
});

test("one whose part lies over a later sibling goes over it, and those after it stay over both", () => {
  const siblings = [
    { z: 2, parts: [part(0, [0, 0, 50, 50]), part(1, [45, 0, 20, 20])] },
    { z: 2, parts: [part(2, [60, 0, 50, 50])] },
    { z: 2, parts: [part(3, [0, 0, 200, 5])] },
  ];
  const { z, order } = sortSiblings(siblings, paintOf(0, 2, 3, 1));
  // The badge (1) is over the bar (3) too, but its card (0) is under it: that one can't be right, so it stays.
  assert.deepEqual([z, order], [[3, 2, 3], [1, 0, 2]]);
  assert.deepEqual(wrongWay(siblings[0].parts, siblings[2].parts, paintOf(0, 2, 3, 1)), [{ over: 1, under: 3, shade: false }]);
});

test("a shadow gives way to a box, and is told", () => {
  const card = { i: 0, solid: [[0, 0, 50, 50]], all: [[0, 0, 50, 50], [-20, -20, 90, 90]] };
  const siblings = [{ z: 2, parts: [card, part(1, [45, 0, 20, 20])] }, { z: 2, parts: [part(2, [60, 0, 50, 50])] }];
  const paint = paintOf(0, 2, 1);
  assert.deepEqual(sortSiblings(siblings, paint).order, [1, 0]);
  assert.deepEqual(wrongWay(siblings[1].parts, siblings[0].parts, paint), [{ over: 2, under: 0, shade: true }]);
});

/** An entrance that ends at the look an element has without it. */
const POP = "@keyframes pop{from{opacity:0;transform:scale(.5)}to{opacity:1;transform:none}}";

test("the painting order is Chrome's", { skip }, async () => {
  // Every pair of boxes covers the middle of the screen, so what Chrome finds there, from the top down, is the order.
  const looks = ["", "", "position:relative", "position:relative", "position:relative;z-index:2", "position:relative;z-index:-1", "position:relative;z-index:0", "opacity:.9", "translate:1px", "isolation:isolate",
    "contain:paint", "contain:size", "will-change:transform", "will-change:left", "will-change:z-index", "perspective:90px", "display:flex", "filter:brightness(1)", "animation:pop .1s both", "animation:pop .1s"];
  let seed = 7;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const tree = (depth) => Array.from({ length: 1 + random(3) }, () => {
    const look = looks[random(looks.length)];
    return `<div style="width:200px;height:100px;margin-bottom:-100px;background:red;${look}">${depth > 0 ? tree(depth - 1) : ""}</div>`;
  }).join("");
  await withBrowser(async (browser) => {
    const page = await browser.newPage({ width: 844, height: 390 });
    for (let k = 0; k < 40; k += 1) {
      const html = `<div data-ui="All" style="left:0;top:0;width:200px;height:100px;isolation:isolate">${tree(3)}</div>`;
      const { nodes } = await readPage(page, pageWith(html, POP), "phone");
      const seen = await page.eval(`document.elementsFromPoint(47 + 100, 50).filter((el) => el.dataset.node).map((el) => Number(el.dataset.node))`);
      const order = paintOrder(nodes);
      assert.equal(order.size, nodes.length);
      const flat = seen.filter((i) => nodes[i].box[3] === 100);
      assert.deepEqual([...flat].sort((a, b) => order.get(b) - order.get(a)), flat, html);
    }
  });
});

test("letters are painted when Chrome paints them", { skip }, async () => {
  const BOX = "width:200px;height:100px;margin-bottom:-100px;";
  // How the text's element is, how the block in it is, and whether the letters are over that block.
  const cases = [
    ["", "", true], ["position:relative", "", true], ["opacity:.99", "", true], ["", "display:flex", true], ["", "contain:size", true], ["isolation:isolate", "position:relative;z-index:-1", true],
    ["", "position:relative", false], ["opacity:.99", "opacity:.99", false], ["", "display:inline-block;vertical-align:top", false],
  ];
  const cells = cases.map(([outer, inner], k) => {
    const block = `<div style="${BOX}margin-top:-100px;background:#00f;${inner}"></div>`;
    return `<div data-ui="Cell${k}" style="left:${200 * (k % 3)}px;top:${100 * Math.floor(k / 3)}px;width:200px;height:100px;isolation:isolate;font:60px/100px Arial"><div style="${BOX}background:#fff;color:#0f0;${outer}">HHHHH${block}</div></div>`;
  });
  /** How many px of each cell of a picture are green. */
  const greenIn = async (data, count) => {
    const image = Object.assign(new Image(), { src: `data:image/png;base64,${data}` });
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height).getContext("2d");
    canvas.drawImage(image, 0, 0);
    return Array.from({ length: count }, (_, cell) => {
      const { data: rgba } = canvas.getImageData(200 * (cell % 3), 100 * Math.floor(cell / 3), 200, 100);
      return rgba.reduce((green, _, k) => green + Number(k % 4 === 0 && rgba[k] < 80 && rgba[k + 1] > 200 && rgba[k + 2] < 80), 0);
    });
  };
  await withBrowser(async (browser) => {
    const page = await browser.newPage({ width: 844, height: 390 });
    const { nodes } = await readPage(page, pageWith(cells.join("")), "phone");
    const { data } = await page.send("Page.captureScreenshot", { format: "png", clip: { x: 47, y: 0, width: 600, height: 300, scale: 1 } });
    const green = await page.eval(`(${greenIn})("${data}", ${cases.length})`);
    const order = paintOrder(nodes);
    cases.forEach(([outer, inner, isOver], k) => {
      assert.equal(green[k] > 100, isOver, `Chrome: ${outer} | ${inner}`);
      assert.equal(order.get(lettersOf(3 * k + 1)) > order.get(3 * k + 2), isOver, `${outer} | ${inner}`);
    });
  });
});

test("an animation that stays in effect makes a stacking context, for the properties Chrome does it for", { skip }, async () => {
  const from = {
    opacity: "0", transform: "scale(.5)", translate: "9px", rotate: "9deg", scale: ".5", filter: "blur(9px)", "backdrop-filter": "blur(9px)", "clip-path": "inset(9px)",
    perspective: "9px", "mask-image": "linear-gradient(#000,#000)", "mix-blend-mode": "multiply", isolation: "isolate", "transform-style": "preserve-3d", "z-index": "3", position: "relative", left: "9px", "background-color": "red",
  };
  const css = Object.entries(from).map(([prop, value]) => `@keyframes ${prop}{from{${prop}:${value}}}`).join("");
  await withBrowser(async (browser) => {
    const page = await browser.newPage({ width: 844, height: 390 });
    for (const fill of ["both", "none"]) {
      for (const [tag, line] of [["div", "height:20px;width:50px;"], ["span", "margin-right:-30px;"]]) {
        const pairs = Object.keys(from).map((prop) => `<div style="position:relative;z-index:0;font:20px/20px Arial"><${tag} style="${line}background:#f00;animation:${prop} .1s ${fill}">HHH</${tag}><${tag} style="${line}${tag === "div" ? "margin-top:-20px;" : ""}background:#00f">HHH</${tag}></div>`);
        const { nodes } = await readPage(page, pageWith(`<div data-ui="All" style="width:200px">${pairs.join("")}</div>`, css), "phone");
        const order = paintOrder(nodes);
        const got = nodes.filter((node, i) => nodes[i + 1]?.parent === node.parent && node.parent > 0).map((one) => order.get(one.i) > order.get(one.i + 1));
        const seen = await page.eval(`[...document.querySelectorAll("[data-ui] > div")].map(({ children: [one, two] }) => {
          const [a, b] = [one, two].map((el) => el.getBoundingClientRect());
          return document.elementFromPoint((Math.max(a.left, b.left) + Math.min(a.right, b.right)) / 2, a.top + 10) === one;
        })`);
        assert.deepEqual(got, seen, `${fill} ${tag}`);
        assert.equal(seen.filter(Boolean).length, fill === "both" ? 8 : 0);
      }
    }
  });
});

test("what makes a stacking context is over what isn't positioned, by its own ZIndex too", { skip }, async () => {
  const over = ["translate:1px", "isolation:isolate", "contain:layout", "contain:content", "will-change:transform", "will-change:left, opacity", "perspective:90px", "transform-style:preserve-3d", "position:sticky"];
  const plain = ["contain:size", "will-change:left", "will-change:z-index", "overflow:hidden", ""];
  await withBrowser(async (browser) => {
    const page = await browser.newPage({ width: 844, height: 390 });
    const looks = [...over, ...plain];
    const { nodes } = await readPage(page, pageWith(`<div data-ui="Row">${looks.map((look) => `<div style="height:9px;${look}"></div>`).join("")}<span style="contain:paint">x</span><span style="isolation:isolate">x</span></div>`), "phone");
    assert.deepEqual(nodes.slice(1).map((node) => drawOrder(node, nodes)), [...over.map(() => 2), ...plain.map(() => 1), 1, 2]);
  });
});
