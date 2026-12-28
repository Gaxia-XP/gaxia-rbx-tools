import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { withBrowser } from "../../lib/htmlui/browser.mjs";
import { artGroups, cutAll, cutArt } from "../../lib/htmlui/art.mjs";
import { loadFamilies } from "../../lib/htmlui/fonts.mjs";
import { sameImage } from "../../lib/htmlui/pixels.mjs";
import { readPage } from "../../lib/htmlui/read.mjs";
import { styleAll } from "../../lib/htmlui/styles.mjs";
import { decodePng } from "../../lib/studio/burst.mjs";
import { crc32, encodePng } from "../../lib/studio/png.mjs";
import { fixture, oneLevelOff, pageWith, skip } from "./page.mjs";

const families = loadFamilies(fixture("families"));
const read = async (file) => {
  const snapshot = await readPage(page, file, "phone");
  return artGroups(snapshot, styleAll(snapshot, families));
};

let page, groups, done, closed;
before(async () => {
  if (skip) return;
  await new Promise((ready, failed) => {
    closed = withBrowser(async (browser) => {
      page = await browser.newPage({ width: 844, height: 390 });
      groups = await read(fixture("phone.html"));
      ready();
      await new Promise((resolve) => (done = resolve));
    });
    closed.catch(failed);
  });
});
after(() => {
  done?.();
  return closed;
});

/** The shop page again, after a test that read another one. */
const shop = async () => (groups = await read(fixture("phone.html")));
const group = (name) => groups.find((g) => g.name === name);
const pick = (name) => ({ whole: group(name).whole, file: group(name).file });

/** A PNG's pixels: its size, the alpha at a point, and the colours of its opaque pixels. */
async function pixels(png) {
  const { w, h, data } = await page.eval(`(async () => {
    const img = new Image(); img.src = "data:image/png;base64,${png.toString("base64")}"; await img.decode();
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const g = c.getContext("2d"); g.drawImage(img, 0, 0);
    return { w: c.width, h: c.height, data: [...g.getImageData(0, 0, c.width, c.height).data] };
  })()`);
  const at = (x, y) => data.slice((y * w + x) * 4, (y * w + x) * 4 + 4);
  const colours = new Set();
  for (let k = 0; k < data.length; k += 4) if (data[k + 3] === 255) colours.add(`#${data.slice(k, k + 3).map((n) => n.toString(16).padStart(2, "0")).join("").toUpperCase()}`);
  return { size: [w, h], alpha: (x, y) => at(x, y)[3], colours: [...colours].sort() };
}
/** The same picture with one channel of its middle pixel `n` levels up. */
const plus = async (png, n) => Buffer.from(await page.eval(`(async () => {
  const img = new Image(); img.src = "data:image/png;base64,${png.toString("base64")}"; await img.decode();
  const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
  const g = c.getContext("2d"); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height); d.data[((c.height >> 1) * c.width + (c.width >> 1)) * 4] += ${n}; g.putImageData(d, 0, 0);
  return c.toDataURL("image/png").split(",")[1];
})()`), "base64");

test("an icon with no text inside is one picture; a shape around text is the shape alone; an img is its file", { skip }, () => {
  assert.deepEqual(pick("Coins_Icon"), { whole: true, file: null });
  assert.deepEqual(pick("Badge"), { whole: false, file: null });
  assert.match(pick("Card_Img").file, /^data:image\/png/);
  assert.deepEqual(groups.map((g) => g.name), ["Coins_Icon", "Card_Icon", "Card_Img", "Card_Img_2", "Badge", "Paper", "Masked"]);
});

test("an img that is framed, cropped or mirrored is cut, not taken as its file", { skip }, async () => {
  const src = group("Card_Img").file;
  const looks = ["border: 1px solid #000", "object-fit: cover", "border-radius: 4px", "border-radius: 0 4px 4px 0", "border-radius: 0 0 0 4px", "background: #fff", "transform: scaleX(-1)", "scale: -1 1", "padding: 2px", "outline: 2px solid #00f"];
  for (const look of looks) assert.equal((await read(pageWith(`<img data-ui="A" src="${src}" style="width:9px;height:19px;${look}">`)))[0].file, null, look);
  const within = async (outside, look = "") => (await read(pageWith(`<div data-ui="A" style="${outside}"><img src="${src}" style="${look}"></div>`)))[0].file;
  for (const look of ["transform:scaleX(-1)", "scale:-1 1", "scale:1 -1"]) assert.equal(await within(look), null, look);
  // One way by what it is in and the other by itself: it stands on its head.
  assert.equal(await within("transform:scaleX(-1)", "transform:scaleY(-1)"), null);
  assert.equal(await within("rotate:y 180deg"), null);
  // Mirrored twice is as it was, and larger isn't mirrored.
  assert.equal(await within("scale:-1 1", "transform:scaleX(-1)"), src);
  assert.equal(await within("scale:2"), src);
});

test("the picture has only that shape, on transparent, at 3x", { skip }, async () => {
  await shop();
  const badge = await cutArt(page, group("Badge"));
  const px = await pixels(badge.png);
  assert.deepEqual([px.size, px.alpha(0, 0)], [[180, 72], 0]); // a clipped corner
  assert.deepEqual(px.colours, ["#D64146"]); // no letters on it
  assert.deepEqual([badge.scale, badge.outset], [3, [0, 0, 0, 0]]);
});

test("neither its own fade nor a parent's tilt and fade is in the picture", { skip }, async () => {
  await shop();
  const paper = await pixels((await cutArt(page, group("Paper"))).png);
  assert.equal(paper.alpha(60, 90), 255);
  const icon = await pixels((await cutArt(page, group("Card_Icon"))).png);
  assert.deepEqual([icon.size, icon.alpha(0, 0), icon.alpha(71, 71), icon.colours], [[72, 72], 255, 255, ["#E77F5A"]]);
  const [faded] = await read(pageWith('<div data-ui="A" style="opacity:.3;overflow:hidden;width:5px;height:5px;clip-path:inset(1px)"><svg data-ui="B" width="24" height="24"><path d="M0 0H24V24H0z"/></svg></div>'));
  assert.equal(faded.name, "A");
  const inner = (await read(pageWith('<div data-ui="A" style="opacity:.3;overflow:hidden;width:5px;height:5px"><svg data-ui="B" width="24" height="24"><path d="M0 0H24V24H0z"/></svg></div>')))[0];
  const px = await pixels((await cutArt(page, inner)).png);
  assert.deepEqual([px.size, px.alpha(70, 70)], [[72, 72], 255]);
});

test("a shadow reaches past the box and the outset says how far", { skip }, async () => {
  await shop();
  assert.deepEqual((await cutArt(page, group("Paper"))).outset, [0, 0, 0, 3]);
});

test("a hidden element inside a whole picture stays hidden", { skip }, async () => {
  await shop();
  assert.deepEqual((await pixels((await cutArt(page, group("Paper"))).png)).colours, ["#000000", "#FFF6E2"]);
});

test("a ::before is in the picture of an element that is one", { skip }, async () => {
  const [a] = await read(pageWith('<div data-ui="A" class="a"></div>', '.a{width:20px;height:20px;background:#fff;clip-path:inset(0)}.a::before{content:"";position:absolute;left:5px;top:5px;width:5px;height:5px;background:#f00}'));
  assert.deepEqual((await pixels((await cutArt(page, a)).png)).colours, ["#FF0000", "#FFFFFF"]);
});

test("a side over 1024 px lowers the scale; a part in the page's corner is cut whole", { skip }, async () => {
  const [wide, corner] = await read(pageWith('<svg data-ui="Wide" width="600" height="60" style="top:100px"><path d="M0 0H600V60H0z"/></svg><svg data-ui="Corner" width="30" height="30" style="left:-47px;top:0;filter:drop-shadow(-2px -2px 0 #f00)"><path d="M0 0H30V30H0z"/></svg>'));
  const cut = await cutArt(page, wide);
  assert.deepEqual([Math.round(cut.scale * 1e4) / 1e4, (await pixels(cut.png)).size[0]], [1.7067, 1024]);
  assert.deepEqual((await cutArt(page, corner)).outset, [2, 2, 0, 0]);
});

test("an element that draws nothing itself has no picture", { skip }, async () => {
  const found = await read(pageWith('<div data-ui="A" style="filter:grayscale(1)">hi</div>'));
  assert.deepEqual([await cutArt(page, found[0]), (await cutAll(page, found, new Map())).art.size], [null, 0]);
});

test("one level off is the same picture, two levels is not", { skip }, async () => {
  await shop();
  const first = (await cutArt(page, group("Badge"))).png;
  const near = await plus(first, 1);
  assert.equal(await sameImage(page, first, near), true);
  assert.equal(await sameImage(page, first, await plus(first, 2)), false);
  assert.equal(await sameImage(page, first, (await cutArt(page, group("Card_Icon"))).png), false);
});

/** A PNG's pixels as [r, g, b, a], also the colours under the clear ones, which a canvas loses. */
function raw(png) {
  const { data } = decodePng(png);
  return Array.from({ length: data.length / 4 }, (_, k) => [...data.slice(k * 4, k * 4 + 4)]);
}
const img = (png) => `<img data-ui="A" src="data:image/png;base64,${png.toString("base64")}" style="width:9px;height:9px">`;
const CIRCLE = '<svg data-ui="B" width="24" height="24"><circle cx="12" cy="12" r="11" fill="#2E7DD7"/></svg>';
/** 6x6: an orange square on magenta clear pixels. */
const MAGENTA_UNDER = encodePng(6, 6, Uint8Array.from({ length: 144 }, (_, k) => {
  const [x, y] = [(k >> 2) % 6, Math.floor((k >> 2) / 6)];
  return (x > 1 && x < 4 && y > 1 && y < 4 ? [240, 150, 40, 255] : [255, 0, 255, 0])[k % 4];
}));

test("cutAll: a page's own PNG and a cut one have no foreign colour under clear pixels", { skip }, async () => {
  const { pictures, errors } = await cutAll(page, await read(pageWith(img(MAGENTA_UNDER) + CIRCLE)), new Map());
  assert.deepEqual([pictures.map((p) => p.name), errors], [["A", "B"], []]);
  for (const { name, png } of pictures) {
    const found = raw(png);
    const seen = new Set(found.filter((p) => p[3] >= 8).map((p) => p.slice(0, 3).join()));
    const clear = found.filter((p) => p[3] === 0);
    assert.ok(clear.length > 0, name);
    assert.deepEqual(clear.filter((p) => !seen.has(p.slice(0, 3).join())), [], name);
  }
});

test("a cut circle with a white dot has about its colour under every clear pixel", { skip }, async () => {
  const { pictures } = await cutAll(page, await read(pageWith(CIRCLE.replace("</svg>", '<circle cx="12" cy="12" r="3" fill="#fff"/></svg>'))), new Map());
  const clear = raw(pictures[0].png).filter((p) => p[3] === 0);
  assert.ok(clear.length > 0);
  assert.deepEqual(clear.filter((p) => [0x2e, 0x7d, 0xd7].some((n, k) => Math.abs(p[k] - n) > 25)), []);
});

/** A PNG of a kind encodePng doesn't write, one row high. `key`: the colour that is clear (tRNS). */
function oddPng({ width, depth, type, key, row }) {
  const chunk = (name, data) => {
    const body = Buffer.concat([Buffer.from(name), data]);
    const [size, crc] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, crc]);
  };
  return Buffer.concat([MAGENTA_UNDER.subarray(0, 8), chunk("IHDR", Buffer.from([0, 0, 0, width, 0, 0, 0, 1, depth, type, 0, 0, 0])),
    ...(key ? [chunk("tRNS", Buffer.from(key.flatMap((n) => [0, n])))] : []), chunk("IDAT", deflateSync(Buffer.from([0, ...row]))), chunk("IEND", Buffer.alloc(0))]);
}

test("a PNG of 16 bits a channel is drawn again with 8, and has no foreign colour either", { skip }, async () => {
  // Green, then clear magenta.
  const png = oddPng({ width: 2, depth: 16, type: 6, row: [0, 200, 0, 255, 255, 0, 255, 0].flatMap((n) => [n, n]) });
  const found = await read(pageWith(img(png)));
  const { pictures, art, errors } = await cutAll(page, found, new Map());
  assert.deepEqual([errors, art.get(found[0].root).tint, raw(pictures[0].png)], [[], "#00C800", [[255, 255, 255, 255], [255, 255, 255, 0]]]);
});

test("a PNG whose clear pixels are named by their colour is drawn again too, in RGB and in gray", { skip }, async () => {
  const rgb = oddPng({ width: 2, depth: 8, type: 2, key: [255, 0, 255], row: [0, 200, 0, 255, 0, 255] });
  const gray = oddPng({ width: 2, depth: 8, type: 0, key: [200], row: [40, 200] });
  for (const [png, colour] of [[rgb, "#00C800"], [gray, "#282828"]]) {
    const found = await read(pageWith(img(png)));
    const { pictures, art, errors } = await cutAll(page, found, new Map());
    assert.deepEqual([errors, art.get(found[0].root).tint, raw(pictures[0].png)], [[], colour, [[255, 255, 255, 255], [255, 255, 255, 0]]]);
  }
});

test("a picture that is one level off in a faint pixel is the same picture", { skip }, async () => {
  // Alpha 3 has room for 4 levels a channel: 85 is one of them, 170 two.
  const faint = (red, alpha = 3) => encodePng(1, 1, Uint8Array.from([red, 0, 0, alpha]));
  assert.equal(await sameImage(page, faint(85), faint(170)), true);
  assert.equal(await sameImage(page, faint(0), faint(170)), false);
  assert.equal(await sameImage(page, faint(0, 3), faint(0, 5)), false);
});

/** What cutAll made, as it takes it the next time. */
const kept = (found, { pictures, art }) => new Map(found.filter(({ root }) => art.has(root)).map(({ name, root }) => {
  const { picture, ...about } = art.get(root);
  return [name, { ...about, png: pictures.find((one) => one.name === picture).png }];
}));
/** Cuts a page's pictures twice, the second time with the first ones as `keep`, each changed by `change`. */
async function twice(html, css, change = (png) => png) {
  const found = await read(pageWith(html, css));
  const first = await cutAll(page, found, new Map());
  const keep = kept(found, first);
  for (const one of keep.values()) one.png = change(one.png);
  const second = await cutAll(page, found, keep);
  assert.deepEqual([first.errors, second.errors, second.pictures.map(({ name }) => name)], [[], [], [...keep.keys()]]);
  return second.pictures.map(({ name, png }) => png === keep.get(name).png);
}
const FAINT = '<svg data-ui="A" width="20" height="10"><path d="M0 0H10V10H0z" fill="#f00"/><path d="M10 0H20V10H10z" fill="#00f" opacity=".02"/></svg>';
/** The same PNG with one level more or less of a channel in every pixel that isn't clear. */
const nudged = (channel) => (png) => {
  const { width, height, data } = decodePng(png);
  for (let k = channel; k < data.length; k += 4) if (data[k - channel + 3] > 0) data[k] += data[k] > 128 ? -1 : 1;
  return encodePng(width, height, data);
};

test("a second cut with the first one's finished pictures as keep gives the same buffers", { skip }, async () => {
  const stripes = '<i data-ui="S" style="top:40px;width:90px;height:20px;background:repeating-linear-gradient(-45deg,#fff 0 6px,#ddd 6px 12px)"></i>';
  assert.deepEqual(await twice(FAINT + CIRCLE + stripes), [true, true, true]);
  // One level off: a colour, and the edge of a picture that is white and tinted.
  assert.deepEqual(await twice(FAINT, "", nudged(0)), [true]);
  assert.deepEqual(await twice(CIRCLE, "", nudged(3)), [true]);
  assert.deepEqual(await twice(CIRCLE, "", (png) => nudged(3)(nudged(3)(png))), [false]);
});

const slanting = (look, style = "") => `<div data-ui="Bar" style="left:10px;width:200px;height:30px;background:#222"><i data-ui="Fill" data-live style="position:absolute;left:0;top:0;width:180px;height:30px;transform:skewX(-9deg);background:${look};${style}"></i></div>`;

/** The same page, whose next screenshots come out changed. */
const drawing = (change) => ({ ...page, send: async (method, params) => {
  const answer = await page.send(method, params);
  return method === "Page.captureScreenshot" ? { data: change(Buffer.from(answer.data, "base64")).toString("base64") } : answer;
} });

test("a render that is one level off gives the same pictures, tints, middles and places", { skip }, async () => {
  const glow = (name, inside, x) => `<svg data-ui="${name}" width="30" height="30" style="left:${x}px;top:60px;filter:drop-shadow(0 0 5px #f008)">${inside}</svg>`;
  const found = await read(pageWith(`${CIRCLE}${glow("G", '<circle cx="15" cy="15" r="9" fill="#2E7DD7"/>', 0)}${glow("H", '<circle cx="15" cy="15" r="9" fill="#2E7DD7"/>', 90)}
    ${slanting("linear-gradient(90deg,#1fc46a,#0a9)", "opacity:.9;")}<svg data-ui="F" width="20" height="10" style="top:120px"><path d="M0 0H20V10H0z" fill="#c83214" opacity=".3"/></svg>`));
  const first = await cutAll(page, found, new Map());
  const fill = found.find(({ name }) => name === "Fill").root;
  assert.deepEqual([first.errors, first.pictures.map(({ name }) => name), first.art.get(fill).slice !== null], [[], ["B", "G", "Fill", "F"], true]);
  // By itself it is another one: the frame of the glow is smaller, and the tints are other colours.
  const off = await cutAll(drawing(oneLevelOff), found, new Map());
  assert.notDeepEqual(off.art, first.art);
  for (const [before, now] of [[first, drawing(oneLevelOff)], [off, page]]) {
    const again = await cutAll(now, found, kept(found, before));
    assert.deepEqual([again.errors, again.art], [[], before.art]);
    assert.ok(again.pictures.every(({ png }, k) => png === before.pictures[k].png));
  }
});

test("a picture that changed is cut and described anew, whatever was found before", { skip }, async () => {
  const cutOf = async (html, before) => {
    const found = await read(pageWith(html));
    const made = await cutAll(page, found, before ?? new Map());
    assert.deepEqual(made.errors, []);
    return { keep: kept(found, made), about: made.art.get(found[0].root), png: made.pictures[0].png };
  };
  const circle = (more) => CIRCLE.replace("</svg>", `${more}</svg>`);
  const slant = (more) => slanting("#1fc46a", more);
  // Another tint, and a wider picture; more ink, by less than a px of the page; a line in the middle of a fill.
  for (const [was, now] of [
    [CIRCLE, CIRCLE.replace("#2E7DD7", "#2E7DD9")], [CIRCLE, circle('<circle cx="20" cy="20" r="6" fill="#fff"/>')], [CIRCLE, CIRCLE.replace('r="11"', 'r="11.3"')],
    [slant(""), slant("background:linear-gradient(90deg,#1fc46a 91px,#111 91px 92px,#1fc46a 92px)")],
  ]) {
    const before = await cutOf(was);
    const [plain, again] = [await cutOf(now), await cutOf(now, before.keep)];
    assert.deepEqual(again.about, plain.about, now);
    assert.ok(again.png.equals(plain.png), now);
    assert.notDeepEqual([again.about, again.png], [before.about, before.png], now);
  }
});

const badge = (name, colour, x) => `<div data-ui="${name}" style="left:${x}px;width:60px;height:24px;background:${colour};clip-path:polygon(0 0,100% 0,80% 100%,0 100%)"></div>`;
const tintOf = async (html) => {
  const found = await read(pageWith(html));
  const { pictures, art, errors } = await cutAll(page, found, new Map());
  assert.deepEqual(errors, []);
  return { pictures, art: found.map(({ root }) => art.get(root)) };
};

test("a one-colour shape is white, tinted", { skip }, async () => {
  const two = await tintOf(badge("A", "#f00", 0) + badge("B", "#00f", 80));
  assert.deepEqual([two.pictures.map(({ name }) => name), two.art.map(({ picture, tint }) => [picture, tint])], [["A"], [["A", "#FF0000"], ["A", "#0000FF"]]]);
  assert.ok(raw(two.pictures[0].png).every((p) => p[0] === 255 && p[1] === 255 && p[2] === 255));
  const svg = (inside) => `<svg data-ui="B" width="24" height="24">${inside}</svg>`;
  const circle = (fill, more = "") => `<circle cx="12" cy="11" r="10" fill="${fill}" ${more}/>`;
  assert.equal((await tintOf(svg(circle("#E8452C")))).art[0].tint, "#E8452C");
  for (const inside of [circle("#1B1B2F") + '<circle cx="12" cy="11" r="5" fill="#fff"/>', `<circle cx="12" cy="13" r="10" opacity=".12"/>${circle("#fff")}`]) {
    const { art, pictures } = await tintOf(svg(inside));
    assert.deepEqual([art[0].tint, new Set(raw(pictures[0].png).filter((p) => p[3] === 255).map((p) => p.join())).size > 0], [null, true], inside);
    assert.ok(raw(pictures[0].png).some((p) => p[0] < 200), inside);
  }
});

/**
 * How much of an element's own pixels at 3x is another colour than its tile gives there, 0 to 1. `corner`: how far from
 * its left and right side it is left out, in page px.
 */
async function offBy(found, tile, png, corner = 0) {
  const whole = decodePng((await cutArt(page, { ...found, tile: null })).png);
  const one = decodePng(png);
  let [off, all] = [0, 0];
  for (let y = 0; y < whole.height; y += 1) {
    for (let x = corner * 3; x < whole.width - corner * 3; x += 1) {
      const [u, v] = [[x, tile[0], one.width], [y, tile[1], one.height]].map(([at, size, px]) => Math.min(px - 1, Math.floor((((at + 0.5) / 3 / size) % 1) * px)));
      all += 1;
      if (Math.abs(whole.data[(y * whole.width + x) * 4] - one.data[(v * one.width + u) * 4]) > 60) off += 1;
    }
  }
  return off / all;
}
const STRIPED = "repeating-linear-gradient(-45deg,#fff 0 6px,#444 6px 12px)";
const striped = (background, style = "") => `<div data-ui="A" style="width:120px;height:30px;background:${background};${style}"></div>`;

test("stripes are a tile", { skip }, async () => {
  const tiled = async (html, corner) => {
    const found = await read(pageWith(html));
    const { pictures, art, errors } = await cutAll(page, found, new Map());
    assert.deepEqual([errors, pictures.length], [[], 1], html);
    const { tile, slice, whole, outset } = art.get(found[0].root);
    assert.deepEqual([slice, whole, outset], [null, false, [0, 0, 0, 0]]);
    const { width, height } = decodePng(pictures[0].png);
    const off = await offBy(found[0], tile, pictures[0].png, corner);
    assert.ok(off < 0.05, `${html}: ${off} of it is off`);
    return { tile: tile.map((n) => Math.round(n * 100) / 100), size: [width, height] };
  };
  const [light, dark] = ["#fff 0 6px", "#444 6px 12px"];
  const slanting = `repeating-linear-gradient(-45deg,${light},${dark})`;
  assert.deepEqual(await tiled(striped(slanting)), { tile: [16.97, 16.97], size: [51, 51] });
  // At 115 degrees it repeats in 12 / sin by 12 / cos px; a level or an upright one, in 12 by the other side.
  assert.deepEqual(await tiled(striped(`repeating-linear-gradient(115deg,${light},${dark})`)), { tile: [13.24, 28.39], size: [40, 85] });
  assert.deepEqual(await tiled(striped(`repeating-linear-gradient(90deg,${light},${dark})`)), { tile: [12, 30], size: [36, 90] });
  assert.deepEqual(await tiled(striped(`repeating-linear-gradient(${light},${dark})`)), { tile: [120, 12], size: [360, 36] });
  // Shares of the gradient's line, a first stop that isn't at 0, and an element drawn half as large again.
  assert.deepEqual((await tiled(striped("repeating-linear-gradient(90deg,#fff 5%,#fff 10%,#444 10%,#444 15%)"))).tile, [12, 30]);
  assert.deepEqual((await tiled(striped(slanting, "transform:scale(1.5);transform-origin:0 0"))).tile, [25.46, 25.46]);
  // The corners are the label's, and the border is the frame's.
  assert.deepEqual((await tiled(striped(slanting, "border-radius:10px"), 10)).tile, [16.97, 16.97]);
  // Dots.
  assert.deepEqual(await tiled(striped("radial-gradient(#fff 2px,#444 2px) 0 0/8px 8px")), { tile: [8, 8], size: [24, 24] });
  assert.deepEqual((await tiled(striped("radial-gradient(#fff 2px,#444 2px) 3px 5px/8px 6px"))).tile, [8, 6]);
  // Over another layer, all in one `background:`, where Chrome gives an origin and a clip for each.
  const dots = "radial-gradient(#fff 2px,#444 2px) 0 0/8px 8px";
  assert.deepEqual((await tiled(striped(`${slanting},linear-gradient(#5fe,#0a6)`))).tile, [16.97, 16.97]);
  assert.deepEqual((await tiled(striped(`${dots},linear-gradient(#5fe,#0a6)`))).tile, [8, 8]);
  assert.deepEqual((await tiled(striped(`${slanting},#0a6`))).tile, [16.97, 16.97]);
});

test("a picture that repeats is a tile, with its pixels as sharp as on the page", { skip }, async () => {
  const [red, blue] = [[255, 0, 0, 255], [0, 0, 255, 255]];
  const checks = `url(data:image/png;base64,${encodePng(2, 2, Buffer.from([red, blue, blue, red].flat())).toString("base64")})`;
  const cut = async (style) => {
    const found = await read(pageWith(`<div data-ui="A" style="width:120px;height:30px;${style}"></div>`));
    const { pictures, art, errors } = await cutAll(page, found, new Map());
    assert.deepEqual([errors, pictures.length], [[], 1], style);
    return { ...art.get(found[0].root), ...(await pixels(pictures[0].png)) };
  };
  const sharp = await cut(`background:${checks} 0 0/8px 8px;image-rendering:pixelated`);
  assert.deepEqual([sharp.tile, sharp.size, sharp.colours], [[8, 8], [24, 24], ["#0000FF", "#FF0000"]]);
  assert.ok((await cut(`background:${checks} 0 0/8px 8px`)).colours.length > 2);
  // One that has its file's size, or that is there once.
  for (const style of [`background:${checks}`, `background:${checks} 0 0/8px`, `background:${checks} 0 0/8px 8px no-repeat`, `background:${checks} 0 0/cover`]) assert.equal((await cut(style)).tile, null, style);
});

test("a pattern that is no single tile, or can't be read, is a picture as before", { skip }, async () => {
  const dots = "radial-gradient(#fff 2px,#0000 2px)";
  for (const look of [
    `background:${dots} 0 0/8px 8px,${dots} 4px 4px/8px 8px`, "background:repeating-linear-gradient(-45deg,#fff 0,#fff calc(1% + 5px),#444 calc(1% + 5px),#444 12px)",
    "background:repeating-radial-gradient(#fff 0 6px,#444 6px 12px)", `background:${dots} 0 0/8px 8px no-repeat`, "background:repeating-linear-gradient(-45deg,#fff 0 60px,#444 60px 120px)",
    "background:repeating-linear-gradient(-45deg,#fff 0 6px,#444 6px 12px);border-radius:9px 0", "background:repeating-linear-gradient(-45deg,#fff 0 6px,#444 6px 12px);box-shadow:inset 0 3px 0 #000",
    "background:repeating-linear-gradient(-45deg,#fff 0 6px,#444 6px 12px);filter:drop-shadow(0 3px 0 #000)", "background:repeating-linear-gradient(-45deg,#fff 0 6px,#444 6px 12px);transform:skewX(-9deg)",
    `padding:4px;background:${STRIPED},linear-gradient(#5fe,#0a6) content-box`, `padding:4px;background:${STRIPED},linear-gradient(#5fe,#0a6),linear-gradient(#f00,#00f) content-box`,
    `background:${STRIPED},linear-gradient(#5fe,#0a6);background-blend-mode:multiply`, `background:${STRIPED},linear-gradient(#5fe,#0a6);background-blend-mode:normal,screen`,
  ]) {
    const found = await read(pageWith(`<div data-ui="A" style="width:120px;height:30px;${look}"></div>`));
    const { art, errors } = await cutAll(page, found, new Map());
    assert.deepEqual([errors, found.length, art.get(found[0].root).tile], [[], 1, null], look);
  }
});

test("the picture of a slanted fill has a middle that can be stretched, and ends that needn't be", { skip }, async () => {
  for (const look of ["#1fc46a", "linear-gradient(#5fe,#0a6)", "linear-gradient(90deg,#1fc46a,#0a9)"]) {
    const found = await read(pageWith(slanting(look)));
    const { pictures, art, errors } = await cutAll(page, found, new Map());
    const { slice, size, outset } = art.get(found[0].root);
    assert.deepEqual([errors, found[0].width, found[0].slice], [[], 180, true], look);
    // It leans 30 * tan 9 = 4.75 px, half of them at each side.
    assert.ok(outset.every((n, k) => Math.abs(n - [2.38, 0, 2.38, 0][k]) < 0.4), `${look}: ${outset}`);
    assert.ok(slice.left >= 13 && slice.left <= 17 && slice.right >= 13 && slice.right <= 17, `${look}: ${JSON.stringify(slice)}`);
    assert.deepEqual(size, [slice.left + 16 + slice.right, 90]);
    const { width, data } = decodePng(pictures[0].png);
    assert.equal(width, size[0]);
    if (!look.includes("90deg")) for (let k = 1; k < 16; k += 1) for (const y of [0, 45, 89]) assert.ok(Math.abs(data[(y * width + slice.left + k) * 4 + 1] - data[(y * width + slice.left) * 4 + 1]) <= 1, look);
  }
  // Stripes in it, or a shape that isn't a fill: as it was drawn.
  const striped = await read(pageWith(slanting("repeating-linear-gradient(-45deg,#fff 0 6px,#ddd 6px 12px)")));
  assert.equal((await cutAll(page, striped, new Map())).art.get(striped[0].root).slice, null);
  const still = await read(pageWith(slanting("#1fc46a").replace("data-live ", "")));
  const { slice, outset } = (await cutAll(page, still, new Map())).art.get(still[0].root);
  assert.deepEqual([slice, outset.every((n) => n < 0.4)], [null, true]);
});

test("a PNG that can't be read is an error that names its element", { skip }, async () => {
  const broken = Buffer.concat([MAGENTA_UNDER.subarray(0, 40), Buffer.from("not the rest of it")]);
  const { errors, pictures } = await cutAll(page, await read(pageWith(img(broken) + CIRCLE)), new Map());
  assert.deepEqual([errors, pictures.map(({ name }) => name)], [["A: its PNG can't be read: save it again as a PNG"], ["B"]]);
});

test("a browser that fails while a PNG is drawn again says so itself", { skip }, async () => {
  const png = oddPng({ width: 2, depth: 16, type: 6, row: [0, 200, 0, 255, 255, 0, 255, 0].flatMap((n) => [n, n]) });
  const found = await read(pageWith(img(png)));
  const gone = { ...page, eval: async () => { throw new Error("Runtime.evaluate: the browser went away"); } };
  assert.deepEqual((await cutAll(gone, found, new Map())).errors, ["A: Runtime.evaluate: the browser went away"]);
});

test("cutting stops at the first picture whose page didn't answer, and says which that is", async () => {
  const asked = [];
  const stuck = {
    zoom: async () => {}, send: async () => ({}),
    eval: async (code) => {
      asked.push(code);
      throw Object.assign(new Error("the page didn't answer in 1 s"), { late: true });
    },
  };
  const one = (name, root) => ({ name, root, whole: true, file: null, parts: [root], filter: null, tile: null, slice: false });
  const { errors, art } = await cutAll(stuck, [one("Coins", 0), one("Gems", 1), one("Keys", 2)], new Map());
  assert.deepEqual([errors, art.size, asked.length], [["Coins: the page didn't answer in 1 s while its picture was cut, so no picture after it was: take out the script that keeps the page busy"], 0, 1]);
});

test("an element that a script built anew is an error that names it", { skip }, async () => {
  const again = (selector) => page.eval(`{ const el = document.querySelector('${selector}'); const copy = el.cloneNode(true); copy.removeAttribute("data-node"); for (const kid of copy.querySelectorAll("[data-node]")) kid.removeAttribute("data-node"); el.replaceWith(copy); }`);
  const said = [["B: a script of the page took its element away, or built it anew, while the pictures were cut: let it build the page once, before it has loaded"], ["A"]];
  const other = CIRCLE.replace('data-ui="B"', 'data-ui="A" style="left:40px"').replace("<circle", '<circle stroke="#fff"');
  const found = await read(pageWith(CIRCLE + other));
  await again("[data-ui=B]");
  const { errors, pictures } = await cutAll(page, found, new Map());
  assert.deepEqual([errors, pictures.map(({ name }) => name)], said);
  // One of the parts in it.
  const held = await read(pageWith(`<div data-ui="B" style="width:30px;height:30px;background:#f00;clip-path:inset(0)"><i style="position:absolute;width:9px;height:9px;background:#00f"></i></div>${other}`));
  await again("[data-ui=B] i");
  const second = await cutAll(page, held, new Map());
  assert.deepEqual([second.errors, second.pictures.map(({ name }) => name)], said);
});

test("two images with the same bytes are one picture, and the page is put back", { skip }, async () => {
  await shop();
  const { pictures, art, errors } = await cutAll(page, groups, new Map());
  assert.deepEqual(pictures.map((p) => p.name), ["Coins_Icon", "Card_Img", "Badge", "Paper", "Masked"]);
  // One shape in two colours.
  assert.deepEqual(["Coins_Icon", "Card_Icon"].map((name) => art.get(group(name).root)).map(({ picture, tint }) => [picture, tint]), [["Coins_Icon", "#F2B632"], ["Coins_Icon", "#E77F5A"]]);
  assert.deepEqual(art.get(group("Card_Img_2").root), { picture: "Card_Img", outset: [0, 0, 0, 0], whole: true, tint: "#F09678", tile: null, slice: null, size: [4, 4], isFile: true });
  assert.deepEqual([art.get(group("Badge").root).whole, errors], [false, []]);
  assert.deepEqual(await page.eval('[document.querySelectorAll("[data-cut]").length, getComputedStyle(document.querySelector(".play")).visibility, devicePixelRatio]'), [0, "visible", 1]);
});

test("the same drawing at other places on the page is one picture", { skip }, async () => {
  const namesOf = async (html, css) => {
    const { pictures, errors } = await cutAll(page, await read(pageWith(html, css)), new Map());
    assert.deepEqual(errors, []);
    return pictures.map(({ name }) => name);
  };
  const places = Array.from({ length: 10 }, (_, k) => [10 + 71 * k, 30 + 23 * k]);
  const leaf = '<svg data-ui="LeafN" style="left:Xpx;top:Ypx" width="17" height="17" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#7BD88F" stroke="#153" stroke-width="2.6"/><path d="M7 16L17 8" stroke="#284" stroke-width="2"/></svg>';
  const all = (html) => places.map(([x, y], k) => html.replace("N", k + 1).replace("X", x).replace("Y", y)).join("");
  assert.deepEqual(await namesOf(all(leaf)), ["Leaf1"]);
  // A wide gradient under stripes, as one picture each.
  const shade = '.shade::before{content:"";position:absolute;inset:0;background:repeating-linear-gradient(120deg,#fff3 0 46px,#0000 46px 120px),radial-gradient(#fff4,#0004)}';
  assert.deepEqual(await namesOf(all('<div data-ui="TabN" class="shade" style="left:Xpx;top:Ypx;width:136px;height:90px;background:#357"></div>'), shade), ["Tab1_Before"]);
});

test("tilted parts inside a whole picture keep their tilt, its own tilt stays out, and the page is upright again", { skip }, async () => {
  const bar = (deg) => `<i style="position:absolute;left:10px;top:26px;width:40px;height:8px;background:#fff;transform:rotate(${deg}deg)"></i>`;
  const [close] = await read(pageWith(`<div data-ui="Close" style="width:60px;height:60px;background:#f00;clip-path:inset(0);transform:rotate(10deg)">${bar(45)}${bar(-45)}</div>`));
  const { png } = await cutArt(page, close);
  const white = await page.eval(`(async () => {
    const img = new Image(); img.src = "data:image/png;base64,${png.toString("base64")}"; await img.decode();
    const g = new OffscreenCanvas(img.width, img.height).getContext("2d"); g.drawImage(img, 0, 0);
    return [[18, 18], [42, 18], [30, 30], [14, 30]].map(([x, y]) => g.getImageData(x * 3, y * 3, 1, 1).data[1] === 255);
  })()`);
  assert.deepEqual(white, [true, true, true, false]);
  assert.equal(await page.eval(`document.querySelector('[data-node="${close.root + 1}"]').getBoundingClientRect().height`), 8);
});

test("the letters of a ::before stay in the picture when the element's own text is live", { skip }, async () => {
  const [sale] = await read(pageWith('<div data-ui="S" class="s">SALE</div>', '.s{width:160px;height:40px;background:#f00;clip-path:inset(0);color:#00f}.s::before{content:"I";color:#fff;font-size:30px}'));
  assert.deepEqual((await pixels((await cutArt(page, sale)).png)).colours.filter((c) => ["#FF0000", "#FFFFFF", "#0000FF"].includes(c)), ["#FF0000", "#FFFFFF"]);
});

test("the ::before of a shape that needs a picture is in that picture, not beside it", { skip }, async () => {
  const css = `.bar{width:120px;height:40px;background:#f00;transform:skewX(-20deg)}.bar::before{content:"";position:absolute;inset:10px;background:repeating-linear-gradient(90deg,#fff 0 6px,#00f 6px 12px)}`;
  const found = await read(pageWith('<div data-ui="Bar" class="bar"><b data-ui="N">GO</b></div>', css));
  // The text leans too, and has nothing to cut.
  assert.deepEqual(found.map(({ name, whole, parts }) => [name, whole, parts.length]), [["Bar", false, 2], ["N", false, 1]]);
  const { colours } = await pixels((await cutArt(page, found[0])).png);
  assert.deepEqual(["#FF0000", "#FFFFFF", "#0000FF"].filter((colour) => !colours.includes(colour)), []);
});

test("text of its own ::after doesn't split a shape into more pictures", { skip }, async () => {
  const css = '.a{width:60px;height:40px;background:#f00;clip-path:inset(0)}.a::after{content:"!";position:absolute;left:4px;top:4px;color:#fff;font-size:30px}';
  const found = await read(pageWith('<div data-ui="A" class="a"><svg width="20" height="20"><path d="M0 0H20V20H0z" fill="#0f0"/></svg></div>', css));
  assert.deepEqual(found.map(({ name, whole, parts }) => [name, whole, parts.length]), [["A", true, 3]]);
});

test("a ::before is in no other element's picture, and can be cut alone, faded or not", { skip }, async () => {
  const css = '.a{width:60px;height:40px;background:#f00}.a::before{content:"";position:absolute;left:10px;top:10px;width:20px;height:20px;opacity:.5;background:radial-gradient(#00f,#00f)}';
  const [before, icon] = await read(pageWith('<div data-ui="A" class="a"><svg width="60" height="40"><path d="M0 0H60V40H0z" fill="#0f0"/></svg></div>', css));
  assert.deepEqual([before.name, (await pixels((await cutArt(page, before)).png)).colours], ["A_Before", ["#0000FF"]]);
  assert.deepEqual([icon.name, (await pixels((await cutArt(page, icon)).png)).colours], ["A_Icon", ["#00FF00"]]);
  assert.equal(await page.eval(`getComputedStyle(document.querySelector('[data-node="${before.root}"]')).opacity`), "0.5");
});

test("an endless animation on ::before stays at rest, and its picture draws the same twice", { skip }, async () => {
  const css = `@keyframes run{to{background-position:24px 0;opacity:0}}.a{width:120px;height:20px;background:#f00}
    .a::before{content:"";position:absolute;inset:0;background:repeating-linear-gradient(90deg,#fff 0 6px,#00f 6px 12px);animation:run .1s linear infinite}`;
  const file = pageWith('<div data-ui="A" class="a"></div>', css);
  const { nodes } = await readPage(page, file, "phone");
  const { style } = nodes.find((node) => node.pseudoOf === "before");
  assert.deepEqual([style["animation-name"], style.opacity, style["background-position"]], ["run", "1", "0% 0%"]);
  const { pictures, errors } = await cutAll(page, await read(file), new Map());
  assert.deepEqual([pictures.map((picture) => picture.name), errors], [["A_Before"], []]);
});

test("an icon beside a button that has a transition is only the icon", { skip }, async () => {
  const [icon] = await read(pageWith('<div data-ui="Buy" data-button style="width:120px;height:40px;background:#f00;transition:all .3s"><svg width="20" height="20"><path d="M0 0H20V20H0z" fill="#0f0"/></svg> BUY</div>'));
  assert.deepEqual((await pixels((await cutArt(page, icon)).png)).size, [60, 60]);
});
