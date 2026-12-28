import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { withBrowser } from "../../lib/htmlui/browser.mjs";
import { artGroups, cutAll } from "../../lib/htmlui/art.mjs";
import { convertPages } from "../../lib/htmlui/convert.mjs";
import { SMALLEST, drawnBox, predict } from "../../lib/htmlui/fit.mjs";
import { loadFamilies } from "../../lib/htmlui/fonts.mjs";
import { nameNodes, readPage } from "../../lib/htmlui/read.mjs";
import { SCREENS, checkScreens, layout as studioLayout } from "../../lib/htmlui/screens.mjs";
import { checkTree } from "../../lib/htmlui/spec.mjs";
import { styleAll } from "../../lib/htmlui/styles.mjs";
import { encodePng } from "../../lib/studio/png.mjs";
import { fixture, fontFace, pageWith, skip } from "./page.mjs";

const families = loadFamilies(fixture("families"));
let page, phone, desktop, out, done, closed;

/** Both pages, converted; the phone page stands for both when there is no desktop page. */
async function convert(phoneFile, desktopFile) {
  const large = desktopFile ? await readPage(page, desktopFile, "desktop") : null;
  const small = await readPage(page, phoneFile, "phone");
  const { art } = await cutAll(page, artGroups(small, styleAll(small, families), large), new Map());
  const wide = large ?? { ...structuredClone(small), kind: "desktop", screen: [0, 0, 750, 369] };
  return { phone: small, desktop: wide, out: convertPages({ phone: small, desktop: wide, families, art, name: "Shop" }) };
}
const small = async (html, css) => (await convert(pageWith(html, css))).out;
/** The phone page, converted with no desktop page. */
async function alone(html, css, name = "Hud") {
  const read = await readPage(page, pageWith(html, css), "phone");
  const { art } = await cutAll(page, artGroups(read, styleAll(read, families)), new Map());
  return { ...convertPages({ phone: read, desktop: null, families, art, name }), phone: read };
}

before(async () => {
  if (skip) return;
  await new Promise((ready, failed) => {
    closed = withBrowser(async (browser) => {
      page = await browser.newPage({ width: 844, height: 390 });
      ({ phone, desktop, out } = await convert(fixture("phone.html"), fixture("desktop.html")));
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

const all = (node, parent = null) => [{ node, parent }, ...node.children.flatMap((kid) => all(kid, node))];
const find = (result, key) => result.trees.flatMap((tree) => all(tree)).find(({ node }) => node.key === key)?.node;
const by = (s, name) => s.nodes.find((n) => n.ui === name);
const parts = (node) => node.children.filter((kid) => !kid.class.startsWith("UI"));
const helper = (node, name) => node.children.find((kid) => kid.class === name)?.props;
const near = (got, want, slack, what = "") => got.forEach((n, k) => assert.ok(Math.abs(n - want[k]) <= slack, `${what} ${got} is not ${want}`));

const round1 = (n) => Math.round(n * 10) / 10;

/**
 * Every GUI object's box [x, y, w, h] on a screen of `size`, as Studio lays the tree out. What is in a ScrollingFrame is
 * laid out in its canvas, whose Scale is of the frame's parent; an axis at 0 is as long as the frame.
 */
function layout(tree, size) {
  const boxes = new Map();
  const walk = (node, [px, py, pw, ph]) => {
    const { Size, Position = { udim2: [0, 0, 0, 0] }, AnchorPoint = { v2: [0, 0] } } = node.props;
    const { MinSize, MaxSize } = helper(node, "UISizeConstraint") ?? {};
    const fit = { Size: Size.udim2, Position: Position.udim2, AnchorPoint: AnchorPoint.v2, aspect: helper(node, "UIAspectRatioConstraint")?.AspectRatio ?? null, min: MinSize?.v2 ?? null, max: MaxSize?.v2 ?? null };
    const [x, y, w, h] = predict(fit, [pw, ph]);
    const box = [px + x, py + y, w, h];
    boxes.set(node.key, box);
    const [cx, ox, cy, oy] = node.props.CanvasSize?.udim2 ?? [0, 0, 0, 0];
    const canvas = [x + px, y + py, cx * pw + ox || w, cy * ph + oy || h];
    for (const kid of parts(node)) walk(kid, canvas);
  };
  for (const kid of parts(tree)) walk(kid, [0, 0, ...size]);
  return boxes;
}

test("the screen: DeviceSafeInsets, a root of Scale 1,1, blocks named by data-ui in page order", { skip }, () => {
  assert.deepEqual([out.trees[0].class, out.trees[0].name, out.trees[0].props.ScreenInsets], ["ScreenGui", "Shop", { enum: "Enum.ScreenInsets.DeviceSafeInsets" }]);
  const [root] = out.trees[0].children;
  assert.deepEqual([out.trees[0].children.length, root.props.Size, root.props.BackgroundTransparency], [1, { udim2: [1, 0, 1, 0] }, 1]);
  assert.deepEqual(parts(root).map((kid) => kid.name), ["Coins", "Play", "Card", "Stamp", "Badge", "Paper", "Rail", "Masked", "Dotted"]);
  assert.deepEqual([out.errors, checkTree(out.trees[0])], [[], []]);
});

test("data-button is an ImageButton with no image of its own; own text is a label inside", { skip }, () => {
  const play = find(out, "Play");
  assert.deepEqual([play.class, play.props.AutoButtonColor, play.props.Image], ["ImageButton", false, undefined]);
  const badge = find(out, "Badge");
  assert.deepEqual(parts(badge).map((c) => c.name), ["Art", "Text"]);
  assert.equal(badge.children.find((c) => c.name === "Text").props.Text, "SALE");
});

test("nothing inside a whole picture is built", { skip }, () => assert.deepEqual(find(out, "Coins_Icon").children.map((c) => c.name), ["Art"]));

test("a picture reaches past its element as far as its shadow", { skip }, () => {
  const boxes = layout(out.trees[0], [750, 369]);
  const [paper] = parts(find(out, "Paper"));
  near(boxes.get(paper.key), [420, 130, 40, 63], 0.5);
});

test("a tilted card carries its tilt once; what is in it keeps its place in the card", { skip }, () => {
  assert.equal(find(out, "Card").props.Rotation, -4);
  assert.equal(find(out, "CardText").props.Rotation ?? 0, 0);
  const boxes = layout(out.trees[0], [750, 369]);
  const [cx, cy] = boxes.get("Card");
  const [x, y, w, h] = boxes.get("CardText");
  const [px, py, pw, ph] = by(phone, "CardText").box;
  near([x - cx, y - cy, w, h], [px - 200, py - 60, pw, ph], 0.3);
});

test("both pages come back: every built element within 1.5 px at 750x369 and 1280x720", { skip }, () => {
  assert.equal(all(out.trees[0]).some(({ node }) => /UIPadding|UIListLayout|UIGridLayout/.test(node.class)), false);
  for (const s of [phone, desktop]) {
    const boxes = layout(out.trees[0], s.screen.slice(2));
    const names = nameNodes(s.nodes);
    let checked = 0;
    for (const node of s.nodes) {
      if (!boxes.has(names[node.i])) continue;
      near(boxes.get(names[node.i]), drawnBox(node, s.nodes), 1.5, `${s.kind} ${names[node.i]}`);
      checked += 1;
    }
    assert.ok(checked >= 25, `only ${checked}`);
  }
});

test("text is TextScaled in a box as high as its letters, not as the CSS line, centred on its line", { skip }, () => {
  const [text] = parts(find(out, "CardText"));
  const { TextScaled, TextWrapped, TextYAlignment, FontFace } = text.props;
  // TextWrapped false would turn TextScaled off again.
  assert.deepEqual([TextScaled, TextWrapped, TextYAlignment, FontFace.font.weight], [true, undefined, { enum: "Enum.TextYAlignment.Center" }, "Regular"]);
  assert.equal(helper(text, "UITextSizeConstraint").MaxTextSize, 100);
  const [x, y, w, h] = layout(out.trees[0], [750, 369]).get(text.key);
  const [rx, ry, rw, rh] = by(phone, "CardText").rows[0].box;
  near([h, y + h / 2, x + w / 2], [17 * 1.17 + 0.5, ry + rh / 2 + 0.034, rx + rw / 2], 0.3);
  assert.ok(w >= rw + 3 * 0.6 + 2 - 0.1);
});

test("two lines are two labels, one CSS line height apart", { skip }, () => {
  const lines = parts(find(out, "Stamp"));
  assert.deepEqual(lines.map((l) => [l.name, l.props.Text]), [["Text_1", "BLUE"], ["Text_2", "+33"]]);
  const boxes = layout(out.trees[0], [750, 369]);
  near([boxes.get(lines[1].key)[1] - boxes.get(lines[0].key)[1]], [19], 0.1);
});

test("live text gets the free room beside it", { skip }, async () => {
  const [text] = parts(find(out, "CoinsText"));
  const [x, , w] = layout(out.trees[0], [750, 369]).get(text.key);
  near([x, x + w], [50, 132], 0.3); // to the pill's right edge
  // The next element ends the room; an element with a width of its own is the room.
  const row = await small('<div data-ui="Row" style="left:0;top:0;width:200px;height:20px;border:2px solid #000"><b data-ui="N" data-live style="position:absolute;left:10px;font-weight:400;font-family:Fredoka One">7</b><i data-ui="Stop" style="position:absolute;left:90px;top:0;width:20px;height:16px;background:red"></i><b data-ui="C" data-live style="position:absolute;left:120px;width:40px;text-align:center;font-weight:400;font-family:Fredoka One">8</b></div>');
  const boxes = layout(row.trees[0], [750, 369]);
  const end = (name) => {
    const [bx, , bw] = boxes.get(parts(find(row, name))[0].key);
    return [bx, bx + bw];
  };
  near(end("N"), [12, 92], 0.3);
  near(end("C"), [122, 162], 0.3);
});

const DESKTOP = ".stage{width:1280px;height:720px}.safe{left:0;width:1280px;height:720px}";
/** Both pages, written here. */
const both = async (html, wideHtml, css = "") => (await convert(pageWith(html, css), pageWith(wideHtml, DESKTOP + css))).out;
const sideOf = (result, name) => parts(find(result, name)).find((kid) => kid.class === "TextLabel").props.TextXAlignment.enum.split(".").at(-1);
/** Where a label starts and ends on a screen. */
const ends = (result, key, size = [750, 369]) => {
  const [x, , w] = layout(result.trees[0], size).get(key);
  return [x, x + w];
};
const saidOf = (result, name) => result.listed.filter(({ element }) => element.split(", ").includes(name)).map(({ what }) => what);

test("a text is at the side that the page puts it at, not where its words end", { skip }, async () => {
  const badge = '<b style="width:20px;height:20px;flex:none;background:red"></b>';
  const num = '<span data-ui="N">250</span>';
  const live = num.replace(">", " data-live>");
  const row = (css, inside) => `<div data-ui="Row" style="left:100px;top:100px;height:24px;display:flex;align-items:center;gap:4px;font-family:Fredoka One;${css}">${inside}</div>`;
  const placed = (css) => `<div data-ui="Box" style="left:100px;top:100px;width:200px;height:40px;font-family:Fredoka One"><div data-ui="N" style="position:absolute;${css}">250</div></div>`;
  const cases = [
    // A row's own text: in the middle of the row by chance, its words still start at its left.
    ["Left", "Row", row("width:90px", `${badge}shorty`)],
    ["Left", "Row", row("width:90px;text-align:center", `${badge}shorty`)],
    ["Center", "Row", row("width:200px;justify-content:center", "shorty")],
    ["Right", "Row", row("width:200px;justify-content:flex-end", `${badge}shorty`)],
    ["Right", "Row", row("width:200px;flex-direction:row-reverse", "shorty")],
    ["Left", "Row", row("width:200px;flex-direction:row-reverse;justify-content:flex-end", "shorty")],
    // An element in a row.
    ["Left", "N", row("width:200px", badge + num)],
    ["Left", "N", row("width:200px;text-align:center", badge + num)],
    ["Center", "N", row("width:200px;justify-content:center", num)],
    ["Right", "N", row("width:200px;justify-content:flex-end", num + badge)],
    ["Right", "N", row("width:200px;justify-content:space-between", badge + num)],
    ["Left", "N", row("width:200px;justify-content:space-between", num + badge)],
    ["Right", "N", row("width:200px", `${badge}<span data-ui="N" style="margin-left:auto">250</span>`)],
    ["Right", "N", row("width:200px", `<i data-ui="Name" style="flex:1">HP</i>${num}`)],
    // A row that is only as wide as what is in it grows from where it is pinned.
    ["Right", "N", row("left:auto;right:20px", badge + num)],
    ["Left", "N", row("", badge + num)],
    ["Center", "N", row("left:50%;transform:translateX(-50%)", num)],
    ["Center", "N", row("left:auto;right:50%;transform:translateX(50%)", num)],
    ["Center", "N", row("left:auto;right:50%;translate:50%", num)],
    // One that its page places by its margins, between both sides.
    ["Center", "N", row("left:0;right:0;margin:0 auto;width:fit-content", num)],
    ["Center", "N", placed("left:0;right:0;margin:0 auto;width:fit-content")],
    ["Center", "N", placed("inset:0;margin:auto;width:max-content;height:max-content;display:flex")],
    ["Right", "N", placed("left:0;right:0;margin-left:auto;width:fit-content")],
    ["Left", "N", placed("left:0;right:0;margin-right:auto;width:fit-content")],
    ["Left", "N", placed("left:0;margin:0 auto;width:fit-content")],
    // Its own text-align comes first; what it has from the element around it says nothing of a row.
    ["Right", "N", row("width:200px", `<span data-ui="N" style="text-align:right">250</span>`)],
    ["Right", "N", row("width:200px", `<span data-ui="N" style="width:80px;text-align:right">250</span>`)],
    ["Center", "N", `<div data-ui="Box" style="left:100px;top:100px;width:200px;text-align:center;font-family:Fredoka One">${num}</div>`],
    // Nothing says it: where it was drawn.
    ["Center", "N", row("width:200px;height:60px;flex-direction:column", num)],
    ["Center", "Row", row("width:200px;display:grid;place-items:center", "shorty")],
    // A live one beside others in the middle of a row has room at its open side alone.
    ["Left", "N", row("width:200px;justify-content:center", badge + live)],
    ["Right", "N", row("width:200px;justify-content:center", live + badge)],
    ["Center", "N", row("width:200px;justify-content:center", badge + live + badge)],
    ["Center", "N", row("width:200px;justify-content:center", badge + num)],
    ["Left", "N", row("left:50%;transform:translateX(-50%)", badge + live)],
    ["Left", "Row", row("width:200px;justify-content:center", `${badge}shorty`).replace(" style", " data-live style")],
  ];
  const got = [];
  for (const [, name, html] of cases) got.push([sideOf(await small(html), name), name, html]);
  assert.deepEqual(got, cases);
});

test("a row's text is as wide as its words on a small phone, however wide the row is on the desktop page", { skip }, async () => {
  const row = (w, h, size, text) => `<div data-ui="Row" data-live style="left:50px;top:50px;width:${w}px;height:${h}px;display:flex;align-items:center;gap:4px;font:400 22px/1 'Fredoka One'"><b style="width:${size}px;height:${size}px;flex:none"></b>${text}</div>`;
  for (const text of ["shorty", "a"]) {
    const result = await both(row(140, 24, 20, text), row(300, 30, 26, text));
    assert.equal(sideOf(result, "Row"), "Left");
    const [from, to] = ends(result, "Row/Text", [640, 360]);
    assert.ok(to - from > 80, `${text}: ${to - from}`);
    near(ends(result, "Row/Text", [1280, 720]), [80, 350], 0.5);
  }
});

test("a text that is at another side on the desktop page is still where its words are there", { skip }, async () => {
  const css = '[data-ui]{font-family:"Fredoka One"}';
  const result = await both(
    '<div data-ui="Tile" style="left:20px;top:20px;width:120px;height:40px;display:flex;gap:6px;align-items:center"><span data-ui="Lab">Day</span><span data-ui="Num" data-live>3/8</span></div>',
    '<div data-ui="Tile" style="left:800px;top:20px;width:160px;height:96px;text-align:center"><div data-ui="Lab">Day</div><div data-ui="Num" data-live style="font-size:40px">3/8</div></div>', css);
  assert.equal(sideOf(result, "Num"), "Left");
  const there = await readPage(page, pageWith('<div data-ui="Num" style="left:800px;top:20px;width:160px;text-align:center;font-size:40px">3/8</div>', DESKTOP + css), "desktop");
  near([ends(result, "Num/Text", [1280, 720])[0]], [by(there, "Num").textBox[0]], 3);
});

test("a live text grows past a row that is only as wide as it, up to what stands beside that", { skip }, async () => {
  const panel = (inside) => `<div data-ui="Panel" style="left:300px;top:100px;width:200px;height:60px;background:#222;font-family:Fredoka One">${inside}</div>`;
  const row = (css, inside) => `<div style="position:absolute;top:15px;display:flex;gap:5px;${css}">${inside}</div>`;
  const icon = '<i style="width:20px;height:20px;background:red"></i>';
  const num = '<span data-ui="N" data-live>250</span>';
  const result = async (inside) => {
    const { listed, trees } = await small(panel(inside));
    return { ends: ends({ trees }, "N/Text"), listed: listed.map(({ element, what }) => `${element} ${what}`) };
  };
  const open = await result(row("left:10px", icon + num));
  near(open.ends, [335, 500], 0.3);
  assert.deepEqual(open.listed, []);
  // Two rows deep, and a part beside the outer one.
  const deep = await result(`${row("left:10px", `<div style="display:flex">${icon}${num}</div>`)}<b style="position:absolute;left:150px;top:10px;width:20px;height:30px;background:red"></b>`);
  near(deep.ends, [330, 450], 0.3);
  // What stands above or below it is not in its way.
  near((await result(`${row("left:10px", icon + num)}<b style="position:absolute;left:150px;top:45px;width:20px;height:10px;background:red"></b>`)).ends, [335, 500], 0.3);
  // To the left, and to both sides of its middle.
  near((await result(row("right:10px", icon + num))).ends.slice(1), [490], 0.3);
  const right = await result(row("left:10px;right:10px;justify-content:flex-end", num));
  near(right.ends, [310, 490], 0.3);
  const middle = await result(row("left:10px;right:10px;justify-content:center", num));
  near(middle.ends, [310, 490], 0.3);
  // At the end of a row in the middle, up to the panel's side; between two others it is listed.
  const last = await result(row("left:10px;right:10px;justify-content:center", icon + num));
  near(last.ends.slice(1), [490], 0.3);
  assert.deepEqual(last.listed, []);
  assert.match((await result(row("left:10px;right:10px;justify-content:center", icon + num + icon))).listed.join(), /^N has [\d.]+ px for its text, and a longer one shrinks$/);
  // It doesn't leave what cuts, fades or tilts it.
  for (const css of ["overflow:hidden", "opacity:.5", "rotate:4deg"]) assert.match((await result(row(`left:10px;${css}`, num))).listed.join(), /^N has [\d.]+ px for its text, and a longer one shrinks$/, css);
});

test("a live text that is a block of its own grows on the screen, up to the other blocks on its line", { skip }, async () => {
  const font = "font-family:Fredoka One";
  const num = (css, attrs = "") => `<div data-ui="N" data-live ${attrs} style="${css};${font}">250</div>`;
  const row = `<div data-ui="Coins" style="left:300px;top:20px;display:flex;gap:5px;${font}"><i style="width:20px;height:20px;background:red"></i><span data-ui="N" data-live>250</span></div>`;
  const block = (css, inside = "") => `<div data-ui="Block" style="width:40px;height:40px;${css}">${inside}</div>`;
  const RED = "background:red";
  // Roblox's own buttons are as large on a small phone, where the block is smaller.
  const bar = (164 * 750) / 640;
  const cases = [
    [[bar, 730], num("right:20px;top:20px")],
    [[0, 730], num("right:20px;top:100px")],
    [[325, 750], row],
    [[325, 500], row + block(`left:500px;top:10px;${RED}`)],
    [[325, 750], row + block(`left:500px;top:60px;${RED}`)],
    // A layer as large as the screen draws nothing, and what is in it does.
    [[325, 500], row + block("left:0;top:0;width:100%;height:100%", `<i style="position:absolute;left:500px;top:10px;width:40px;height:40px;${RED}"></i>`)],
    // The bar that it lies on is a box around it, though it isn't in it.
    [[325, 480], block(`left:290px;top:10px;width:190px;${RED}`) + row],
    // Words end it too, in a block that draws nothing else and is as wide as the screen.
    [[325, 500], row + block(`left:0;top:20px;width:100%;height:20px;text-indent:500px;${font}`, "Day 4")],
  ];
  for (const [want, html] of cases) {
    const result = await alone(html);
    near(ends(result, "N/Text"), want, 3, html);
    assert.deepEqual([result.listed, checkScreens(result.trees)], [[], []], html);
  }
  // A GUI of its own covers the one under it on purpose.
  const { trees, listed } = await alone(num("right:20px;top:100px", 'data-gui="Score"') + block(`left:500px;top:90px;${RED}`));
  const [x, , w] = layout(trees.find(({ name }) => name === "Score"), [750, 369]).get("N/Text");
  near([x, x + w], [0, 730], 3);
  assert.deepEqual(listed, []);
  // Between two blocks there is no room.
  const tight = await alone(num("left:300px;top:20px") + block(`left:330px;top:10px;${RED}`));
  assert.deepEqual(tight.listed, [{ element: "N", what: "has 30 px for its text, and a longer one shrinks", todo: "make room beside it on the page, or give it a width that its longest text fits in" }]);
});

test("a live text that is a block of its own has its room on the smallest and the largest screen too", { skip }, async () => {
  const num = (size, x) => `<div data-ui="N" data-live style="left:${x}px;top:100px;font:400 ${size}px/1 'Fredoka One'">250</div>`;
  const block = (x) => `<div data-ui="Block" style="left:${x}px;top:90px;width:40px;height:40px;background:red"></div>`;
  const open = await both(num(20, 20), num(24, 40));
  assert.deepEqual([open.listed, checkScreens(open.trees)], [[], []]);
  const beside = await both(num(20, 20) + block(300), num(24, 40) + block(700));
  assert.deepEqual([beside.listed, checkScreens(beside.trees).filter(({ what }) => !/button/.test(what))], [[], []]);
  const [from, to] = ends(beside, "N/Text", [640, 360]);
  assert.ok(to - from > 150, `${to - from}`);
  // Twice as large there, its letters grow faster than the room beside it.
  const twice = await both(num(20, 20) + block(300), num(40, 40) + block(500));
  assert.deepEqual([twice.listed, checkScreens(twice.trees).filter(({ what }) => !/button/.test(what))], [[], []]);
});

test("a live text with no room for one letter more is listed with the width it has", { skip }, async () => {
  const pair = (gap) => `<div data-ui="Panel" style="left:300px;top:100px;width:200px;height:60px;background:#222;font-family:Fredoka One"><span data-ui="N" data-live style="position:absolute;left:10px">250</span><i style="position:absolute;left:${gap}px;width:20px;height:20px;background:red"></i></div>`;
  const tight = await small(pair(40));
  assert.deepEqual(tight.listed, [{ element: "N", what: "has 30 px for its text, and a longer one shrinks", todo: "make room beside it on the page, or give it a width that its longest text fits in" }]);
  assert.deepEqual((await small(pair(60))).listed, []);
  assert.deepEqual((await small(pair(40).replace("data-live", ""))).listed, []);
  // Alike lines are one, with their number, the first names and the smallest room.
  const five = [1, 2, 3, 4, 5].map((n) => `<div data-ui="Row${n}" style="left:300px;top:${n * 30}px;width:200px;height:24px;background:#222;font-family:Fredoka One"><span data-ui="N${n}" data-live style="position:absolute;left:10px">250</span><i style="position:absolute;left:${38 + n}px;width:20px;height:20px;background:red"></i></div>`);
  const todo = "make room beside it on the page, or give it a width that its longest text fits in";
  const alike = (count) => five.slice(0, count).map((_, k) => `N${k + 1}: has ${29 + k} px for its text, and a longer one shrinks`);
  assert.deepEqual((await small(five.slice(0, 2).join(""))).listed, [{ element: "N1, N2", elements: alike(2), what: "has 29 px or more for its text, and a longer one shrinks", todo }]);
  assert.deepEqual((await small(five.join(""))).listed, [{ element: "N1, N2, N3 and 2 more, 5 in all", elements: alike(5), what: "has 29 px or more for its text, and a longer one shrinks", todo }]);
  // On the desktop page alone.
  const wide = (gap) => pair(gap).replace("width:200px;height:60px", "width:400px;height:60px");
  assert.match(saidOf(await both(pair(60), wide(40)), "N").join(), /^has [\d.]+ px for its text on the desktop page, and a longer one shrinks$/);
  // In that page's px, also when the panel keeps its shape: 60 px, for letters twice as large.
  const twice = pair(35).replace("width:200px;height:60px", "width:400px;height:120px;font-size:32px").replace("left:35px", "left:70px");
  assert.deepEqual(saidOf(await both(pair(60), twice), "N"), ["has 60 px for its text on the desktop page, and a longer one shrinks"]);
});

test("a box that is only as wide as a live text is listed", { skip }, async () => {
  const font = "font:400 14px/24px Fredoka One";
  const own = await small(`<div data-ui="Chip" data-live style="left:20px;top:20px;padding:0 20px;background:#234;${font}">40 leaves</div>`);
  const width = round1(by((await alone(`<div data-ui="Chip" style="left:20px;top:20px;padding:0 20px;background:#234;${font}">40 leaves</div>`)).phone, "Chip").box[2]);
  const todo = "set its width from the script, or give it a width on the page that its longest text fits in";
  assert.deepEqual(own.listed, [{ element: "Chip", what: `is as wide as its text now, ${width} px, and doesn't follow it`, todo }]);
  // The box around it, its face a ::before.
  const chip = (css, inside = '<i style="width:9px;height:9px;background:red"></i><span data-ui="N" data-live>250</span>') => `<div data-ui="Chip" style="left:20px;top:20px;display:flex;align-items:center;gap:4px;padding:0 9px;${font};${css}">${inside}</div>`;
  assert.match(saidOf(await small(chip("background:#234")), "Chip").join(), /^is as wide as N in it makes it, [\d.]+ px, and doesn't follow it$/);
  assert.match(saidOf(await small(chip("", undefined), '[data-ui=Chip]::before{content:"";position:absolute;inset:0;background:#234}'), "Chip").join(), /^is as wide as N in it makes it/);
  // One with a width of its own, or one that something else makes that wide.
  assert.deepEqual(saidOf(await small(chip("background:#234;width:120px")), "Chip"), []);
  assert.deepEqual(saidOf(await small(chip("background:#234;flex-direction:column", '<b data-ui="T">LONG TITLE</b><span data-ui="N" data-live>7</span>')), "Chip"), []);
});

test("a live text of several lines is one label that wraps, when that can have the page's line height", { skip }, async () => {
  const info = (css, text = "Two lines of made up words here", attrs = "data-live") => `<div data-ui="Info" ${attrs} style="left:20px;top:20px;width:130px;height:60px;font:400 16px/1.5 'Fredoka One';${css}">${text}</div>`;
  const { trees, listed } = await small(info(""));
  const [label, ...more] = parts(find({ trees }, "Info"));
  assert.deepEqual([label.name, more.length, label.props.Text, label.props.TextScaled, label.props.TextWrapped], ["Text", 0, "Two lines of made up words here", true, true]);
  // The letters' size is 1.17 times the page's, and the lines are 24 px apart.
  near([label.props.LineHeight], [24 / (16 * 1.17)], 0.002);
  const [x, y, w, h] = layout(trees[0], [750, 369]).get(label.key);
  // Studio needs one text size for the first line, and one LineHeight more for each other one.
  near([x, y + h / 2, h], [20, 44, 18.72 + 24], 1.2);
  assert.ok(w >= 130 && w < 140, `${w}`);
  assert.deepEqual(listed, [{ element: "Info", what: "its lines are one label: a text of fewer lines is drawn larger, one of more smaller", todo: "keep its texts as long, or set the MaxTextSize of its UITextSizeConstraint from the script" }]);
  // A <br> stays a line break.
  assert.equal(parts(find(await small(info("", "ONE<br>TWO")), "Info"))[0].props.Text, "ONE\nTWO");
  // As do the breaks of a text that keeps its own, whose spaces are one space here.
  for (const css of ["white-space:pre-line", "white-space:pre-wrap"]) {
    const kept = await small(info(css, "LINE ONE\nLINE TWO"));
    assert.deepEqual([parts(find(kept, "Info")).map(({ props }) => props.Text), kept.listed], [["LINE ONE\nLINE TWO"], listed], css);
  }
  // Roblox can't set lines closer than its letters' size, and one label has one style.
  const split = async (...more) => {
    const result = await small(info(...more));
    return [parts(find(result, "Info")).filter((kid) => kid.class === "TextLabel").map((kid) => kid.name), result.listed.filter(({ element }) => element === "Info")];
  };
  const what = "its 2 lines are labels of their own, Text_1 to Text_2";
  assert.deepEqual(await split("line-height:1"), [["Text_1", "Text_2"], [{ element: "Info", what, todo: "give it a line-height from 1.17 to 3.51, so one label can hold them, or break the text in the script" }]]);
  assert.deepEqual(await split("", "Two lines of <b>made-up</b> words"), [["Text_1", "Text_2"], [{ element: "Info", what, todo: "write it with no elements in it, so one label can hold them, or break the text in the script" }]]);
  assert.deepEqual(await split("height:80px", "ONE<br><br>TWO"), [["Text_1", "Text_2"], [{ element: "Info", what, todo: "write it with no empty line in it, so one label can hold them, or break the text in the script" }]]);
  // Still text has a label a line, as before.
  assert.deepEqual(await split("", undefined, ""), [["Text_1", "Text_2"], []]);
});

test("a live text that breaks where it has no space is one label with a line break there", { skip }, async () => {
  const word = "\u0e23\u0e49\u0e32\u0e19";
  const info = (text, attrs = "data-live", w = 130) => `<div data-ui="Info" ${attrs} style="left:20px;top:20px;width:${w}px;font:400 20px/1.6 Kanit">${text}</div>`;
  const css = fontFace("Kanit");
  const textOf = (result) => parts(find(result, "Info")).map(({ name, props }) => [name, props.Text]);
  const said = (result) => result.listed.filter(({ element, what }) => element === "Info" && /no space/.test(what));
  const thai = await small(info(word.repeat(7)), css);
  const [[name, text], ...more] = textOf(thai);
  assert.deepEqual([name, more.length, text.replaceAll("\n", "")], ["Text", 0, word.repeat(7)]);
  // The dictionary has the word: each line of the page ends after a whole one.
  const lines = text.split("\n");
  assert.ok(lines.length >= 2 && lines.every((one) => one.length % word.length === 0), JSON.stringify(lines));
  assert.deepEqual(said(thai), [{ element: "Info", what: "its lines break where there is no space, which Roblox never does: the label has a line break there", todo: "put line breaks into a new text from the script too, where it has to break" }]);
  // Only where there is no space: the other breaks are Roblox's to find.
  const mixed = await small(info(`one two three four ${word.repeat(6)}`), css);
  const [[, words]] = textOf(mixed);
  assert.match(words, /^one two three four /);
  assert.ok(words.includes("\n"), words);
  assert.equal(said(mixed).length, 1);
  assert.deepEqual(said(await small(info("one two three four five six"), css)), []);
  // A hyphen is no space.
  assert.deepEqual(textOf(await small(info("one two made-up words", undefined, 122), css)), [["Text", "one two made-\nup words"]]);
  // It isn't drawn smaller where it has as much room as on the page, and Roblox can't find other lines for it.
  assert.deepEqual(checkScreens(thai.trees).filter(({ what }) => /letters/.test(what)), []);
  // A still one is a label a line.
  const still = textOf(await small(info(word.repeat(7), ""), css));
  assert.deepEqual([still.length >= 2, still.map(([own]) => own)[1], still.map(([, one]) => one).join("")], [true, "Text_2", word.repeat(7)]);
});

test("a text that the desktop page breaks in other places, at no space, is listed with its letters' size there", { skip }, async () => {
  const word = "\u0e23\u0e49\u0e32\u0e19";
  const css = fontFace("Kanit");
  // Its width is in words, so any font breaks it alike.
  const info = (words, size, { attrs = "data-live", h = 4 * size, text = word.repeat(5) } = {}) => `<div data-ui="Info" ${attrs} style="left:20px;top:20px;width:calc(var(--word) * ${words * size});height:${h}px;font:400 ${size}px/1.6 Kanit">${text}</div>`;
  await page.goto(pathToFileURL(pageWith(`<i data-ui="Word" style="font:400 100px/1 Kanit">${word}</i>`, css)).href);
  const wide = await page.eval("document.querySelector('[data-ui=Word]').getBoundingClientRect().width / 100");
  const said = async (here, there) => {
    const { out: s } = await convert(pageWith(here, `${css}.safe{--word:${wide}px}`), wideWith(there, `${css}.safe{--word:${wide}px}`));
    assert.deepEqual(s.errors, []);
    return [s, s.listed.filter(({ what }) => /^its (lines break in|text has) other/.test(what))];
  };
  const todo = "put a <br> where it breaks, at the same places on both pages";
  for (const attrs of ["data-live", ""]) {
    // Four words and one, and three and two there: a line of four is too long for its letters.
    const [s, [line, ...more]] = await said(info(4.5, 20, { attrs }), info(3.5, 40, { attrs }));
    const [, there, built] = /^its lines break in other places on the desktop page: its letters are (\d+) px there and (\d+) px built$/.exec(line?.what) ?? [];
    assert.deepEqual([more, line?.element, line?.todo, there], [[], "Info", todo, "40"], `${attrs} ${JSON.stringify(s.listed)}`);
    // About 35, and 31 to 33 for a label a line: its part in px is less of a font with wider letters, as on Linux.
    assert.ok(built >= 30 && built <= 37, `${attrs} ${built}`);
    assert.ok(s.listed.every(({ what }) => !what.startsWith(LOOKS)), attrs);
  }
  // In a block, whose text has the block's share, and in another number of lines.
  const [, [block]] = await said(info(4.5, 20, { h: 80 }), info(4.5, 41, { h: 164 }).replace(/width:calc[^;]*;/, `width:${wide * 4.5 * 41 * 0.98}px;padding-right:${wide * 41}px;`));
  assert.match(block.what, /^its lines break in other places on the desktop page: its letters are 41 px there and 4\d px built$/);
  const [, others] = await said(info(4.5, 20), info(2.5, 40, { h: 200 }));
  assert.deepEqual(others.map(({ what }) => what.replace(/\d+ px/g, "N px")), ["its lines break in other places on the desktop page: its letters are N px there and N px built"]);
  // As on the phone page, and where there are spaces to break at.
  assert.deepEqual((await said(info(4.5, 20), info(4.6, 40)))[1], []);
  assert.deepEqual((await said(info(3, 20, { text: "one two three four" }), info(2.4, 40, { text: "one two three four", h: 300 })))[1].filter(({ what }) => /break/.test(what)), []);
});

test("a live text that has fewer lines on the desktop page is a label a line, as large as the page's letters on every screen", { skip }, async () => {
  const info = (w, h, size) => `<div data-ui="Info" data-live style="left:250px;top:100px;width:${w}px;height:${h};font:400 ${size}px/1.5 'Fredoka One'">Two lines of made-up words here</div>`;
  const letters = (result) => checkScreens(result.trees).filter(({ what }) => /letters/.test(what)).map(({ screen, what }) => `${screen}: ${what}`);
  const fewer = await both(info(200, "60px", 18), info(300, "60px", 20));
  assert.deepEqual(parts(find(fewer, "Info")).map(({ name, props }) => [name, props.Text]), [["Text_1", "Two lines of made-up"], ["Text_2", "words here"]]);
  assert.deepEqual(fewer.listed, [
    { element: "Info", what: "its text has other lines on the desktop page, and the phone page's are built", todo: "write the same text on both pages, in as many lines" },
    // Its lines have half of a box that is as high on both pages.
    { element: "Info", what: "looks different on the desktop page (text 20 px there and 18 px built)", todo: "make both pages alike, or change it there from a script" },
    { element: "Info", what: "its 2 lines are labels of their own, Text_1 to Text_2", todo: "have it in 2 lines on the desktop page too, so one label can hold them, or break the text in the script" },
  ]);
  // Its box is as high as its lines: 2 on the phone page, 1 on the desktop page, so it gets lower as the screen gets larger.
  const auto = await both(info(200, "auto", 18), info(400, "auto", 20));
  // With as many lines on both pages it is one label.
  const same = await both(info(200, "60px", 18), info(270, "100px", 26));
  assert.deepEqual(parts(find(same, "Info")).map(({ name, props }) => [name, props.TextWrapped]), [["Text", true]]);
  for (const [result, key, lines] of [[fewer, "Info/Text_1", 1], [auto, "Info/Text_1", 1], [auto, "Info/Text_2", 1], [same, "Info/Text", 2]]) {
    assert.deepEqual(letters(result), []);
    for (const { name, size } of SCREENS) {
      const [, , , h] = layout(result.trees[0], size).get(key);
      // 14 px letters, a line and a half apart where there are two.
      assert.ok(h >= 14 * (1.17 + (lines - 1) * 1.5), `${key} on ${name}: ${h}`);
    }
  }
});

test("a text with other lines on the desktop page has the phone page's lines there, in its letters and its lines' height", { skip }, async () => {
  const words = "Two lines of made-up words here";
  const info = (css, attrs = "") => `<div data-ui="Info" ${attrs} style="left:250px;top:100px;font:400 18px/1.5 'Fredoka One';${css}">${words}</div>`;
  /** Each label on the desktop page's screen: its left, middle and right, the middle of its height, and its height. */
  const labels = async (...pages) => {
    const result = await both(...pages);
    const laid = layout(result.trees[0], [1280, 720]);
    return parts(find(result, "Info")).map(({ key }) => laid.get(key)).map(([x, y, w, h]) => ({ x, centre: x + w / 2, right: x + w, middle: y + h / 2, h }));
  };
  const large = "width:400px;font-size:20px;";
  const high = 20 * 1.17 + 0.5;
  const [one, two] = await labels(info("width:200px"), info(large));
  near([one.x, one.middle, one.h, two.x, two.middle, two.h], [250, 115, high, 250, 145, high], 1.2);
  // In the middle of a box, and at the side of its text.
  const middle = "display:flex;align-items:center;justify-content:center;text-align:center;";
  const [up, down] = await labels(info(`width:200px;height:100px;${middle}`), info(`${large}height:140px;${middle}`));
  near([up.centre, up.middle, down.centre, down.middle], [450, 155, 450, 185], 1.2);
  const [, end] = await labels(info("width:200px;text-align:right"), info(`${large}text-align:right`));
  near([end.right], [650], 2);
  // More lines there: the one line is no wider than its box, so it is drawn smaller.
  for (const attrs of ["", "data-live"]) {
    const [line] = await labels(info("width:400px", attrs), info("width:200px;font-size:20px", attrs));
    near([line.x, line.middle, line.h], [250, 115, high], 1.2);
    assert.ok(line.right < 450 + 0.6 * words.length + 3, `${attrs} ${line.right}`);
  }
  // Text that hugs its words in a card: all its lines start at one side, as on the phone page.
  const card = (w, h, size) => `<div data-ui="Card" style="left:250px;top:100px;width:${w}px;height:${h}px;display:flex;align-items:center;justify-content:center;background:#234;font:400 ${size}px/1.5 'Fredoka One'"><span data-ui="Info" data-live>${words}</span></div>`;
  const [head, tail] = await labels(card(200, 80, 18), card(400, 90, 20));
  near([head.x, tail.x], [316, 316], 1.2);
});

test("a text that differs between the pages is listed with both", { skip }, async () => {
  const chip = (w, h, size, text, css = "") => `<div data-ui="Chip" style="left:20px;top:20px;width:${w}px;height:${h}px"><span data-ui="ChipText" style="font:400 ${size}px/1 'Fredoka One';${css}">${text}</span></div>`;
  const said = async (...pages) => (await both(...pages)).listed.filter(({ element }) => element === "ChipText");
  const differs = [{ element: "ChipText", what: 'its text is "locked now" on the desktop page, and "open" is built', todo: "write the same on both pages, or change it from a script" }];
  assert.deepEqual(await said(chip(100, 40, 16, "open"), chip(300, 80, 40, "locked now")), differs);
  // In a block that keeps its shape too.
  assert.deepEqual(await said(chip(100, 40, 16, "open"), chip(200, 80, 32, "locked now")), differs);
  assert.deepEqual((await said(chip(100, 40, 16, ""), chip(200, 80, 32, "locked now"))).map(({ what }) => what), ['its text is "locked now" on the desktop page, and nothing is built', "is empty and has no size, so it isn't built"]);
  // The same words in other lines are the same text, and what is hidden there is listed as that.
  assert.deepEqual(await said(chip(100, 40, 16, "one<br>open"), chip(200, 80, 32, "one open")), []);
  assert.deepEqual((await said(chip(100, 40, 16, "open"), chip(200, 80, 32, "locked now", "display:none"))).map(({ what }) => what), ["hidden on the desktop page"]);
});

test("an outlined text has a Contextual stroke as a share of its letters", { skip }, async () => {
  const one = await small('<b data-ui="A" style="font:400 20px Fredoka One;-webkit-text-stroke:4px #20222E;paint-order:stroke">HI</b>');
  const { Thickness, ApplyStrokeMode, StrokeSizingMode, Color } = helper(parts(find(one, "A"))[0], "UIStroke");
  assert.deepEqual([ApplyStrokeMode.enum, StrokeSizingMode.enum, Color], ["Enum.ApplyStrokeMode.Contextual", "Enum.StrokeSizingMode.ScaledSize", "#20222E"]);
  near([Thickness], [2 / 23.4], 0.0001);
});

test("a hidden element with a name is built with Visible false, without one it is skipped", { skip }, async () => {
  assert.equal(find(out, "Sold").props.Visible, false);
  assert.equal(all(out.trees[0]).filter(({ node }) => node.props.Text === "sold").length, 1);
  const none = await small('<div data-ui="A" style="width:9px;height:9px;background:red"></div><div data-ui="B" style="display:none">hi</div>');
  assert.deepEqual([find(none, "B"), none.listed.map((l) => l.element)], [undefined, ["B"]]);
});

test("a fade is applied once: to one picture, to a plain frame, else to a CanvasGroup", { skip }, async () => {
  assert.equal(parts(find(out, "Paper"))[0].props.ImageTransparency, 0.3);
  assert.equal(parts(find(out, "Card_Img_2"))[0].props.ImageTransparency, 0.3);
  assert.deepEqual([find(out, "Paper").class, parts(find(out, "Card_Img"))[0].props.ImageTransparency], ["Frame", undefined]);
  const faded = await small('<div data-ui="Plain" style="width:40px;height:40px;opacity:.5;background:#fff;border:2px solid #000"></div><div data-ui="Text" style="top:60px;opacity:.5;border:2px solid #000;font:400 20px Fredoka One">HI</div><div data-ui="Go" data-button style="top:90px;opacity:.5;font:400 20px Fredoka One">GO</div>');
  const plain = find(faded, "Plain");
  assert.deepEqual([plain.class, plain.props.BackgroundTransparency, helper(plain, "UIStroke").Transparency], ["Frame", 0.5, 0.5]);
  const text = find(faded, "Text");
  assert.deepEqual([text.class, text.props.GroupTransparency, helper(text, "UIStroke").Transparency], ["CanvasGroup", 0.5, 0.5]);
  // A button can't be a CanvasGroup.
  assert.deepEqual([find(faded, "Go").class, faded.listed.map((l) => l.element)], ["ImageButton", ["Go"]]);
});

test("what CSS paints on top is on top", { skip }, async () => {
  const stack = await small('<div data-ui="Box" style="width:90px;height:90px"><i data-ui="Top" style="position:absolute;z-index:5;width:9px;height:9px;background:red"></i><i data-ui="Mid" style="position:absolute;width:9px;height:9px;background:red"></i><p data-ui="Low" style="margin:0;height:9px;background:red"></p></div>');
  const [top, mid, low] = ["Top", "Mid", "Low"].map((name) => find(stack, name).props.ZIndex);
  assert.ok(top > mid && mid > low, `${top} ${mid} ${low}`);
});

test("nothing is lost: drawn elements = tree + pictures + listed", { skip }, () => {
  const names = nameNodes(phone.nodes);
  const keys = new Set(all(out.trees[0]).map(({ node }) => node.key));
  // What is inside a picture that is one whole is in the picture.
  const inPicture = (n) => { for (let at = n; at; at = phone.nodes[at.parent]) if (find(out, names[at.i])?.children.some((kid) => kid.name === "Art") && at.i !== n.i) return true; return false; };
  const drawsItself = (n) => n.shown && !n.mock && (n.text !== null || n.tag === "svg" || n.tag === "img" || n.pseudo.length > 0 || !/^rgba\(.*, 0\)$/.test(n.style["background-color"]) || n.style["background-image"] !== "none" || n.style["border-top-style"] !== "none");
  assert.deepEqual(phone.nodes.filter((n) => drawsItself(n) && !inPicture(n) && !keys.has(names[n.i])).map((n) => names[n.i]), []);
  assert.deepEqual(out.listed.map((l) => l.element), ["Key", "Card_Img, Card_Img_2"]);
});

test("a shape that can't be cut is listed", { skip }, async () => {
  const glow = await small('<div data-ui="A" style="filter:grayscale(1);font:400 20px Fredoka One">hi</div>');
  assert.match(glow.listed.find((l) => l.element === "A").what, /filter/);
});

test("a drawn child of the screen with no name, and a name used twice are errors", { skip }, async () => {
  const box = (attributes, x) => `<div ${attributes} style="left:${x}px;width:20px;height:20px;background:#f00"></div>`;
  const twice = await small(box('data-ui="A"', 0) + box('data-ui="A"', 30) + box('class="buy big"', 60) + '<div class="empty"></div>');
  assert.deepEqual([twice.errors.length, /phone page.*"A".*twice/.test(twice.errors[0]), /phone page: buy\.big at 60,0 20x20 is drawn.*data-mock/.test(twice.errors[1])], [4, true, true], twice.errors.join(" | "));
  // On Windows their pictures would be one file.
  const alike = await small(box('data-ui="Coins"', 0) + box('data-ui="coins"', 30));
  assert.match(alike.errors[0], /phone page: data-ui "coins" is used twice: give each its own name/);
});

test("a part that is much wider on the desktop page doesn't shrink to a stub on a small phone, nor does its label", { skip }, async () => {
  const pill = (x, w, h, text, inside = "") => `<div data-ui="Pill" style="left:${x}px;top:80px;width:${w}px;height:${h}px;background:#c22;text-align:center;font:400 16px/${h}px Fredoka One">${text}${inside}</div>`;
  const { out: s } = await convert(pageWith(pill(350, 50, 20, "GO")), wideWith(pill(540, 200, 34, "GO TO THE SHOP")));
  assert.deepEqual(s.errors, []);
  assert.deepEqual(helper(find(s, "Pill"), "UISizeConstraint"), { MinSize: { v2: [42.7, 0] } });
  const on = (screen, key) => layout(s.trees[0], screen).get(key);
  near(on([750, 369], "Pill"), [350, 80, 50, 20], 0.1);
  near(on([1280, 720], "Pill"), [540, 80, 200, 34], 1);
  assert.ok(on([640, 360], "Pill")[2] >= 42.6, `${on([640, 360], "Pill")}`);
  const [text, small] = [[750, 369], [640, 360]].map((screen) => on(screen, "Pill/Text")[2]);
  assert.ok(small >= text * SMALLEST - 0.1, `${small} of ${text}`);
  // What is in a fill gets as short as the script makes that.
  const track = (w, shine) => `<div data-ui="Track" style="left:20px;top:200px;width:${w}px;height:20px;background:#222"><i data-ui="Fill" data-live style="position:absolute;left:0;top:0;width:60%;height:100%;background:#0c0"><i data-ui="Shine" style="position:absolute;left:4px;top:4px;width:${shine}px;height:4px;background:#fff"></i></i></div>`;
  const bar = (await convert(pageWith(track(200, 20)), wideWith(track(500, 160)))).out;
  assert.deepEqual([bar.errors, ["Fill", "Shine"].map((name) => helper(find(bar, name), "UISizeConstraint"))], [[], [undefined, undefined]]);
});

test("a part doesn't shrink to a stub either in a panel that is narrower on the desktop page", { skip }, async () => {
  const panel = (x, w, h, [bx, bw]) => `<div data-ui="Panel" style="left:${x}px;top:80px;width:${w}px;height:${h}px;background:#222"><i data-ui="Buy" data-button style="position:absolute;left:${bx}px;top:20px;width:${bw}px;height:52px;background:#2a2"></i></div>`;
  const { out: s } = await convert(pageWith(panel(225, 300, 200, [110, 80])), wideWith(panel(510, 260, 300, [20, 220])));
  assert.deepEqual(s.errors, []);
  const on = (screen, key) => layout(s.trees[0], screen).get(key);
  near(on([750, 369], "Buy"), [335, 100, 80, 52], 0.1);
  near(on([1280, 720], "Buy"), [530, 100, 220, 52], 1);
  for (const { name, size } of SCREENS) assert.ok(on(size, "Buy")[2] >= 80 * SMALLEST - 0.1, `${name}: ${on(size, "Buy")}`);
});

test("a row of buttons that are much wider on the desktop page keeps its gaps on a small phone inside one named element", { skip }, async () => {
  const row = (x, y, h, buttons) => `<div data-ui="Row" style="left:${x}px;top:${y}px;width:${buttons[1][0] + buttons[1][1]}px;height:${h}px">${buttons.map(([left, w], k) => `<i data-ui="B${k + 1}" data-button style="position:absolute;left:${left}px;top:0;width:${w}px;height:${h}px;background:#2a2"></i>`).join("")}</div>`;
  const { out: s } = await convert(pageWith(row(250, 150, 52, [[0, 80], [88, 90]])), wideWith(row(425, 300, 60, [[0, 220], [234, 230]])));
  assert.deepEqual([s.errors, checkScreens(s.trees, true)], [[], []]);
});

test("a named part inside a stretched bar follows both pages", { skip }, async () => {
  const bar = (w, x) => pageWith(`<div data-ui="Bar" style="left:0;top:0;width:${w}px;height:40px;background:#000"><i data-ui="End" style="position:absolute;left:${x}px;top:10px;width:20px;height:20px;background:#fff"></i></div>`);
  const { phone: one } = await convert(bar(200, 170));
  const { desktop: other } = await convert(bar(700, 670));
  const { trees: [tree] } = convertPages({ phone: one, desktop: { ...other, screen: [0, 0, 1500, 369] }, families, art: new Map(), name: "Shop" });
  near(layout(tree, [1500, 369]).get("End"), [670, 10, 20, 20], 1);
  near(layout(tree, [750, 369]).get("End"), [170, 10, 20, 20], 1);
});

const FONT = "font:400 20px Fredoka One;";
const square = "position:absolute;width:20px;height:20px;background:#00f;";
const whats = (result, element) => result.listed.filter((entry) => entry.element.split(", ").includes(element)).map((entry) => entry.what);
const LOOKS = "looks different on the desktop page";
/** The page's desktop side at 1280x720, as desktop.html is laid out. */
const wideWith = (html, css = "") => pageWith(html, `${css}.stage{width:1280px;height:720px}.safe{left:0;width:1280px;height:720px}`);
const ordered = (result, names) => names.map((name) => find(result, name).props.ZIndex ?? 1);

test("a picture's own shadow isn't cut by the element's overflow: hidden", { skip }, async () => {
  const card = await small(`<div data-ui="Card" style="width:100px;height:60px;background:#f00;border-radius:12px 12px 0 0;overflow:hidden;box-shadow:0 8px 0 #000;${FONT}"><b data-ui="N">HI</b></div>`);
  const holds = (node, key) => all(node).some(({ node: kid }) => kid.key === key);
  const clips = all(card.trees[0]).map(({ node }) => node).filter((node) => node.props.ClipsDescendants);
  assert.deepEqual([clips.length, holds(clips[0], "N"), holds(clips[0], "Card/Art")], [1, true, false]);
  near(layout(card.trees[0], [750, 369]).get("N").slice(0, 2), layout(card.trees[0], [750, 369]).get("Card").slice(0, 2), 1);
});

test("a tilted box that should cut what is in it is listed, only when something sticks out", { skip }, async () => {
  const card = (left) => small(`<div data-ui="Card" style="left:40px;top:40px;width:100px;height:60px;background:#f00;overflow:hidden;transform:rotate(-8deg)"><i data-ui="Shine" style="${square}left:${left}px"></i></div>`);
  assert.match(whats(await card(90), "Card").join(), /tilted/);
  assert.deepEqual(whats(await card(20), "Card"), []);
});

test("what sticks out of a faded element is inside its CanvasGroup", { skip }, async () => {
  const faded = await small(`<div data-ui="Card" style="left:40px;top:40px;width:100px;height:60px;background:#f00;opacity:.6;box-shadow:0 8px 0 #000"><i data-ui="Badge" style="${square}right:-15px;top:-15px"></i></div>`);
  const boxes = layout(faded.trees[0], [750, 369]);
  const group = all(faded.trees[0]).map(({ node }) => node).filter((node) => node.class === "CanvasGroup");
  assert.deepEqual([group.length, group[0].props.GroupTransparency, all(group[0]).some(({ node }) => node.key === "Badge")], [1, 0.4, true]);
  near(boxes.get("Badge"), [135, 25, 20, 20], 0.3);
  near(boxes.get("Card"), [40, 40, 100, 60], 0.3);
  const [x, y, w, h] = boxes.get(group[0].key);
  assert.ok(x <= 40 && y <= 25.3 && x + w >= 154.7 && y + h >= 107.7, `${[x, y, w, h]}`);
  // Its shadow is in the group now, so the group fades it.
  assert.deepEqual(all(faded.trees[0]).filter(({ node }) => node.class === "UIShadow").map(({ node }) => node.props.Transparency), [0]);
});

test("z-index: -1 is under the element's own text and over its picture", { skip }, async () => {
  const go = await small(`<div data-ui="Btn" data-button style="width:100px;height:40px;clip-path:inset(0);background:#fff;isolation:isolate;${FONT}">PLAY<i data-ui="Bg" style="position:absolute;inset:0;z-index:-1;background:#0a0"></i></div>`);
  const [art, bg, text] = ordered(go, ["Btn/Art", "Bg", "Btn/Text"]);
  assert.ok(art < bg && bg < text && art >= 0, `${art} ${bg} ${text}`);
});

const PLATE = 'position:absolute;inset:-6px;background:#0f0;z-index:-1';
const covers = (result, element) => whats(result, element).filter((what) => /z-index/.test(what));

test("what a z-index below 0 puts behind the element it is in is listed, a ::before or not", { skip }, async () => {
  const css = `.a{position:relative;width:120px;height:40px;background:#f00}.a::before{content:"";${PLATE}}`;
  const pseudo = await small('<div data-ui="Btn" class="a"></div>', css);
  assert.deepEqual([pseudo.errors, pseudo.listed.map(({ element, what }) => [element, what])], [[], [["Btn_Before", "its z-index -1 puts it behind Btn, and in Roblox it covers Btn"]]]);
  assert.match(pseudo.listed[0].todo, /beside Btn, not in it/);
  const glow = `<i data-ui="Glow" style="${PLATE}"></i>`;
  const inside = (style, html = glow) => small(`<div data-ui="Bar" style="width:120px;height:40px;${style}">${html}</div>`);
  // Its fill, its outline, its picture; and a script may show what is hidden.
  for (const style of ["background:#f00", "border:3px solid #f00", "background:#f00;border-radius:9px 0"]) assert.equal(covers(await inside(style), "Glow").length, 1, style);
  assert.equal(covers(await inside("background:#f00", glow.replace("inset", "visibility:hidden;inset")), "Glow").length, 1);
  // The outermost one it is behind is named.
  const deep = await inside("background:#f00", `<div data-ui="Title" style="position:relative;width:60px;height:20px;background:#00f">${glow}</div>`);
  assert.match(covers(deep, "Glow").join(), /behind Bar,/);
  // What the remark says to do works.
  const beside = await small(`<i data-ui="Glow" style="${PLATE};inset:auto;width:132px;height:52px"></i><div data-ui="Bar" style="left:6px;top:6px;width:120px;height:40px;background:#f00"></div>`);
  const [plate, bar] = ordered(beside, ["Glow", "Bar"]);
  assert.deepEqual([beside.listed, plate < bar], [[], true]);
});

test("a z-index below 0 that is over the element it is in, as in Roblox, isn't listed", { skip }, async () => {
  const remarks = async (style, own = "") => {
    const bar = await small(`<div data-ui="Bar" style="width:120px;height:40px;background:#f00;${style}"><i data-ui="Glow" style="${PLATE};${own}"></i></div>`);
    assert.ok(find(bar, "Glow"));
    return covers(bar, "Glow");
  };
  // Each makes a stacking context, which keeps the plate over its fill.
  for (const style of ["z-index:0", "isolation:isolate", "transform:scale(1.1)", "translate:4px", "rotate:3deg", "scale:1.1", "perspective:90px", "opacity:.9", "will-change:left, transform", "contain:paint", "transform-style:preserve-3d", "position:sticky"]) assert.deepEqual(await remarks(style), [], style);
  // Nothing of Bar to be behind; no overlap; nothing drawn; and a z-index that does nothing.
  for (const [style, own] of [["background:none", ""], ["", "inset:auto;top:40px;width:20px;height:20px"], ["", "background:none"], ["", "position:static;display:block;height:9px"]]) assert.deepEqual(await remarks(style, own), [], `${style} ${own}`);
});

test("a static element that is scaled, tilted or faded is over its later neighbour, as CSS paints it", { skip }, async () => {
  for (const look of ["transform:scale(1.2)", "scale:1.2", "transform:rotate(-6deg)", "opacity:.9", "filter:brightness(1)"]) {
    const row = await small(`<div data-ui="Row" style="height:60px;display:flex"><div data-ui="C1" style="width:50px;background:red;${look}"></div><div data-ui="C2" style="width:50px;margin-left:-20px;background:blue"></div></div>`);
    const [one, two] = ordered(row, ["C1", "C2"]);
    assert.ok(one > two, `${look}: ${one} ${two}`);
  }
});

test("every element with the same remark is named", { skip }, async () => {
  const two = await small('<div data-ui="A" class="d"></div><div data-ui="B" class="d"></div>', '.d{width:9px;height:9px;background:red}.d::before{content:counter(n)}');
  assert.deepEqual(two.listed.map((entry) => entry.element), ["A, B"]);
});

test("what an element with no size draws is built or listed", { skip }, async () => {
  const css = '.ic{position:absolute}.ic::before{content:"";position:absolute;width:16px;height:16px;background:#fff}';
  const lost = await small(`<div data-ui="Panel" style="width:200px;height:100px;background:#000;${FONT}"><i class="ic"></i><i class="ic" data-ui="Named"></i><div style="height:0;box-shadow:0 0 0 1px #fff"></div><div style="width:0;display:flex;justify-content:center">GO</div></div>`, css);
  assert.deepEqual(["Panel_Before", "Named_Before"].map((name) => find(lost, name)?.props.BackgroundColor3), ["#FFFFFF", "#FFFFFF"]);
  const count = await small(`<div data-ui="Panel" style="width:200px;height:100px;background:#000;${FONT}"><i class="ic"></i><i class="ic" data-ui="Named"></i></div>`, ".ic{position:absolute}.ic::before{content:counter(n);position:absolute}");
  assert.deepEqual([whats(count, "Panel_Ic"), whats(count, "Named")], [["its ::before"], ["its ::before"]]);
  assert.match(whats(lost, "Panel_Div").join(), /box-shadow/);
  assert.equal(all(lost.trees[0]).filter(({ node }) => node.props.Text === "GO").length, 1);
  const toast = await small(`<div data-ui="A" style="width:9px;height:9px;background:red"><div><div data-ui="Toast" style="position:absolute;visibility:hidden;width:50px;height:20px;background:red"></div></div></div>`);
  assert.equal(find(toast, "Toast").props.Visible, false);
  const screen = await small(`LOOSE<div data-ui="A" style="width:9px;height:9px;background:red"></div><i class="ic"></i>`, `${css}.safe::after{content:"";position:absolute;inset:0;border:4px solid gold}`);
  assert.deepEqual(whats(screen, "the screen"), ["its ::after on the phone page", "its text LOOSE on the phone page", "its ::after on the desktop page", "its text LOOSE on the desktop page"]);
  assert.deepEqual(screen.errors, ["phone", "desktop"].map((kind) => `${kind} page: ic at 55,0 0x0 is drawn in the screen and has no data-ui: name it, or mark it data-mock if it isn't part of the UI`));
});

test("a filter, a mask or a cutting shape that doesn't reach the parts inside is listed", { skip }, async () => {
  const grey = await small(`<div data-ui="Item" style="width:60px;height:40px;background:#f00;filter:grayscale(1);${FONT}"><i data-ui="Icon" style="${square}"></i>LOCK</div>`);
  assert.match(whats(grey, "Item").join(), /filter/);
  // A drop shadow is behind the shape, and what is in the shape has none of its own to add.
  const shadow = await small(`<div data-ui="Item" style="width:60px;height:40px;background:#f00;filter:drop-shadow(0 2px 0 #000);${FONT}">LOCK</div>`);
  assert.deepEqual(whats(shadow, "Item"), []);
  const masked = await small(`<div data-ui="Item" style="width:60px;height:40px;background:#f00;mask-image:linear-gradient(#000,transparent);${FONT}">LOCK</div>`);
  assert.match(whats(masked, "Item").join(), /mask/);
  const peak = await small(`<div data-ui="Peak" style="width:120px;height:100px;background:red;clip-path:polygon(50% 0,100% 100%,0 100%)"><i data-ui="Top" style="${square}left:0;top:5px;width:120px"></i><i data-ui="Low" style="${square}left:50px;top:70px"></i></div>`);
  assert.deepEqual([whats(peak, "Top").length, whats(peak, "Low").length], [1, 0]);
});

test("a fill inside a slanted bar is a slanted picture; letters set upright again aren't listed", { skip }, async () => {
  const bar = await small(`<div data-ui="Bar" style="width:120px;height:40px;background:#333;transform:skewX(-20deg);${FONT}"><i data-ui="Fill" data-live style="position:absolute;width:60px;height:40px;background:#0f0"></i><b data-ui="Up" style="display:inline-block;font-weight:400;transform:skewX(20deg)">GO</b></div>`);
  assert.deepEqual(parts(find(bar, "Fill")).map((kid) => kid.name), ["Art"]);
  assert.deepEqual([whats(bar, "Up"), whats(bar, "Bar"), whats(bar, "Fill").length], [[], [], 1]);
  assert.match(whats(bar, "Fill")[0], /^below \d+ % its right end is cut off upright$/);
});

test("in a part that changes shape, everything keeps its own size and place on both pages", { skip }, async () => {
  const icon = (size) => `<svg width="${size}" height="${size}" style="position:absolute;left:${size / 4}px;top:${size / 4}px"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}"/></svg>`;
  const bar = (w, h, size) => `<div data-ui="Bar" style="left:10px;top:20px;width:${w}px;height:${h}px;background:#000">${icon(size)}<span style="position:absolute;left:${size * 2}px;top:0;font:400 ${size}px Fredoka One;color:#fff">XP</span></div>`;
  const row = (k) => `<div data-ui="Hud" style="inset:0"><div style="position:absolute;right:${10 * k}px;top:${100 * k}px;display:flex"><div data-ui="Coins" style="width:${100 * k}px;height:${34 * k}px;background:red"></div><div data-ui="Gems" style="width:${100 * k}px;height:${34 * k}px;background:red"></div></div></div>`;
  const { phone: one, desktop: two, out: both } = await convert(pageWith(bar(300, 40, 20) + row(1)), wideWith(bar(900, 62, 31) + row(1.55)));
  assert.deepEqual([both.errors, both.listed], [[], []]);
  for (const s of [one, two]) {
    const boxes = layout(both.trees[0], s.screen.slice(2));
    const names = nameNodes(s.nodes);
    for (const node of s.nodes) near(boxes.get(names[node.i]), drawnBox(node, s.nodes), 1.5, `${s.kind} ${names[node.i]}`);
    const [x, , , h] = boxes.get("Bar_Span/Text");
    const [{ box }] = s.nodes.find((node) => node.text === "XP").rows;
    near([x, h], [box[0], (s === one ? 20 : 31) * 1.17 + 0.5], 0.7, `${s.kind} letters`);
  }
});

test("a picture that is stretched, and a part with none like it on the desktop page, are listed", { skip }, async () => {
  const slant = (w, h, inside) => `<div data-ui="Bar" style="width:${w}px;height:${h}px;background:#f00;clip-path:ellipse()">${inside}</div>`;
  const { out: both } = await convert(pageWith(slant(300, 40, `<em style="${square}left:9px"></em><b data-ui="N" style="${FONT}">1</b>`)), wideWith(slant(900, 62, `<b data-ui="N" style="${FONT}">1</b>`)));
  assert.match(whats(both, "Bar").join(), /is stretched/);
  near([0, 1].map((k) => layout(both.trees[0], [[750, 369], [1280, 720]][k]).get("Bar/Art")).map(([, , w, h]) => w / h), [300 / 40, 900 / 62], 0.1);
  assert.match(whats(both, "Bar_Em").join(), /desktop page/);
});

test("an element's own shape has no gap in its box on any screen; an icon keeps its shape", { skip }, async () => {
  const cut = "clip-path:polygon(0 5px,5px 5px,5px 0,100% 0,100% 100%,0 100%)";
  const panel = (h, inside) => `<div data-ui="Panel" style="left:240px;top:60px;width:280px;height:${h}px;background:#123"><div data-ui="Face" style="position:absolute;inset:3px;background:repeating-linear-gradient(45deg,#8ac 0 7px,#79b 7px 15px);${cut}">${inside}</div></div>`;
  const word = `<b data-ui="Word" style="position:absolute;left:20px;top:20px;${FONT}">HI</b>`;
  const { out: s } = await convert(pageWith(panel(200, word)), wideWith(panel(300, word)));
  assert.deepEqual([s.errors, whats(s, "Face")], [[], ["its pattern is stretched, 1x as wide and 1.5x as high as on the desktop page"]]);
  for (const { name, size } of SCREENS) {
    const [face, art] = boxesOf(studioLayout(s.trees[0], size), "Face", "Face/Art");
    near(art, face, 1, name);
  }
  const leaf = (w, h, wrap = (svg) => svg) => wrap(`<svg data-ui="Leaf" style="left:9px;top:9px" width="${w}" height="${h}" viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" fill="#7b8"/><path d="M9 30L30 9" stroke="#fff"/></svg>`, w, h);
  const button = (svg, w, h) => `<div data-ui="Boost" style="left:9px;top:9px;width:${w}px;height:${h}px;clip-path:ellipse();background:#246">${svg.replace(' data-ui="Leaf"', "")}</div>`;
  for (const [name, wrap] of [["Leaf", undefined], ["Boost", button]]) {
    const { out: icon } = await convert(pageWith(leaf(40, 40, wrap)), wideWith(leaf(90, 60, wrap)));
    assert.deepEqual([icon.errors, whats(icon, name)], [[], ["its picture keeps the phone page's shape: it has no middle that can be stretched"]], name);
    const [, , w, h] = studioLayout(icon.trees[0], [1280, 720]).get(`${name}/Art`).box;
    near([w / h], [1], 0.02, name);
  }
});

test("a part only the desktop page has is listed, named or not", { skip }, async () => {
  const play = (inside) => `<div data-ui="Play" data-button style="width:90px;height:40px;background:red;${FONT}">PLAY${inside}</div>`;
  const { out: both } = await convert(pageWith(play("")), wideWith(play(`<kbd style="${square}right:0;top:0">E</kbd>`)));
  assert.match(whats(both, "Play_Kbd").join(), /only on the desktop page/);
});

test("a part hidden on the desktop page is listed and keeps its shape", { skip }, async () => {
  const jump = (more) => `<div data-ui="Jump" data-button style="right:10px;bottom:9px;width:60px;height:60px;background:#0af;${more}"></div>`;
  for (const hide of ["display:none", "visibility:hidden"]) {
    const { out: both } = await convert(pageWith(jump("")), wideWith(jump(hide)));
    assert.match(whats(both, "Jump").join(), /hidden on the desktop page/, hide);
    const [, , w, h] = layout(both.trees[0], [1280, 720]).get("Jump");
    near([w / h], [1], 0.01, hide);
  }
});

test("inside a block that keeps its shape, a part the desktop page hides or lacks is listed too", { skip }, async () => {
  const card = (k, hint) => `<div data-ui="Card" style="width:${100 * k}px;height:${60 * k}px;background:#000">${hint}</div>`;
  const tap = (more) => `<i data-ui="Tap" style="${square}${more}"></i>`;
  const { out: hides } = await convert(pageWith(card(1, tap(""))), wideWith(card(2, tap("display:none"))));
  assert.match(whats(hides, "Tap").join(), /hidden on the desktop page/);
  const { out: lacks } = await convert(pageWith(card(1, tap(""))), wideWith(card(2, "")));
  assert.match(whats(lacks, "Tap").join(), /only on the phone page/);
});

test("one message a font: the element that has it first is named, and a font only the desktop page lacks is an error too", { skip }, async () => {
  const label = (name, family, x) => `<b data-ui="${name}" style="left:${x}px;font:400 20px ${family}">GO</b>`;
  const absent = (family) => `the page asks for ${family} and this PC doesn't have it, so the page isn't drawn as designed: add it with @font-face or a Google Fonts link`;
  const lilita = `A: ${absent("Lilita One")}. Roblox has no font "Lilita One". Use "Builder Sans"`;
  const both = pageWith(label("A", "Lilita One", 0) + label("B", "Lilita One", 60) + label("C", "Verdana", 120) + label("D", "Verdana", 180));
  const { errors } = (await convert(both, both)).out;
  assert.deepEqual([errors[0], errors.filter((error) => /Lilita/.test(error)).length, errors.filter((error) => /no font "Verdana"/.test(error)).length], [lilita, 1, 1]);
  const wide = (await convert(pageWith(label("A", "Fredoka One", 0)), pageWith(label("A", "Caesar Dressing", 0)))).out;
  assert.deepEqual(wide.errors, [`desktop page: ${absent("Caesar Dressing")}`]);
});

const STRIPED = 'content:"";position:absolute;inset:0;background:repeating-linear-gradient(90deg,#fff 0 6px,#00f 6px 12px)';

test("the stripes of a plain bar are a picture in it, under its text", { skip }, async () => {
  const bar = await small(`<div data-ui="Bar" class="bar"><b data-ui="N" style="position:relative;font-weight:400">7</b></div>`, `.bar{width:120px;height:40px;background:#f00;${FONT}}.bar::before{${STRIPED}}`);
  assert.deepEqual([bar.errors, bar.listed, parts(find(bar, "Bar")).map((kid) => kid.name), parts(find(bar, "Bar_Before")).map((kid) => kid.name)], [[], [], ["Bar_Before", "N"], ["Art"]]);
  near(layout(bar.trees[0], [750, 369]).get("Bar_Before"), [0, 0, 120, 40], 0.3);
});

test("a ::before in its parent's picture isn't built, and doesn't make its parent cut what is inside", { skip }, async () => {
  const bar = await small(`<div data-ui="Bar" class="bar"><b data-ui="N">7</b></div><div data-ui="Lone" class="bar" style="top:80px">8</div>`, `.bar{width:120px;height:40px;background:#f00;overflow:hidden;border-radius:9px 0;box-shadow:0 5px 0 #000;${FONT}}.bar::before{${STRIPED}}`);
  assert.equal(all(bar.trees[0]).some(({ node }) => /_Before/.test(node.key)), false);
  assert.deepEqual([parts(find(bar, "Lone")).map((kid) => kid.name), whats(bar, "Lone")], [["Art", "Text"], []]);
});

test("a ::after that is text is a label", { skip }, async () => {
  const tag = await small('<div data-ui="Tag" class="tag">SALE</div>', `.tag{width:120px;height:40px;background:#f00;${FONT}}.tag::after{content:"NEW";position:absolute;right:4px;top:0}`);
  assert.deepEqual([tag.errors, tag.listed, parts(find(tag, "Tag_After")).map((kid) => kid.props.Text)], [[], [], ["NEW"]]);
});

test("a ::before with counter() is listed, on a shape that is a picture too", { skip }, async () => {
  const count = '::before{content:counter(n) ". "}';
  const two = await small(`<div data-ui="Plain" class="a" style="${FONT}">x</div><div data-ui="Shape" class="a" style="width:60px;height:30px;background:red;clip-path:inset(0);${FONT}">x</div>`, `.a${count}`);
  assert.deepEqual([whats(two, "Plain"), whats(two, "Shape")], [["its ::before"], ["its ::before"]]);
});

test("an endless animation on ::before is listed, in a picture of its own and in its parent's", { skip }, async () => {
  const css = `@keyframes run{to{background-position:24px 0}}.a{width:120px;height:20px;background:#f00}.a::before{${STRIPED};animation:run 1s linear infinite}`;
  const run = await small(`<div data-ui="A" class="a"></div><div data-ui="B" class="a" style="top:40px;clip-path:inset(0);${FONT}">GO</div><div data-ui="C" class="a" style="top:80px;clip-path:inset(0)"></div>`, css);
  assert.deepEqual([run.errors, ["A", "B", "C"].map((name) => whats(run, `${name}_Before`))], [[], [["the animation run"], ["the animation run", "is over the letters of B on the page, and under them in Roblox"], ["the animation run"]]]);
});

test("letters in a picture are drawn in the page's font too, so one that this PC lacks is an error", { skip }, async () => {
  const shape = (family) => small('<div data-ui="A" class="a"></div>', `.a{width:120px;height:20px;background:#f00;clip-path:inset(0)}.a::after{content:"GO";font-family:${family}}`);
  assert.match((await shape("Nowhere")).errors.join(), /^A_After: the page asks for Nowhere/);
  // Roblox needs no font for a picture.
  assert.deepEqual((await shape("Arial")).errors, []);
});

test("a font only the desktop page has, on a part the phone page lacks, is no error", { skip }, async () => {
  const card = (more) => `<div data-ui="Card" style="width:200px;height:60px;background:#000;${FONT}">HI${more}</div>`;
  const wide = (await convert(pageWith(card("")), wideWith(card('<kbd style="position:absolute;right:0;font-family:Nowhere">E</kbd>')))).out;
  assert.deepEqual([wide.errors, whats(wide, "Card_Kbd")], [[], ["only on the desktop page"]]);
});

const helpersOf = (node, name) => node.children.filter((kid) => kid.class === name).map((kid) => kid.props);
const text = (name, css, more = "") => `<div data-ui="${name}" style="left:20px;top:40px;${FONT}${css}"${more}>HI</div>`;
const OUTLINE = "-webkit-text-stroke:6px #111;paint-order:stroke fill;";
const DROP = "filter:drop-shadow(0 5px 0 #111)";
const LETTERS = 20 * 1.17 + 0.5;

test("text-shadow becomes a UIShadow of the letters", { skip }, async () => {
  const s = await small(text("A", "text-shadow:0 3px 0 #000") + text("B", "top:80px;text-shadow:0 0 4px #000,2px 0 0 #f00") + text("C", "top:120px;font-size:40px;text-shadow:0 0 10px #000"));
  assert.deepEqual([s.errors, s.listed], [[], []]);
  const boxes = layout(s.trees[0], [750, 369]);
  const [hard] = helpersOf(find(s, "A/Text"), "UIShadow");
  assert.deepEqual([hard.Mode, hard.BlurRadius, hard.Color, hard.Transparency], [{ enum: "Enum.ApplyShadowMode.Text" }, { udim: [0, 0] }, "#000000", 0]);
  near(hard.Offset.udim2, [0, 0, 3 / LETTERS, 0], 0.0001);
  const [soft, red] = helpersOf(find(s, "B/Text"), "UIShadow");
  const [, , w, h] = boxes.get("B/Text");
  near([soft.BlurRadius.udim[0], red.Offset.udim2[0]], [2.1 / Math.min(w, h), 2 / w], 0.0005);
  assert.ok(soft.ZIndex > red.ZIndex);
  near([helpersOf(find(s, "C/Text"), "UIShadow")[0].BlurRadius.udim[0]], [3 / Math.min(...boxes.get("C/Text").slice(2))], 0.0005);
});

test("a drop-shadow on a wrapper that draws nothing falls on what is in it", { skip }, async () => {
  const icon = '<svg data-ui="Icon" width="20" height="20" style="position:absolute;left:60px;top:0"><path d="M0 0H20V20H0z"/></svg>';
  const wrap = (filter, inside, more = "") => `<div data-ui="Wrap" style="left:20px;top:40px;width:120px;height:50px;filter:${filter};${more}">${inside}</div>`;
  const name = `<b data-ui="Name" style="position:absolute;left:0;top:0;${FONT}">HI</b>`;
  const both = await small(wrap("drop-shadow(0 5px 0 #111)", name + icon));
  assert.deepEqual([both.errors, both.listed], [[], []]);
  near(helpersOf(find(both, "Name/Text"), "UIShadow")[0].Offset.udim2, [0, 0, 5 / LETTERS, 0], 0.0001);
  near(layout(both.trees[0], [750, 369]).get("Icon/Art"), [80, 40, 20, 25], 0.4);
  // Its frame draws nothing, so that throws none.
  assert.deepEqual(["Wrap", "Name", "Icon"].flatMap((part) => helpersOf(find(both, part), "UIShadow")), []);
  const box = '<i data-ui="Box" style="position:absolute;left:10px;top:5px;width:60px;height:20px;background:#0f0;border-radius:5px"></i>';
  const boxed = async (filter, inside = box, more = "") => {
    const s = await small(wrap(filter, inside, more));
    assert.deepEqual([s.errors, s.listed], [[], []]);
    return helpersOf(find(s, "Box"), "UIShadow");
  };
  const [hard] = await boxed("drop-shadow(0 5px 0 #111)");
  assert.deepEqual([hard.Offset, hard.BlurRadius, hard.Color], [{ udim2: [0, 0, 0.25, 0] }, { udim: [0.025, 0] }, "#111111"]);
  assert.deepEqual((await boxed("drop-shadow(0 4px 6px #111)"))[0].BlurRadius, { udim: [0.6, 0] });
  // Its outline throws it too, and a tilt of its own doesn't turn the shadow.
  assert.deepEqual((await boxed("drop-shadow(0 5px 0 #111)", box.replace("background", "outline:2px solid #f00;background")))[0].Spread, { udim2: [round(4 / 60), 0, 0.2, 0] });
  near((await boxed("drop-shadow(0 6px 0 #111)", box.replace("background", "transform:rotate(90deg);background")))[0].Offset.udim2, [0.1, 0, 0, 0], 0.0001);
  const soft = await small(wrap("drop-shadow(0 4px 6px #111)", name.replace("20px", "40px")));
  near([helpersOf(find(soft, "Name/Text"), "UIShadow")[0].BlurRadius.udim[0]], [4.8 / Math.min(...layout(soft.trees[0], [750, 369]).get("Name/Text").slice(2))], 0.0005);
  // A see-through box shows its shadow through itself, so it is a picture.
  const glass = await small(wrap("drop-shadow(0 5px 0 #111)", box.replace("#0f0", "#0f08") + name));
  near(layout(glass.trees[0], [750, 369]).get("Box/Art"), [30, 45, 60, 25], 0.4);
});
const round = (n) => Math.round(n * 1e6) / 1e6;

const dropWrap = (inside, filter = "drop-shadow(0 5px 0 #111)", more = "") => `<div data-ui="Wrap" style="left:20px;top:40px;width:200px;height:60px;filter:${filter};${more}">${inside}</div>`;
const at = (name, css, inside = "") => `<div data-ui="${name}" style="position:absolute;${css}">${inside}</div>`;
const FALLS = (name) => [`its shadow falls on ${name}`];

test("what lies on a solid part of the wrapper throws no shadow on it", { skip }, async () => {
  const name = at("Name", `left:30px;top:20px;${FONT}`, "HI");
  const shadows = async (under, more = "") => {
    const s = await small(dropWrap(under + name, undefined, more));
    assert.deepEqual(s.errors, []);
    return [helpersOf(find(s, "Name/Text"), "UIShadow").length, whats(s, "Name")];
  };
  const plate = "left:0;top:0;width:200px;height:60px;background:#0f0;";
  assert.deepEqual(await shadows(at("Plate", `${plate}border-radius:12px`)), [0, []]);
  // Only what is known to be solid all the way hides it.
  for (const css of ["border-radius:50%;width:52px;height:52px", "opacity:.5", "transform:rotate(9deg)", "clip-path:circle(50%)", "width:40px"]) assert.deepEqual(await shadows(at("Plate", plate + css)), [1, FALLS("Plate")], css);
  // One that is drawn over the text throws its shadow over it on the page too.
  assert.deepEqual(await shadows(at("Plate", `${plate}z-index:3`)), [1, []]);
  // In a box that throws it, what sticks out has none.
  const card = await small(`<div data-ui="Wrap" style="left:20px;top:40px;width:80px;height:80px;${DROP}"><div data-ui="Card" style="width:80px;height:40px;background:#0f0"><i data-ui="Out" style="${square}right:-9px;top:4px"></i></div></div>`);
  assert.match(whats(card, "Card").join(), /drop-shadow.*sticks out/);
});

test("a mostly clear picture behind a text keeps its shadow, which is listed", { skip }, async () => {
  const dots = '<svg data-ui="Dots" width="200" height="60" style="position:absolute;left:0;top:0"><circle cx="8" cy="8" r="5" fill="#ff0"/><circle cx="190" cy="50" r="5" fill="#ff0"/></svg>';
  const s = await small(dropWrap(dots + at("Win", `left:60px;top:15px;${FONT}`, "WIN"), "drop-shadow(0 4px 0 #000)"));
  assert.deepEqual([s.errors, s.listed], [[], [{ element: "Win", what: "its shadow falls on Dots", todo: "the page draws it behind both: give each part a drop-shadow of its own there" }]]);
  near(helpersOf(find(s, "Win/Text"), "UIShadow")[0].Offset.udim2, [0, 0, 4 / LETTERS, 0], 0.0001);
  // An outlined one has a label for it.
  const outlined = await small(dropWrap(dots + at("Win", `left:60px;top:15px;${FONT}${OUTLINE}`, "WIN")));
  assert.deepEqual([whats(outlined, "Win"), Boolean(find(outlined, "Win/Text_Shadow"))], [FALLS("Dots"), true]);
});

test("a shadow that lands on an earlier part of the wrapper is listed, one that part hides isn't drawn", { skip }, async () => {
  const box = (name, css) => at(name, `width:60px;height:20px;background:#0f0;${css}`);
  const second = async (one, two, filter) => {
    const s = await small(dropWrap(one + two, filter));
    assert.deepEqual([s.errors, helpersOf(find(s, "One"), "UIShadow").length, whats(s, "One")], [[], 1, []]);
    return [helpersOf(find(s, "Two"), "UIShadow").length, whats(s, "Two")];
  };
  // Beside it, below it, and half on it.
  assert.deepEqual(await second(box("One", "left:0;top:0"), box("Two", "left:60px;top:0")), [1, []]);
  assert.deepEqual(await second(box("One", "left:0;top:0"), box("Two", "left:0;top:22px")), [1, []]);
  assert.deepEqual(await second(box("One", "left:0;top:0"), box("Two", "left:0;top:22px"), "drop-shadow(0 5px 6px #111)"), [1, FALLS("One")]);
  assert.deepEqual(await second(box("One", "left:0;top:12px"), box("Two", "left:30px;top:0")), [1, FALLS("One")]);
  // The dark side under a button.
  assert.deepEqual(await second(box("One", "left:0;top:4px;border-radius:8px"), box("Two", "left:0;top:0;border-radius:8px"), "drop-shadow(0 3px 0 #111)"), [0, []]);
});

test("the upper one of two shifted copies of a text throws no shadow on the lower one", { skip }, async () => {
  const red = "drop-shadow(0 5px 0 #f00)";
  const ink = "color:#111;-webkit-text-stroke:6px #111;";
  const copies = async (under, over, filter = red) => {
    const s = await small(`<div data-ui="Head" style="left:20px;top:40px;${FONT}filter:${filter}"><span data-ui="Low" style="display:block;${under}">HI</span><span data-ui="High" style="position:absolute;left:0;top:-3px;color:#fff;${over}">HI</span></div>`);
    assert.deepEqual([s.errors, Boolean(find(s, "Low/Text"))], [[], true]);
    return [helpersOf(find(s, "High/Text"), "UIShadow").length, whats(s, "High")];
  };
  assert.deepEqual(await copies(ink, ""), [0, []]);
  // Not hidden: lower than the lower one's own shadow, seen through hollow letters, or of another text.
  assert.deepEqual(await copies(ink, "top:4px"), [1, FALLS("Low")]);
  assert.deepEqual(await copies(ink.replace("#111;", "transparent;"), ""), [1, FALLS("Low")]);
  assert.deepEqual(await copies(ink, "", "drop-shadow(0 16px 0 #f00)"), [1, FALLS("Low")]);
  // The filter on the text itself, the dark copy an ::after under it.
  const after = await small('<div data-ui="Logo" class="l" data-t="HI">HI</div>', `.l{left:20px;top:40px;${FONT}color:#fff;filter:${red}}.l::after{content:attr(data-t);position:absolute;left:0;top:3px;z-index:-1;${ink}}`);
  assert.deepEqual([after.errors, after.listed, helpersOf(find(after, "Logo/Text"), "UIShadow").length, Boolean(find(after, "Logo_After/Text_Shadow"))], [[], [], 0, true]);
});

test("how far a lower copy hides the upper one's shadow goes by how thick the letters are", { skip }, async () => {
  const copies = async (font, y) => {
    const s = await small(`<div data-ui="Head" style="left:20px;top:40px;font:${font};filter:drop-shadow(0 ${y}px 0 #f00)"><span data-ui="Low" style="display:block;color:#111">HI</span><span data-ui="High" style="position:absolute;left:0;top:-2px;color:#fff">HI</span></div>`, fontFace("Montserrat"));
    assert.deepEqual([s.errors, Boolean(find(s, "Low/Text"))], [[], true]);
    return [helpersOf(find(s, "High/Text"), "UIShadow").length, whats(s, "High").filter((what) => /falls/.test(what))];
  };
  const [hidden, seen] = [[0, []], [1, FALLS("Low")]];
  assert.deepEqual([await copies("400 42px Montserrat", 3), await copies("500 42px Montserrat", 4)], [hidden, seen]);
  assert.deepEqual([await copies("700 42px Montserrat", 4), await copies("700 42px Montserrat", 6)], [hidden, seen]);
  assert.deepEqual([await copies("900 42px Montserrat", 6), await copies("900 42px Montserrat", 8)], [hidden, seen]);
  assert.deepEqual([await copies("400 42px Fredoka One", 6), await copies("400 42px Fredoka One", 8)], [hidden, seen]);
});

test("two shadows of which the second falls from the first too are listed", { skip }, async () => {
  const two = await small(text("A", "filter:drop-shadow(2px 0 0 #111) drop-shadow(0 2px 0 #111)"));
  assert.equal(helpersOf(find(two, "A/Text"), "UIShadow").length, 2);
  assert.match(whats(two, "A").join(), /from the letters alone/);
});

test("the drop-shadow of a text with an outline has the outline's shape", { skip }, async () => {
  const check = (s, name, y) => {
    assert.deepEqual([s.errors, s.listed], [[], []]);
    const [label, copy] = ["Text", "Text_Shadow"].map((own) => find(s, `${name}/${own}`));
    assert.ok(parts(find(s, name)).includes(copy));
    assert.deepEqual([copy.name, copy.class, copy.shadowOf, copy.props.ZIndex, copy.props.Text, copy.props.FontFace, copy.props.TextColor3], ["Text_Shadow", "TextLabel", label.key, label.props.ZIndex - 1, "HI", label.props.FontFace, "#111111"]);
    assert.deepEqual([helpersOf(copy, "UIStroke"), helpersOf(copy, "UITextSizeConstraint")], [helpersOf(label, "UIStroke").map((stroke) => ({ ...stroke, Color: "#111111" })), helpersOf(label, "UITextSizeConstraint")]);
    assert.deepEqual([label, copy].flatMap((node) => helpersOf(node, "UIShadow")), []);
    const boxes = layout(s.trees[0], [750, 369]);
    const [bx, by, bw, bh] = boxes.get(label.key);
    near(boxes.get(copy.key), [bx, by + y, bw, bh], 0.01);
    assert.deepEqual([copy.props.Size.udim2[1], copy.props.Position.udim2[3]], [0, 0]);
  };
  const red = OUTLINE.replace("#111", "#a00");
  check(await small(text("A", red + DROP)), "A", 5);
  check(await small(`<div data-ui="Wrap" style="left:20px;top:40px;${DROP}"><b data-ui="A" style="${FONT}${red}">HI</b></div>`), "A", 5);
  check(await small(text("A", `${red}${DROP.replace("5px", "2px")}`)), "A", 2);
  check(await small(text("A", OUTLINE + DROP)), "A", 5);
  const lines = await small(text("A", `width:200px;${OUTLINE}${DROP}`).replace("HI", "HI<br>YOU"));
  const [one, two, oneShadow, twoShadow] = ordered(lines, ["A/Text_1", "A/Text_2", "A/Text_1_Shadow", "A/Text_2_Shadow"]);
  assert.ok(Math.max(oneShadow, twoShadow) < Math.min(one, two));
});

test("a half-clear shadow of an outlined text is an opaque copy in a CanvasGroup that has room for the outline", { skip }, async () => {
  const s = await small(text("A", `${OUTLINE}filter:drop-shadow(0 5px 0 rgba(17,17,17,.4))`));
  assert.deepEqual([s.errors, s.listed], [[], []]);
  const group = find(s, "A/Text_Shadow");
  const [copy] = parts(group);
  assert.deepEqual([group.class, group.name, group.props.GroupTransparency, group.shadowOf], ["CanvasGroup", "Text_Shadow", 0.6, "A/Text"]);
  assert.deepEqual([copy.name, copy.class, copy.props.TextTransparency, helpersOf(copy, "UIStroke")[0].Transparency, copy.shadowOf], ["Text", "TextLabel", 0, 0, "A/Text"]);
  const boxes = layout(s.trees[0], [750, 369]);
  const [x, y, w, h] = boxes.get("A/Text");
  near(boxes.get(copy.key), [x, y + 5, w, h], 0.01);
  near(boxes.get(group.key), [x - 5, y, w + 10, h + 10], 0.01);
});

test("a half-clear shadow keeps its label's size on the desktop page, when the element's shape changes", { skip }, async () => {
  const bar = (w, h, size, stroke) => `<div data-ui="Bar" style="left:20px;top:40px;width:${w}px;height:${h}px;background:#235"><b data-ui="T" style="display:block;text-align:center;font:400 ${size}px/${h}px Fredoka One;-webkit-text-stroke:${stroke}px #111;paint-order:stroke fill;filter:drop-shadow(0 5px 0 rgba(0,0,0,.4))">HELLO</b></div>`;
  for (const [size, stroke] of [[40, 12], [30, 9], [40, 6]]) {
    const { out: s } = await convert(pageWith(bar(200, 40, 20, 6)), wideWith(bar(700, 80, size, stroke)));
    assert.deepEqual([s.errors, s.listed], [[], []]);
    for (const screen of [[750, 369], [1280, 720], [1000, 500]]) {
      const boxes = layout(s.trees[0], screen);
      const [label, copy, group] = ["T/Text", "T/Text_Shadow/Text", "T/Text_Shadow"].map((key) => boxes.get(key));
      near(copy.slice(2), label.slice(2), 0.02, `${size} at ${screen}`);
      // Offsets are whole px, in a parent that grows 3.5 times.
      near(copy.slice(0, 2), [label[0], label[1] + 5], 1.3, `${size} at ${screen}`);
      // Room for the outline, which grows with the letters.
      const outline = (3 * label[3]) / 24.44;
      assert.ok(copy[0] - group[0] > outline && copy[1] - group[1] > outline, `${group} cuts the outline of ${copy}`);
    }
  }
});

test("a drop-shadow is as clear as what throws it", { skip }, async () => {
  const copyOf = async (css) => {
    const s = await small(text("A", css));
    assert.deepEqual([s.errors, s.listed], [[], []]);
    const [label, copy] = ["Text", "Text_Shadow"].map((own) => find(s, `A/${own}`));
    const inner = copy.class === "CanvasGroup" ? parts(copy)[0] : copy;
    return [label, inner].map((node) => [node.props.TextTransparency, helpersOf(node, "UIStroke")[0].Transparency]).concat(copy.props.GroupTransparency ?? 0);
  };
  const line = "-webkit-text-stroke:2px #fff;paint-order:stroke fill;";
  // Studio centres the outline on the letters' edge, under them, so a copy as clear as its label is right.
  assert.deepEqual(await copyOf(`color:transparent;${line}filter:drop-shadow(0 3px 0 #000)`), [[1, 0], [1, 0], 0]);
  assert.deepEqual(await copyOf(`color:rgba(255,0,0,.4);${line}filter:drop-shadow(0 3px 0 rgba(0,0,0,.5))`), [[0.6, 0], [0.6, 0], 0.5]);
  assert.deepEqual(await copyOf(`color:#f00;${line.replace("#fff", "rgba(255,255,255,.3)")}filter:drop-shadow(0 3px 0 #000)`), [[0, 0.7], [0, 0.7], 0]);
  // Two copies in one wrapper: the upper one's letters fill the shadow, unless the filter is the lower one's.
  const hollow = "color:transparent;-webkit-text-stroke:6px #111";
  const filled = (s) => find(s, "Head_F/Text_Shadow").props.TextTransparency;
  assert.equal(filled(await small(head('class="s"', 'class="f"', DROP).replace("color:#111;-webkit-text-stroke:6px #111", hollow))), 0);
  assert.equal(filled(await small(head('class="s"', 'class="f"').replace("color:#111;-webkit-text-stroke:6px #111", `${hollow};${DROP}`))), 1);
});

test("an outlined text's shadow with a blur, or of a text that changes in play, is listed", { skip }, async () => {
  const soft = await small(text("A", `${OUTLINE}filter:drop-shadow(0 5px 4px #111)`));
  assert.deepEqual([whats(soft, "A"), Boolean(find(soft, "A/Text_Shadow"))], [["its drop-shadow is drawn without its blur"], true]);
  const live = await small(text("A", `${OUTLINE}${DROP};width:200px`, " data-live"));
  assert.deepEqual(live.listed, [{ element: "A", what: "its shadow is a label of its own, Text_Shadow", todo: "set the text of both" }]);
});

test("a glow around an outlined text is listed, not drawn as a copy under it", { skip }, async () => {
  const s = await small(text("A", `${OUTLINE}filter:drop-shadow(0 0 8px gold)`));
  assert.deepEqual([s.errors, whats(s, "A"), parts(find(s, "A")).map((kid) => kid.name)], [[], ["its drop-shadow is a glow around its outline, and isn't drawn"], ["Text"]]);
  // The one beside it is drawn.
  const two = await small(text("A", `${OUTLINE}filter:drop-shadow(0 0 8px gold) drop-shadow(0 4px 0 #111)`));
  assert.deepEqual([whats(two, "A").length, parts(find(two, "A")).map((kid) => kid.name)], [2, ["Text", "Text_Shadow"]]);
});

test("a shadow is said to fall only on parts that are there, when it is drawn", { skip }, async () => {
  const low = at("Low", `left:0;top:0;${FONT}`, "HI");
  const near = at("Near", `left:4px;top:4px;${FONT}${OUTLINE}`, "HI");
  const falls = async (inside, filter) => {
    const s = await small(dropWrap(inside, filter));
    assert.deepEqual(s.errors, []);
    return s.listed.filter(({ what }) => /falls on/.test(what)).map(({ element, what }) => [element, what]);
  };
  assert.deepEqual(await falls(low + near), [["Near", "its shadow falls on Low"]]);
  assert.deepEqual(await falls(low + near, "drop-shadow(0 0 8px #111)"), []);
  // Two copies of a text are one label: its name, once.
  const twice = '<span data-ui="Ink" style="position:absolute;left:0;top:0;color:#111;-webkit-text-stroke:6px #111">HI</span><span data-ui="Gold" style="position:absolute;left:0;top:0;color:#ff0">HI</span>';
  assert.deepEqual(await falls(`<div style="position:absolute;left:0;top:0;${FONT}">${twice}</div>${near}`), [["Near", "its shadow falls on Gold"]]);
});

test("many boxes in a wrapper with a drop-shadow take no time", { skip }, async () => {
  const tiles = Array.from({ length: 300 }, (_, k) => `<i style="position:absolute;left:${(k % 20) * 35}px;top:${Math.floor(k / 20) * 23}px;width:32px;height:20px;border-radius:4px;background:#0f0"></i>`).join("");
  const read = await readPage(page, pageWith(`<div data-ui="Wrap" style="left:0;top:0;width:700px;height:340px;${DROP}">${tiles}</div>`), "phone");
  const from = performance.now();
  const styled = styleAll(read, families);
  const ms = performance.now() - from;
  assert.equal([...styled.values()].filter(({ helpers }) => helpers.some((one) => one.class === "UIShadow")).length, 300);
  assert.ok(ms < 2000, `${ms} ms`);
});

const FILL = "background:linear-gradient(#ff0,#f80);-webkit-background-clip:text;color:transparent;";
const head = (under, over, more = "") => `<div data-ui="Head" style="left:20px;top:40px;${FONT}${more}"><span ${under} style="display:block;color:#111;-webkit-text-stroke:6px #111">HI</span><span ${over} style="position:absolute;left:0;top:0;${FILL}">HI</span></div>`;

test("two stacked copies of a headline are one label", { skip }, async () => {
  const s = await small(head('class="s"', 'class="f"', DROP));
  assert.deepEqual([s.errors, s.listed, parts(find(s, "Head")).map((kid) => kid.name)], [[], [], ["Head_F"]]);
  assert.deepEqual(parts(find(s, "Head_F")).map((kid) => kid.name), ["Text", "Text_Shadow"]);
  const label = find(s, "Head_F/Text");
  const stroke = label.children.find((kid) => kid.class === "UIStroke");
  near([stroke.props.Thickness], [3 / 23.4], 0.0001);
  assert.deepEqual([label.props.TextColor3, stroke.props.Color, stroke.children.map((kid) => [kid.class, kid.props.Color])], ["#FFFFFF", "#111111", [["UIGradient", { colorseq: [[0, "#FFFFFF"], [1, "#FFFFFF"]] }]]]);
  assert.equal(helpersOf(label, "UIGradient").length, 1);
  assert.deepEqual(helpersOf(find(s, "Head_F/Text_Shadow"), "UIGradient"), []);
  // The one with a name gives it, the upper one's when both have one.
  assert.ok(find(await small(head('data-ui="Ink"', 'class="f"')), "Ink/Text"));
  const named = await small(head('data-ui="Ink"', 'data-ui="Gold"'));
  assert.deepEqual([Boolean(find(named, "Gold/Text")), find(named, "Ink"), whats(named, "Ink")], [true, undefined, ["is one label with Gold"]]);
  // As a ::before too.
  const pseudo = await small('<div data-ui="Logo" class="l" data-t="HI"><span>HI</span></div>', `.l{${FONT}}.l::before{content:attr(data-t);position:absolute;left:0;top:0;-webkit-text-stroke:6px #111;color:#111}.l span{position:relative;${FILL}}`);
  assert.deepEqual([pseudo.errors, pseudo.listed, parts(find(pseudo, "Logo")).map((kid) => kid.name)], [[], [], ["Logo_Span"]]);
});

test("a headline of two copies has each page's own shadow", { skip }, async () => {
  const at = (w, h, size, y) => `<div data-ui="Head" style="left:20px;top:40px;width:${w}px;height:${h}px;font:400 ${size}px/${h}px Fredoka One"><span style="display:block;color:#111;-webkit-text-stroke:6px #111;filter:drop-shadow(0 ${y}px 0 #111)" class="s">HI</span><span data-ui="Gold" style="position:absolute;left:0;top:0;width:100%;${FILL}">HI</span></div>`;
  const { out: s } = await convert(pageWith(at(200, 40, 20, 5)), wideWith(at(700, 60, 22, 10)));
  assert.deepEqual([s.errors, s.listed, find(s, "Gold/Text_Shadow")?.class], [[], [], "TextLabel"]);
  for (const [size, y] of [[[750, 369], 5], [[1280, 720], 10]]) {
    const boxes = layout(s.trees[0], size);
    near([boxes.get("Gold/Text_Shadow")[1] - boxes.get("Gold/Text")[1]], [y], 1, `at ${size}`);
  }
});

test("copies that differ stay two labels", { skip }, async () => {
  const count = async (html) => all((await small(html)).trees[0]).filter(({ node }) => node.class === "TextLabel").length;
  assert.equal(await count(head("", "").replace("left:0;top:0", "left:3px;top:0")), 2);
  assert.equal(await count(head("", "").replace(/HI(?=<\/span><\/div>)/, "HO")), 2);
  assert.equal(await count(head("", "").replace("#f80", "#f808")), 2);
  // The outline is over the gradient.
  assert.equal(await count(head("", "").replace("display:block", "display:block;position:relative;z-index:3")), 2);
});

test("gradient text with no copy under it", { skip }, async () => {
  const s = await small(text("A", FILL));
  assert.deepEqual([s.errors, s.listed, helpersOf(find(s, "A/Text"), "UIStroke"), helpersOf(find(s, "A/Text"), "UIGradient").length], [[], [], [], 1]);
});

test("half-clear letters over a gradient have the gradient, and the tint is listed", { skip }, async () => {
  const tint = "color:rgba(255,255,255,.3)";
  const tinted = (s, name) => [helpersOf(find(s, `${name}/Text`), "UIGradient").length, whats(s, name)];
  const said = [1, ["its fill rgba(255, 255, 255, 0.3) over what is in its letters"]];
  const s = await small(text("A", `${FILL}${tint}`));
  assert.deepEqual([s.errors, tinted(s, "A")], [[], said]);
  // The letters of a part in it too, but not over a box of its own.
  const inner = (css) => small(text("A", FILL).replace("HI", `H<b data-ui="B" style="font-weight:400;${tint};${css}">I</b>`));
  assert.deepEqual(tinted(await inner(""), "B"), said);
  const boxed = await inner("background:#f00");
  assert.deepEqual([tinted(boxed, "B"), find(boxed, "B").props.BackgroundColor3], [[0, []], "#FF0000"]);
  // With nothing in the letters they are just half clear.
  const plain = await small(text("A", `-webkit-background-clip:text;${tint}`));
  assert.deepEqual([plain.listed, find(plain, "A/Text").props.TextTransparency, find(plain, "A/Text").props.TextColor3], [[], 0.7, "#FFFFFF"]);
});

test("the gradient runs over the letters as on the page", { skip }, async () => {
  const at = (props, t) => {
    const pairs = props.Color.colorseq;
    const k = Math.max(1, pairs.findIndex(([end]) => end >= t));
    const [[t0, from], [t1, to]] = [pairs[k - 1], pairs[k]];
    const green = (hex) => Number.parseInt(hex.slice(3, 5), 16);
    return green(from) + ((green(to) - green(from)) * (t - t0)) / (t1 - t0);
  };
  const box = "width:100px;height:60px;line-height:60px;background:linear-gradient(ANGLE,#f00,#ff0);-webkit-background-clip:text;color:transparent;";
  // Green goes from 0 to 255 over the element's 60 px, or its 100.
  for (const [angle, rotation, where] of [["180deg", 90, ([, y], t, h) => (y - 40 + t * h) / 60], ["0deg", -90, ([, y], t, h) => 1 - (y - 40 + (1 - t) * h) / 60], ["90deg", 0, ([x], t, h, w) => (x - 20 + t * w) / 100], ["270deg", 180, ([x], t, h, w) => 1 - (x - 20 + (1 - t) * w) / 100]]) {
    const s = await small(text("A", box.replace("ANGLE", angle)));
    const props = helper(find(s, "A/Text"), "UIGradient");
    const [x, y, w, h] = layout(s.trees[0], [750, 369]).get("A/Text");
    assert.deepEqual([s.listed, props.Rotation], [[], rotation]);
    for (const t of [0.05, 0.5, 0.95]) near([at(props, t)], [255 * where([x, y], t, h, w)], 3, `${angle} at ${t}`);
  }
  const slanted = await small(text("A", box.replace("ANGLE", "110deg")));
  assert.equal(helper(find(slanted, "A/Text"), "UIGradient").Rotation, 0);
  assert.match(whats(slanted, "A").join(), /110 degrees/);
  // A letter in an element of its own has the part of its parent's gradient that is behind it.
  const inner = await small(text("A", box.replace("ANGLE", "90deg")).replace("HI", 'H<b data-ui="B" style="font-weight:400">I</b>'));
  assert.ok(at(helper(find(inner, "B/Text"), "UIGradient"), 0.5) > at(helper(find(inner, "A/Text"), "UIGradient"), 0.5) + 10);
});

const STRIPE = '<i data-ui="Stripe" style="position:absolute;left:0;top:0;width:100%;height:10px;background:#fff"></i>';
/** A 200x40 bar with 12 px corners that cuts what is in it. */
const bar = (inside, style = "", tag = "") => small(`<div data-ui="Bar" ${tag} style="left:20px;top:10px;width:200px;height:40px;background:#333;border-radius:12px;overflow:hidden;${style}">${inside}</div>`);
const corner = (node) => helper(node, "UICorner")?.CornerRadius.udim;

test("rounded clipping is a CanvasGroup only where something reaches a corner", { skip }, async () => {
  const classes = (s) => all(find(s, "Bar")).map(({ node }) => node.class).filter((kind) => kind === "CanvasGroup").length;
  const cut = await bar(STRIPE);
  assert.deepEqual([find(cut, "Bar").class, corner(find(cut, "Bar")), parts(find(cut, "Bar")).map((kid) => kid.name), cut.listed], ["CanvasGroup", [0.3, 0], ["Stripe"], []]);
  // A label in the middle, also in a wrapper that draws nothing, or a fill with the same corners, never reaches one.
  const label = `<b style="position:absolute;left:80px;top:10px;font-weight:400;${FONT}">HI</b>`;
  for (const inside of [label, `<div style="position:absolute;inset:0">${label}</div>`, '<i style="position:absolute;inset:0;border-radius:12px;background:#0f0"></i>', '<i style="position:absolute;inset:0"></i>']) {
    const plain = await bar(inside);
    assert.deepEqual([find(plain, "Bar").class, find(plain, "Bar").props.ClipsDescendants, classes(plain), plain.listed], ["Frame", true, 0, []], inside);
  }
  // One that a script shows, one that is tilted, and a shadow reach it too.
  for (const inside of [STRIPE.replace("left:0", "visibility:hidden;left:0"), '<i style="position:absolute;left:-8px;top:15px;width:40px;height:10px;background:#0f0;transform:rotate(60deg)"></i>', '<i style="position:absolute;left:6px;top:6px;width:20px;height:9px;background:#0f0;box-shadow:0 0 0 6px #000"></i>']) {
    assert.equal(find(await bar(inside), "Bar").class, "CanvasGroup", inside);
  }

  // A button can't be a group, and what is in a border is cut inside it.
  const button = await bar(STRIPE, "", "data-button");
  const [inside] = parts(find(button, "Bar"));
  assert.deepEqual([find(button, "Bar").class, inside.name, inside.class, corner(inside), parts(inside).map((kid) => kid.name), button.listed], ["ImageButton", "Inside", "CanvasGroup", [0.3, 0], ["Stripe"], []]);
  const framed = await bar(STRIPE, "border:4px solid #f00");
  const [within] = parts(find(framed, "Bar"));
  assert.deepEqual([find(framed, "Bar").class, corner(find(framed, "Bar")), within.name, within.class, framed.listed], ["Frame", [0.3, 0], "Inside", "CanvasGroup", []]);
  const boxes = layout(framed.trees[0], [750, 369]);
  near(boxes.get(within.key), [24, 14, 192, 32], 0.01);
  near(corner(within), [8 / 32, 0], 0.0001);
  near(boxes.get("Stripe"), [24, 14, 192, 10], 0.01);

  // A pill's radius is half its height, whatever the page says.
  const pill = await bar(STRIPE, "border:4px solid #f00;border-radius:999px");
  near(corner(parts(find(pill, "Bar"))[0]), [0.5, 0], 0.0001);
});

test("a live fill in a pill cuts it round: a script makes it short, and its corners stick out", { skip }, async () => {
  const pill = async (fill, live = "data-live", style = "") => {
    const s = await bar(`<i data-ui="Fill" ${live} style="position:absolute;background:#0f0;border-radius:999px;${fill}"></i>`, `border-radius:999px;${style}`);
    assert.deepEqual([s.errors, whats(s, "Fill").filter((what) => !/it is full at/.test(what))], [[], []]);
    return find(s, "Bar").class;
  };
  const upright = "width:40px;height:200px";
  for (const fill of ["left:0;top:0;width:60%;height:100%", "right:0;top:0;width:60%;height:100%", "inset:2px"]) assert.deepEqual([await pill(fill), await pill(fill, "")], ["CanvasGroup", "Frame"], fill);
  assert.equal(await pill("left:0;bottom:0;width:100%;height:60%", "data-live", upright), "CanvasGroup");
  // Far enough inside, its corners don't reach the track's.
  assert.equal(await pill("inset:9px"), "Frame");
});

test("what reaches a corner on the desktop page alone cuts it round too", { skip }, async () => {
  const tab = (w, h, x) => `<div data-ui="Tab" style="left:20px;top:10px;width:${w}px;height:${h}px;background:#333;border-radius:${h * 0.3}px;overflow:hidden"><i data-ui="Mark" style="position:absolute;left:${x}px;top:0;width:20px;height:10px;background:#fff"></i></div>`;
  const classOf = async (x, wideX) => {
    const { out: s } = await convert(pageWith(tab(200, 40, x)), wideWith(tab(700, 60, wideX)));
    assert.deepEqual([s.errors, s.listed], [[], []]);
    return find(s, "Tab").class;
  };
  assert.deepEqual([await classOf(40, 0), await classOf(0, 40), await classOf(40, 40)], ["CanvasGroup", "CanvasGroup", "Frame"]);
});

test("rounded clipping with a fade, a tilt, a picture, or corners that aren't alike", { skip }, async () => {
  const badge = '<i data-ui="Badge" style="position:absolute;left:-9px;top:-9px;width:20px;height:20px;background:#0f0"></i>';
  const faded = await bar(STRIPE, "opacity:.5");
  assert.deepEqual([find(faded, "Bar").class, find(faded, "Bar").props.GroupTransparency, faded.listed], ["CanvasGroup", 0.5, []]);
  // Its own shadow isn't in the group, so that fades by itself.
  const shaded = await bar(STRIPE, "opacity:.5;box-shadow:0 5px 0 #000");
  assert.equal(helper(find(shaded, "Bar"), "UIShadow").Transparency, 0.5);
  // A CanvasGroup cuts while it is tilted, a Frame doesn't.
  assert.deepEqual(whats(await bar(badge, "transform:rotate(5deg)"), "Bar"), []);
  assert.match(whats(await bar(badge, "transform:rotate(5deg);border-radius:0"), "Bar").join(), /tilted/);
  // Its picture reaches past it, with its shadow.
  const drawn = await bar(STRIPE, "background:radial-gradient(#f00,#00f);box-shadow:0 5px 0 #000");
  const [art, inside] = parts(find(drawn, "Bar"));
  assert.deepEqual([find(drawn, "Bar").class, art.name, inside.name, inside.class, corner(inside), drawn.listed], ["Frame", "Art", "Inside", "CanvasGroup", [0.3, 0], []]);
  // A mirrored box has its round corners at the other end, where its first stripe is drawn too.
  const low = STRIPE.replace("top:0", "bottom:0");
  assert.match(whats(await bar(STRIPE, "border-radius:12px 12px 0 0;transform:scaleY(-1)"), "Bar").join(), /rounded corners/);
  assert.deepEqual(whats(await bar(low, "border-radius:12px 12px 0 0;transform:scaleY(-1)"), "Bar"), []);
  for (const style of ["border-radius:12px 12px 0 0", "border-top-width:9px;border-style:solid;border-color:red"]) assert.match(whats(await bar(STRIPE, style), "Bar").join(), /rounded corners/, style);
  assert.deepEqual(whats(await bar(`<b style="position:absolute;left:80px;top:10px;font-weight:400;${FONT}">HI</b>`, "border-radius:12px 12px 0 0"), "Bar"), []);
});

const ROWS = [0, 1, 2].map((k) => `<div data-ui="Row${k + 1}" style="height:100px;padding:10px;background:#${k}${k}f">${k === 2 ? `<b style="font-weight:400;${FONT}">LOW</b>` : ""}</div>`).join("");
const list = (style, inside = ROWS, height = 100) => `<div data-ui="List" style="left:30px;top:20px;width:200px;height:${height}px;background:#222;overflow-y:auto;${style}">${inside}</div>`;
/** What every list that scrolls has said of it. */
const NO_BAR = { what: "scrolls, and shows no bar", todo: "set ScrollBarThickness on its Scroll from the script" };

test("an area that scrolls is a ScrollingFrame", { skip }, async () => {
  for (const [style, kind] of [["", "Frame"], ["border-radius:12px", "CanvasGroup"]]) {
    const { phone: read, out: s } = await convert(pageWith(list(style)));
    const own = find(s, "List");
    const [scroll, ...more] = parts(own);
    assert.deepEqual([s.errors, s.listed, by(read, "List").scroll], [[], [{ element: "List", ...NO_BAR }], [null, 300]]);
    assert.deepEqual([own.class, own.props.BackgroundColor3, more.length, scroll.class, scroll.props.Size, scroll.props.BackgroundTransparency], [kind, "#222222", 0, "ScrollingFrame", { udim2: [1, 0, 1, 0] }, 1]);
    assert.deepEqual([scroll.props.CanvasSize, scroll.props.ScrollingDirection, scroll.props.ScrollBarThickness], [{ udim2: [0, 0, 3, 0] }, { enum: "Enum.ScrollingDirection.Y" }, 0]);
    assert.deepEqual([parts(scroll).map((kid) => kid.name), find(s, "Row2").props.Size], [["Row1", "Row2", "Row3"], { udim2: [1, 0, 0.333333, 0] }]);
    const boxes = layout(s.trees[0], [750, 369]);
    for (const [k, name] of ["Row1", "Row2", "Row3"].entries()) near(boxes.get(name), [30, 20 + 100 * k, 200, 100], 0.01, name);
    const low = read.nodes.find((node) => node.text === "LOW");
    near([boxes.get("Row3_B/Text")[1]], [low.rows[0].box[1]], 1.5);
  }
  // Nothing to scroll; a list that scrolls sideways, and one that does both ways.
  const short = await small(list("", '<div data-ui="Row1" style="height:40px;background:red"></div>'));
  assert.deepEqual([parts(find(short, "List")).map((kid) => kid.name), short.listed], [["Row1"], []]);
  const across = parts(find(await small(list("overflow:auto hidden", '<div style="width:500px;height:300px;background:red"></div>')), "List"))[0].props;
  assert.deepEqual([across.CanvasSize, across.ScrollingDirection], [{ udim2: [2.5, 0, 0, 0] }, { enum: "Enum.ScrollingDirection.X" }]);
  const both = parts(find(await small(list("overflow:auto", '<div style="width:500px;height:300px;background:red"></div>')), "List"))[0].props;
  assert.deepEqual([both.CanvasSize, both.ScrollingDirection], [{ udim2: [2.5, 0, 3, 0] }, { enum: "Enum.ScrollingDirection.XY" }]);
});

test("a ::before that only the phone page has, and an empty holder: advice that can be done", { skip }, async () => {
  const pill = (w) => `<div data-ui="Pill" style="left:200px;top:80px;width:${w}px;height:40px;background:#334"></div>`;
  const { out: s } = await convert(pageWith(pill(100), `[data-ui=Pill]::before{content:"";position:absolute;inset:4px;background:#fc0}`), wideWith(pill(300)));
  assert.deepEqual([s.errors, s.listed], [[], [{ element: "Pill_Before", what: "has no twin on the desktop page, so it stretches with what it is in", todo: "give the element the same ::before on the desktop page, or write it as an element with a data-ui name on both" }]]);
  const holder = await small(`<div data-ui="Card" style="left:200px;top:80px;width:100px;height:40px;background:#334"><div data-ui="Tray" data-live style="position:absolute;right:4px;bottom:4px;display:flex"></div></div>`);
  assert.deepEqual([holder.errors, holder.listed, find(holder, "Tray")], [[], [{ element: "Tray", what: "is empty and has no size, so it isn't built", todo: "give it a width and a height, or let the script make it" }], undefined]);
});

test("letters with a gradient have no more of a background than plain ones", { skip }, async () => {
  const word = (more) => `<div data-ui="Word" style="left:200px;top:80px;width:100px;height:40px;font:400 20px/40px Fredoka One;${more}">WIN</div>`;
  const { out: s } = await convert(pageWith(word("color:transparent;background:linear-gradient(#f00,#ff0);background-clip:text")), wideWith(word("color:#f00")));
  assert.deepEqual([s.errors, whats(s, "Word")], [[], [`${LOOKS} (text colour)`]]);
});

test("what looks different on the desktop page is listed, a line for each element", { skip }, async () => {
  const pill = (w, h, more, inside = "") => `<div data-ui="Pill" style="left:200px;top:80px;width:${w}px;height:${h}px;background:#334;${more}">${inside}</div>`;
  const said = async (here, there) => {
    const { out: s } = await convert(pageWith(here), wideWith(there));
    assert.deepEqual(s.errors, []);
    return s.listed.filter(({ what }) => what.startsWith(LOOKS));
  };
  const todo = "make both pages alike, or change it there from a script";
  assert.deepEqual(await said(pill(100, 40, "border-radius:4px;border:2px solid #000"), pill(200, 120, "background:#c22;border-radius:40px;border:2px solid #000")), [{ element: "Pill", what: `${LOOKS} (background, corners, border)`, todo }]);
  // In a block, whose text grows with it: 18 px in 24 is 27 in 36.
  const badge = (size, more = "") => pill(size, size, `text-align:center;font:400 18px/${size}px Fredoka One;color:#fff;${more}`, "6");
  assert.deepEqual(await said(badge(24), badge(36)), [{ element: "Pill", what: `${LOOKS} (text 18 px there and 27 px built)`, todo }]);
  assert.deepEqual((await said(badge(24), badge(36, "color:#fc0;font-size:27px"))).map(({ what }) => what), [`${LOOKS} (text colour)`]);
  // One at a time, on a pill that is a picture on both pages too.
  const kinds = async (here, there, w = 200) => (await said(pill(100, 40, here), pill(w, 80, there))).map(({ what }) => what.slice(LOOKS.length + 1));
  const base = "border-radius:8px;border:2px solid #000;";
  const twice = "border-radius:16px;border:4px solid #000;";
  for (const cut of ["", "clip-path:ellipse();", "background-image:radial-gradient(#f00,#00f);"]) {
    assert.deepEqual(await kinds(base + cut, twice + cut), [], cut);
    assert.deepEqual(await kinds(base + cut, `${twice}${cut}border-radius:30px`), ["(corners)"], cut);
    assert.deepEqual(await kinds(base + cut, `${twice}${cut}border-color:#fff`), ["(border)"], cut);
  }
  assert.deepEqual(await kinds(base, `${twice}background-color:#335`), ["(background)"]);
  assert.deepEqual(await kinds("background:linear-gradient(#f00,#00f)", "background:linear-gradient(#f00,#0f0)"), ["(background)"]);
  // What isn't seen is no difference: under a gradient, a clear one, corners of what draws nothing. Nor is a px.
  for (const [here, there] of [["background:linear-gradient(#f00,#00f) #111", "background:linear-gradient(#f00,#00f) #222"], ["background:#f000", "background:#0f00;border-radius:20px"], [base, "border-radius:16.8px;border:3.2px solid #000"], [base, `${twice}border-radius:999px`.replace("999", "16")]]) assert.deepEqual(await kinds(here, there), [], there);
  // A border at one side is as thick as on each page.
  assert.deepEqual(await kinds("border-bottom:4px solid #f00", "border-bottom:4px solid #f00", 400), []);
  // It is said of what is in a block too, of one in a picture, and not of one that a page hides.
  const dot = (colour, more = "") => `<i data-ui="Dot" style="position:absolute;left:10%;top:10%;width:20%;height:50%;background:${colour};${more}"></i>`;
  assert.deepEqual((await said(pill(100, 40, "", dot("#f00")), pill(200, 80, "", dot("#0f0")))).map(({ element }) => element), ["Dot"]);
  const spot = (colour) => pill(100, 40, "clip-path:ellipse()", dot(colour).replace(' data-ui="Dot"', ' class="dot"'));
  assert.deepEqual((await said(spot("#f00"), spot("#0f0"))).map(({ element, what }) => [element, what]), [["Pill_Dot", `${LOOKS} (background)`]]);
  assert.deepEqual(await said(pill(100, 40, "", dot("#f00")), pill(200, 80, "", dot("#0f0", "visibility:hidden"))), []);
});

test("a box that is upright on the phone page and wide on the desktop page is compared with what Studio draws there", { skip }, async () => {
  const kinds = async (here, there, inside = ["", ""]) => {
    const pill = ([w, h, more], k) => `<div data-ui="Pill" style="left:200px;top:80px;width:${w}px;height:${h}px;background:#334;${more}">${inside[k]}</div>`;
    const { out: s } = await convert(pageWith(pill(here, 0)), wideWith(pill(there, 1)));
    assert.deepEqual(s.errors, []);
    return whats(s, "Pill").filter((what) => what.startsWith(LOOKS)).map((what) => what.slice(LOOKS.length + 1));
  };
  // Corners and borders are a share of the shorter side, whichever that is.
  const rim = (radius, border) => `border-radius:${radius}px;border:${border}px solid #000`;
  assert.deepEqual(await kinds([200, 260, rim(20, 4)], [700, 400, rim(40, 8)]), []);
  assert.deepEqual(await kinds([100, 120, "border-radius:10px"], [200, 120, "border-radius:12px"]), []);
  assert.deepEqual(await kinds([100, 120, rim(10, 4)], [300, 120, rim(30, 12)]), ["(corners, border)"]);
  // A circle is built with round ends, and the page draws an oval.
  assert.deepEqual(await kinds([60, 60, "border-radius:50%"], [120, 90, "border-radius:50%"]), ["(corners)"]);
  // A picture is stretched, so its corners and borders are too: here 3 times as wide, and no higher.
  const drawn = "background:radial-gradient(#f00,#00f);";
  assert.deepEqual(await kinds([60, 60, `${drawn}border-radius:50%`], [120, 90, `${drawn}border-radius:50%`]), []);
  assert.deepEqual(await kinds([100, 120, drawn + rim(10, 4)], [300, 120, `${drawn}border:solid #000;border-width:4px 12px;border-radius:30px/10px`]), []);
  assert.deepEqual(await kinds([100, 120, drawn + rim(10, 4)], [300, 120, drawn + rim(30, 12)]), ["(corners, border)"]);
  // One that fades with what sticks out of it is in a box around both.
  const tail = (h) => `<i style="position:absolute;left:0;top:100%;width:100%;height:${h}px;background:#0f0"></i>`;
  assert.deepEqual(await kinds([100, 60, "opacity:.5;border-radius:10px"], [300, 120, "opacity:.5;border-radius:20px"], [tail(100), tail(200)]), []);
});

test("a box-shadow that is built in another size than the desktop page has it is part of what looks different there", { skip }, async () => {
  const card = (grow, look, name = "Card", x = 20) => `<div data-ui="${name}" style="left:${x * grow}px;top:${20 * grow}px;width:${100 * grow}px;height:${60 * grow}px;background:#334;${look}"></div>`;
  const said = async (here, there, more = "") => {
    const { out: s } = await convert(pageWith(card(1, here + more)), wideWith(card(2, there + more)));
    assert.deepEqual(s.errors, []);
    return s.listed.map(({ what }) => what);
  };
  // It grows with its box: 3 px of a ring are 6 in a box twice as large.
  assert.deepEqual(await said("box-shadow:0 0 0 3px #fc0", "box-shadow:0 0 0 6px #fc0"), []);
  assert.deepEqual(await said("box-shadow:0 0 0 3px #fc0", "box-shadow:0 0 0 4.6px #fc0"), []);
  assert.deepEqual(await said("box-shadow:0 0 0 3px #fc0", "box-shadow:0 0 0 3px #fc0"), [`${LOOKS} (shadow spread 3 px there and 6 px built)`]);
  assert.deepEqual(await said("box-shadow:0 4px 0 #000", "box-shadow:0 3px 0 #000"), [`${LOOKS} (shadow offset 3 px there and 8 px built)`]);
  assert.deepEqual(await said("box-shadow:0 4px 5px #000", "box-shadow:0 8px 20px #000"), [`${LOOKS} (shadow blur 20 px there and 10 px built)`]);
  // One that a page lacks has no size there; one that is clear isn't seen.
  assert.deepEqual(await said("box-shadow:0 0 0 3px #fc0", ""), [`${LOOKS} (shadow spread 0 px there and 6 px built)`]);
  assert.deepEqual(await said("box-shadow:0 0 0 3px #fc00", ""), []);
  // The second one, an inner one, and one in a picture.
  assert.deepEqual(await said("box-shadow:0 0 0 3px #fc0,0 5px 0 5px #000", "box-shadow:0 0 0 6px #fc0,0 10px 0 5px #000"), [`${LOOKS} (shadow spread 5 px there and 10 px built)`]);
  assert.deepEqual(await said("box-shadow:inset 0 4px 0 #000", "box-shadow:inset 0 4px 0 #000"), [`${LOOKS} (shadow offset 4 px there and 8 px built)`]);
  assert.deepEqual(await said("box-shadow:0 0 0 3px #fc0", "box-shadow:0 0 0 3px #fc0", ";clip-path:none;background:radial-gradient(#f00,#00f)"), [`${LOOKS} (shadow spread 3 px there and 6 px built)`]);
  // Many are one line with the largest difference, and what else differs is named before it.
  const [line, ...more] = (await convert(pageWith(card(1, "box-shadow:0 0 0 3px #fc0") + card(1, "box-shadow:0 5px 0 #000", "Other", 200)), wideWith(card(2, "box-shadow:0 0 0 3px #fc0") + card(2, "box-shadow:0 2px 0 #000", "Other", 200)))).out.listed;
  assert.deepEqual([line.what, line.elements, more], [`${LOOKS} (shadow, by up to 8 px)`, [`Card: ${LOOKS} (shadow spread 3 px there and 6 px built)`, `Other: ${LOOKS} (shadow offset 2 px there and 10 px built)`], []]);
  assert.deepEqual(await said("border:2px solid #000;box-shadow:0 0 0 3px #fc0", "border:4px solid #fff;box-shadow:0 0 0 3px #fc0"), [`${LOOKS} (border, shadow spread 3 px there and 6 px built)`]);
});

test("what the player sees first comes first, and alike lines are one that has the worst of them", { skip }, async () => {
  const chip = (name, y, size, look, more = "") => `<div data-ui="${name}" style="left:200px;top:${y}px;width:${size * 6}px;height:${size * 2}px;font:400 ${size}px/${size * 2}px Fredoka One;${look}">${more}250</div>`;
  const live = (name, x) => `<div data-ui="${name}" data-live style="left:${x}px;top:300px;padding:0 9px;background:#234;font:400 14px/24px Fredoka One">40 coins</div>`;
  const masked = '<div data-ui="Veil" style="left:20px;top:200px;width:60px;height:40px;background:#a00;overflow:auto;mask-image:linear-gradient(#000,#0000)"><b data-ui="In" style="display:block;height:20px;background:#fff"></b></div>';
  const { out: s } = await convert(
    pageWith(live("Coins", 20) + live("Gems", 420) + chip("A", 60, 20, "background:#a00") + chip("B", 110, 20, "background:#a00") + masked),
    wideWith(live("Coins", 20) + live("Gems", 420) + chip("A", 60, 14, "background:#a00") + chip("B", 110, 12, "background:#a00") + masked + chip("New", 400, 20, "background:#0a0")));
  assert.deepEqual(s.errors, []);
  const kinds = s.listed.map(({ element, what }) => [element, what.replace(/[\d.]+ px/g, "N px")]);
  assert.deepEqual(kinds.map(([element]) => element), ["New", "A, B", "A, B", "Veil", "Coins, Gems"], JSON.stringify(kinds));
  const [, sizes, small, , wide] = s.listed;
  assert.equal(sizes.what, "looks different on the desktop page (text, by up to 5 px)");
  assert.deepEqual(sizes.elements, ["A: looks different on the desktop page (text 14 px there and 17 px built)", "B: looks different on the desktop page (text 12 px there and 17 px built)"]);
  // No block gets that much smaller than on the phone page.
  assert.match(small.what, /^is built in another size/);
  assert.match(wide.what, /^is as wide as its text now, [\d.]+ px, and doesn't follow it$/);
  assert.equal(wide.elements, undefined);
});

test("notes are after all that looks different", { skip }, async () => {
  const at = (x, y, w, h, look) => `left:${x}px;top:${y}px;width:${w}px;height:${h}px;${look}`;
  const page = (grow, border, colour, word) => `<div data-ui="Holder" style="${at(10, 10, 0, 0, "")}"></div><div data-ui="Later" style="${at(20, 10, 40, 10, "display:none")}"></div>
    <div data-ui="List" style="${at(10, 40, 100, 60, "overflow:auto;scrollbar-width:thin;scrollbar-color:#a00 #222")}"><div data-ui="Row" style="height:90px;background:#a00"></div></div>
    <div data-ui="Wide" style="${at(130, 40, 90, 20, "font:400 16px/20px Fredoka One;letter-spacing:2px")}">WIDE</div>
    <div data-ui="Rings" style="${at(2, 200, 700 * grow, 90 * grow, `background:repeating-radial-gradient(#fe9 0 ${3 * grow}px,#da5 ${3 * grow}px ${6 * grow}px);clip-path:polygon(0 5px,5px 5px,5px 0,100% 0,100% 100%,0 100%)`)}"></div>
    <div data-ui="Chip" style="${at(250, 40, 80, 30, `background:${colour}`)}"></div>
    <div data-ui="Word" style="${at(350, 40, 80, 20, "font:400 16px/20px Fredoka One")}">${word}</div>
    <i data-ui="Eye" style="${at(450, 40, 24, 24, `border:${border}px solid #000`)}"></i>`;
  const { out: s } = await convert(pageWith(page(1, 5, "#a00", "OLD")), wideWith(`${page(1.6, 3, "#0a0", "NEW")}<div data-ui="More" style="${at(900, 40, 40, 40, "background:#00a")}"></div>`));
  assert.deepEqual(s.errors, []);
  assert.deepEqual(s.listed.map(({ element }) => element), ["More", "Eye", "Word", "Chip", "Holder", "Later", "List", "Wide", "Rings"], JSON.stringify(s.listed.map(({ element, what }) => [element, what])));
});

test("of what looks different, every kind is named before a line that has nothing new", { skip }, async () => {
  const pill = (name, x, grow, look) => `<div data-ui="${name}" style="left:${x * grow}px;top:${20 * grow}px;width:${60 * grow}px;height:${40 * grow}px;background:#334;${look}"></div>`;
  const looks = [
    ["Border", "border:2px solid #000", "border:4px solid #fff"], ["Two", "border:2px solid #000;border-radius:4px", "border:4px solid #fff;border-radius:20px"],
    ["Corners", "border-radius:4px", "border-radius:20px"], ["Fill", "border-radius:4px", "border-radius:20px;background:#0a0"],
  ];
  const page = (grow, side) => looks.map(([name, ...look], k) => pill(name, 20 + 100 * k, grow, look[side])).join("");
  const { out: s } = await convert(pageWith(page(1, 0)), wideWith(page(2, 1)));
  assert.deepEqual([s.errors, s.listed.map(({ element }) => element)], [[], ["Border", "Corners", "Fill", "Two"]]);
  // A small part whose border differs keeps that line, and what its shadow is has another.
  const eye = (border, shadow) => `<i data-ui="Eye" style="left:20px;top:20px;width:24px;height:24px;border:${border}px solid #000;box-shadow:0 ${shadow}px 0 #000"></i>`;
  const said = (await convert(pageWith(eye(5, 4)), wideWith(eye(3, 1)))).out.listed.map(({ what }) => what);
  assert.deepEqual(said, ["looks different to the player on the desktop page: its border is 3 px there and 5 px built, on 24 px", `${LOOKS} (shadow offset 1 px there and 4 px built)`]);
});

test("patterns of another size or shape are one line, with the largest factor and each one's own", { skip }, async () => {
  const bar = (name, y, w, h, look) => `<div data-ui="${name}" style="left:20px;top:${y}px;width:${w}px;height:${h}px;${look}"></div>`;
  const cut = `clip-path:ellipse();background:${STRIPES}`;
  const two = `<style>[data-ui=Double]{background:repeating-linear-gradient(120deg,#fff3 0 10px,#0000 10px 20px),${DOTS} 1px 1px/20px 20px}</style>`;
  const page = (a, b, c) => bar("Larger", 20, 100 * a, 40 * a, cut) + bar("Longer", 120, 100 * b, 40, cut) + bar("Double", 200, 100 * c, 60 * c, "") + two;
  const { out: s } = await convert(pageWith(page(1, 1, 1)), wideWith(page(1.7, 2.5, 1.3)));
  const [line, ...more] = s.listed;
  assert.deepEqual([s.errors, line.element, line.what], [[], "Larger, Longer, Double", "its pattern is drawn in another size or shape than on the desktop page, by up to 2.5x"]);
  assert.equal(line.todo, "draw each pattern the same share of its element on both pages");
  // Each one's own remark has what to do about it.
  assert.equal(line.elements[0], "Larger: its pattern is drawn 1.7x larger than on the desktop page: draw the pattern the same share of the element on both pages, or in an element of its own with nothing else to cut");
  assert.match(line.elements[1], /^Longer: its pattern is stretched, 2\.5x as wide and 1x as high as on the desktop page: /);
  assert.match(line.elements[2], /^Double: its pattern is drawn 1\.3x larger than on the desktop page: 2 layers of its background repeat, .*: put each /);
  assert.deepEqual(more, []);
});

test("the same difference on many elements is one line, with their number and the first names", { skip }, async () => {
  const row = (count, colour) => Array.from({ length: count }, (_, k) => `<div data-ui="Peg${k + 1}" style="left:${200 + 40 * k}px;top:80px;width:30px;height:30px;background:${colour}"></div>`).join("");
  for (const [count, names] of [[3, "Peg1, Peg2, Peg3"], [9, "Peg1, Peg2, Peg3 and 6 more, 9 in all"]]) {
    const { out: s } = await convert(pageWith(row(count, "#f00")), wideWith(row(count, "#0f0")));
    assert.deepEqual([s.errors, s.listed.map(({ element }) => element)], [[], [names]]);
    assert.deepEqual(s.listed[0].elements, count > 3 ? Array.from({ length: count }, (_, k) => `Peg${k + 1}`) : undefined);
  }
});

test("a scrollbar that the page styles is listed with what to set", { skip }, async () => {
  const said = async (css, style = "", inside = ROWS) => {
    const s = (await convert(pageWith(list(style, inside), css.replaceAll("LIST", "[data-ui=List]")))).out;
    assert.deepEqual(s.errors, []);
    return s.listed.map(({ element, what, todo }) => (element === "List" && what === "its scrollbar isn't built" ? todo : what));
  };
  const both = "set ScrollBarThickness to 6 and ScrollBarImageColor3 to #FFCC00 on its Scroll from the script";
  assert.deepEqual(await said("LIST::-webkit-scrollbar{width:6px}LIST::-webkit-scrollbar-thumb{background:#fc0}"), [both]);
  assert.deepEqual(await said("LIST::-webkit-scrollbar{height:6px}LIST::-webkit-scrollbar-thumb{background:#fc0}", "overflow:auto hidden", '<div style="width:500px;height:90px"></div>'), [both]);
  assert.deepEqual(await said("LIST{scrollbar-width:thin;scrollbar-color:#fc0 #000}"), ["set ScrollBarImageColor3 to #FFCC00 and a ScrollBarThickness on its Scroll from the script"]);
  assert.deepEqual(await said("LIST::-webkit-scrollbar{width:6px}LIST::-webkit-scrollbar-thumb{background:linear-gradient(red,blue)}"), ["set ScrollBarThickness to 6 and ScrollBarImageColor3 on its Scroll from the script"]);
  // See-through, and one that only a shadow draws.
  assert.deepEqual(await said("LIST::-webkit-scrollbar{width:6px}LIST::-webkit-scrollbar-thumb{background:rgba(255,255,255,.3)}"), ["set ScrollBarThickness to 6, ScrollBarImageColor3 to #FFFFFF and ScrollBarImageTransparency to 0.7 on its Scroll from the script"]);
  assert.deepEqual(await said("LIST{scrollbar-color:rgba(255,255,255,.3) #000}"), ["set ScrollBarImageColor3 to #FFFFFF, ScrollBarImageTransparency to 0.7 and a ScrollBarThickness on its Scroll from the script"]);
  assert.deepEqual(await said("LIST::-webkit-scrollbar{width:6px}LIST::-webkit-scrollbar-thumb{box-shadow:inset 0 0 0 9px #fff}"), ["set ScrollBarThickness to 6 and ScrollBarImageColor3 on its Scroll from the script"]);
  // One that nobody sees, on the page or in Roblox: its players have to be shown that it scrolls.
  for (const css of ["LIST{scrollbar-color:transparent transparent}", "LIST{scrollbar-width:thin;scrollbar-color:#f000 #0000}", "LIST::-webkit-scrollbar{width:6px}", "LIST::-webkit-scrollbar{width:6px}LIST::-webkit-scrollbar-thumb{background:transparent}"]) assert.deepEqual(await said(css), [NO_BAR.what], css);
  // Chrome's own, one that the page hides, and one with nothing to scroll.
  for (const css of ["", "LIST::-webkit-scrollbar{display:none}", "LIST::-webkit-scrollbar{width:0}", "LIST{scrollbar-width:none}"]) assert.deepEqual(await said(css), [NO_BAR.what], css);
  assert.deepEqual(await said("LIST::-webkit-scrollbar{width:6px}", "", '<div style="height:40px"></div>'), []);
});

test("a list that needs a picture still scrolls: the picture is its own shape alone", { skip }, async () => {
  const rows = '<div style="height:80px;margin:0 20px;background:#0a0"></div>'.repeat(4);
  const look = "width:100px;background:radial-gradient(#f00,#00f)";
  const s = await small(list(look, rows));
  const [art, scroll, ...more] = parts(find(s, "List"));
  assert.deepEqual([s.errors, s.listed, more.length, art.name, scroll.class, scroll.props.CanvasSize, parts(scroll).length], [[], [{ element: "List", ...NO_BAR }], 0, "Art", "ScrollingFrame", { udim2: [0, 0, 3.2, 0] }, 4]);
  const boxes = layout(s.trees[0], [750, 369]);
  parts(scroll).forEach((row, k) => near(boxes.get(row.key), [50, 20 + 80 * k, 60, 80], 0.01, row.key));
  // One inside a part that needs a picture scrolls too.
  const held = await small(`<div data-ui="Panel" style="left:30px;top:20px;width:140px;height:140px;background:radial-gradient(#f00,#00f)"><div style="margin:20px;width:100px;height:100px;overflow-y:auto">${rows}</div></div>`);
  assert.deepEqual([held.listed, all(held.trees[0]).filter(({ node }) => node.class === "ScrollingFrame").map(({ node }) => parts(node).length)], [[{ element: "Panel_Div", ...NO_BAR }], [4]]);
  // With nothing to scroll it is one picture, as before.
  assert.deepEqual(parts(find(await small(list(look, rows, 330)), "List")).map((kid) => kid.name), ["Art"]);
  // What scrolls is only a ::before, which is in the picture.
  const tall = (await convert(pageWith(list(look, ""), '[data-ui=List]::before{content:"";display:block;height:300px;background:#0a0}'))).out;
  assert.match(whats(tall, "List").join(), /below the fold/);
});

test("whether a list scrolls is decided once, for each way", { skip }, async () => {
  // 2 px too long, and drawn at less than half its size.
  const scaled = await small(`<div data-ui="Small" style="left:0;top:0;transform:scale(.4);transform-origin:0 0">${list("position:relative;left:0;top:0", '<div style="height:102px;background:red"></div>')}</div>`);
  assert.deepEqual([scaled.errors, find(scaled, "List/Scroll").props.ScrollingDirection, find(scaled, "List/Scroll").props.CanvasSize], [[], { enum: "Enum.ScrollingDirection.Y" }, { udim2: [0, 0, 1.02, 0] }]);
  // One px too long is Chrome's rounding, at any scale.
  const large = await small(`<div data-ui="Large" style="left:0;top:0;transform:scale(3);transform-origin:0 0">${list("position:relative;left:0;top:0;overflow-x:auto", '<div style="width:201px;height:150px;background:red"></div>')}</div>`);
  assert.deepEqual([large.errors, find(large, "List/Scroll").props.ScrollingDirection], [[], { enum: "Enum.ScrollingDirection.Y" }]);
});

test("a ::before that stays still in a list with a picture is listed", { skip }, async () => {
  const look = "background:radial-gradient(#f00,#00f);";
  const before = async (css, style = look) => {
    const s = (await convert(pageWith(list(style), `[data-ui=List]::before{content:"";background:#0a0;${css}}`))).out;
    assert.deepEqual(s.errors, []);
    return s.listed.filter(({ what }) => /still/.test(what)).map(({ element, what }) => [element, what]);
  };
  const said = [["List_Before", "stays still in Roblox while the list scrolls: it is in the list's picture"]];
  assert.deepEqual([await before("display:block;height:20px"), await before("position:absolute;left:0;top:0;width:9px;height:9px")], [said, said]);
  // On the page it stays too, or it is built in the list.
  assert.deepEqual([await before("display:block;height:20px;position:sticky;top:0"), await before("display:block;height:20px", "")], [[], []]);
});

test("a list that opens at its end is listed", { skip }, async () => {
  const s = await small(list("display:flex;flex-direction:column-reverse", ROWS.replaceAll("height:100px", "height:100px;flex:none")));
  assert.deepEqual([s.errors, s.listed], [[], [{ element: "List", what: "opens at its end on the page, and at its start in Roblox", todo: "set CanvasPosition of its Scroll from a script" }, { element: "List", ...NO_BAR }]]);
  // With nothing to scroll there is no end.
  assert.deepEqual((await small(list("display:flex;flex-direction:column-reverse", '<div data-ui="Row1" style="height:40px;flex:none;background:red"></div>'))).listed, []);
});

test("a part that CSS doesn't cut, for its box isn't positioned, is listed", { skip }, async () => {
  const out = (left, more = "") => `<i data-ui="Out" style="position:absolute;left:${left}px;top:4px;width:40px;height:20px;background:#0f0;${more}"></i>`;
  const said = async (style, inside) => {
    const s = await small(`<div data-ui="Wrap" style="left:20px;top:10px;width:300px;height:100px"><div data-ui="Box" style="width:100px;height:40px;background:#333;${style}">${inside}</div></div>`);
    assert.deepEqual(s.errors, []);
    return s.listed;
  };
  const cut = [{ element: "Out", what: "isn't cut by Box on the page, and is in Roblox", todo: "put position: relative on Box, or move it out of Box" }];
  assert.deepEqual(await said("overflow:hidden", out(80)), cut);
  assert.deepEqual(await said("overflow:hidden", `<div>${out(80)}</div>`), cut);
  // Inside it, or placed in it or in a part of it.
  assert.deepEqual([await said("overflow:hidden", out(40)), await said("", out(80))], [[], []]);
  for (const holds of ["position:relative", "transform:translateX(0)", "contain:paint", "will-change:transform", "filter:brightness(1)"]) assert.deepEqual((await said(`overflow:hidden;${holds}`, out(80))).filter(({ element }) => element === "Out"), [], holds);
  assert.deepEqual(await said("overflow:hidden", `<div style="position:relative">${out(80)}</div>`), []);
  // A list doesn't scroll it either.
  assert.deepEqual((await said("overflow-y:auto", `<div style="height:90px"></div>${out(40)}`)).map(({ what }) => what), ["isn't scrolled by Box on the page, and is in Roblox", NO_BAR.what]);
});

test("a drop-shadow on what scrolls, or holds what does, falls from each part", { skip }, async () => {
  const icons = '<svg width="20" height="20" style="display:block;margin-bottom:60px"><path d="M0 0H20V20H0z"/></svg>'.repeat(2);
  const scroller = (style, inside) => `<div style="width:100px;height:60px;${style}">${inside}</div>`;
  const arts = async (html) => {
    const s = await small(html);
    assert.deepEqual(s.errors, []);
    const boxes = layout(s.trees[0], [750, 369]);
    return all(s.trees[0]).filter(({ node }) => node.name === "Art").map(({ node }) => Math.round(boxes.get(node.key)[3]));
  };
  assert.deepEqual(await arts(scroller(`overflow-y:auto;${DROP}`, icons).replace("<div", '<div data-ui="List"')), [25, 25]);
  assert.deepEqual(await arts(`<div data-ui="Wrap" style="${DROP}">${scroller("overflow-y:auto", icons)}</div>`), [25, 25]);
  // With nothing to scroll they are one picture, as before.
  assert.equal((await arts(`<div data-ui="Wrap" style="${DROP}">${icons}</div>`)).length, 1);
});

test("a list that a script has scrolled is read from its start", { skip }, async () => {
  const file = pageWith(`${list("")}<script>document.querySelector("[data-ui=List]").scrollTop = 150</script>`);
  const boxes = layout((await convert(file)).out.trees[0], [750, 369]);
  near(boxes.get("Row1"), [30, 20, 200, 100], 0.01);
});

test("a list with a border scrolls inside it", { skip }, async () => {
  for (const [radius, kind, small8] of [[12, "CanvasGroup", [8 / 92, 0]], [0, "Frame", undefined]]) {
    const { phone: read, out: s } = await convert(pageWith(list(`border:4px solid #f00;border-radius:${radius}px`)));
    const own = find(s, "List");
    const [inside, ...more] = parts(own);
    const [scroll] = parts(inside);
    assert.deepEqual([s.errors, s.listed, by(read, "List").scroll], [[], [{ element: "List", ...NO_BAR }], [null, 300]]);
    assert.deepEqual([own.class, helper(own, "UIStroke").Color, more.length, inside.name, inside.class, scroll.class], ["Frame", "#FF0000", 0, "Inside", kind, "ScrollingFrame"]);
    if (small8) near(corner(inside), small8, 0.0001);
    else assert.equal(corner(inside), undefined);
    assert.deepEqual(scroll.props.CanvasSize, { udim2: [0, 0, 3.26087, 0] });
    const boxes = layout(s.trees[0], [750, 369]);
    near(boxes.get(inside.key), [34, 24, 192, 92], 0.01);
    near(boxes.get("Row1"), [34, 24, 192, 100], 0.01);
    near(boxes.get("Row3"), [34, 224, 192, 100], 0.01);
  }
});

test("a list that is longer on the desktop page scrolls as far as each page does", { skip }, async () => {
  const { phone: one, desktop: two, out: s } = await convert(pageWith(list("border:4px solid #f00")), wideWith(list("border:4px solid #f00;width:300px", ROWS, 228)));
  assert.deepEqual([s.errors, whats(s, "List")], [[], [`${LOOKS} (border)`, NO_BAR.what]]);
  for (const read of [one, two]) {
    const boxes = layout(s.trees[0], read.screen.slice(2));
    for (const name of ["List", "Row1", "Row2", "Row3"]) near(boxes.get(name), by(read, name).box, 1.5, `${read.kind} ${name}`);
  }
});

test("a label says where its letters are on the page", { skip }, async () => {
  for (const [align, before] of [["left", 0], ["center", 0.5], ["right", 1]]) {
    const read = await alone(`<div data-ui="T" style="left:100px;top:50px;width:200px;text-align:${align};${FONT}">HELLO<br>YOU</div>`);
    const boxes = layout(read.trees[0], [750, 369]);
    by(read.phone, "T").rows.forEach(({ box: [x, y, w, h] }, k) => {
      const key = `T/Text_${k + 1}`;
      const [left, top, width, height] = boxes.get(key);
      const { letters } = find(read, key);
      assert.ok(width > w + 2);
      near([left + before * (width - letters.width * height), top + letters.top * height, letters.width * height, letters.height * height], [x, y + h / 4, w, h / 2], 0.1, `${align} ${key}`);
    });
  }
});

test("a data-live fill grows from the side it starts at", { skip }, async () => {
  const track = (fill, size = "width:200px;height:20px") => `<div data-ui="Track" style="left:20px;top:10px;${size};background:#333"><i data-ui="Fill" data-live style="position:absolute;background:#0f0;${fill}"></i></div>`;
  const placeOf = async (html) => {
    const { phone: read, out: s } = await convert(pageWith(html));
    assert.deepEqual([s.errors, whats(s, "Fill").filter((what) => !/it is full at/.test(what))], [[], []]);
    near(layout(s.trees[0], [750, 369]).get("Fill"), by(read, "Fill").box, 0.01, html);
    const { AnchorPoint, Position } = find(s, "Fill").props;
    return [AnchorPoint.v2, Position.udim2];
  };
  assert.deepEqual(await placeOf(track("left:0;top:0;width:60%;height:100%")), [[0, 0.5], [0, 0, 0.5, 0]]);
  assert.deepEqual(await placeOf(track("right:0;top:0;width:60%;height:100%")), [[1, 0.5], [1, 0, 0.5, 0]]);
  assert.deepEqual(await placeOf(track("left:20px;top:0;width:60%;height:100%")), [[0, 0.5], [0.1, 0, 0.5, 0]]);
  assert.deepEqual(await placeOf(track("right:20px;top:4px;width:60%;height:12px")), [[1, 0.5], [0.9, 0, 0.5, 0]]);
  // A full bar, level and upright: it shrinks to the left, and to the bottom.
  assert.deepEqual((await placeOf(track("inset:0")))[0], [0, 0.5]);
  const tall = "width:20px;height:200px";
  assert.deepEqual((await placeOf(track("inset:0", tall)))[0], [0.5, 1]);
  assert.deepEqual(await placeOf(track("left:0;bottom:0;width:100%;height:60%", tall)), [[0.5, 1], [0.5, 0, 1, 0]]);
  assert.deepEqual(await placeOf(track("left:0;top:0;width:100%;height:60%", tall)), [[0.5, 0], [0.5, 0, 0, 0]]);
  assert.deepEqual(await placeOf(track("left:3px;bottom:10px;width:14px;height:60%", tall)), [[0.5, 1], [0.5, 0, 0.95, 0]]);
  // CSS lays the fill out inside the track's border: a square slot that empties from the top, a portrait one from the right.
  const slot = "width:60px;height:60px;border:3px solid #fff";
  const portrait = "width:60px;height:80px;border:3px solid #fff";
  const start = async (...args) => (await placeOf(track(...args)))[0];
  assert.deepEqual(await start("left:0;bottom:0;width:100%;height:40%", slot), [0.5, 1]);
  assert.deepEqual(await start("left:0;top:0;width:100%;height:40%", slot), [0.5, 0]);
  assert.deepEqual(await start("left:0;top:0;width:40%;height:100%", slot), [0, 0.5]);
  assert.deepEqual(await start("left:0;top:0;width:40%;height:100%", portrait), [0, 0.5]);
  assert.deepEqual(await start("right:0;top:0;width:40%;height:100%", portrait), [1, 0.5]);
  assert.deepEqual(await start("inset:0", portrait), [0.5, 1]);
  // The same with a gap around it, from the track's padding or its own inset. A thin bar's gap, uneven or not, doesn't turn it.
  assert.deepEqual(await start("position:relative;display:block;width:100%;height:40%", `${slot};padding:4px`), [0.5, 0]);
  assert.deepEqual(await start("left:4px;right:4px;bottom:4px;height:40%", slot), [0.5, 1]);
  assert.deepEqual(await start("left:4px;top:4px;bottom:4px;width:40%", portrait), [0, 0.5]);
  assert.deepEqual(await start("left:4px;top:4px;width:77%;height:12px"), [0, 0.5]);
  assert.deepEqual(await start("inset:3px 3px 6px"), [0, 0.5]);
  assert.deepEqual(await start("inset:2px 2px 8px", "width:200px;height:24px"), [0, 0.5]);
  assert.deepEqual(await start("inset:2px 8px 2px 2px", "width:24px;height:200px"), [0.5, 1]);
  // In a bar that changes shape between the pages too, and nothing holds the fill to one shape.
  const wide = await convert(pageWith(track("left:0;top:0;width:60%;height:100%")), wideWith(track("left:0;top:0;width:60%;height:100%", "width:900px;height:31px")));
  for (const s of [wide.phone, wide.desktop]) near(layout(wide.out.trees[0], s.screen.slice(2)).get("Fill"), by(s, "Fill").box, 1.5, s.kind);
  assert.deepEqual([find(wide.out, "Fill").props.AnchorPoint.v2[0], helper(find(wide.out, "Fill"), "UIAspectRatioConstraint")], [0, undefined]);
});

test("a live fill is full at Scale 1 in a track with a border, and what full is in one with a gap is listed", { skip }, async () => {
  const track = (w, h, fill, style = "border:4px solid #fff") => `<div data-ui="Track" style="left:200px;top:80px;width:${w}px;height:${h}px;background:#333;${style}"><i data-ui="Fill" data-live style="position:absolute;background:#0f0;${fill}"></i></div>`;
  /** Where the fill is on a screen when a script sets this Size. */
  const sized = (s, [xs, xo, ys, yo], screen) => {
    const tree = structuredClone(s.trees[0]);
    find({ trees: [tree] }, "Fill").props.Size = { udim2: [xs, xo, ys, yo] };
    return studioLayout(tree, screen).get("Fill").box;
  };
  for (const fill of ["left:0;top:0;width:40%;height:100%", "right:0;top:0;width:40%;height:100%", "inset:0"]) {
    const { phone: one, desktop: two, out: s } = await convert(pageWith(track(250, 22, fill)), wideWith(track(600, 30, fill)));
    assert.deepEqual([s.errors, whats(s, "Fill"), parts(find(s, "Track")).map((kid) => [kid.name, kid.props.ClipsDescendants])], [[], [], [["Inside", undefined]]], fill);
    for (const read of [one, two]) {
      const [[x, y, w, h], size] = [by(read, "Track").box, read.screen.slice(2)];
      near(studioLayout(s.trees[0], size).get("Fill").box, by(read, "Fill").box, 0.6, `${fill} ${read.kind}`);
      near(sized(s, [1, 0, 1, 0], size), [x + 4, y + 4, w - 8, h - 8], 0.6, `${fill} full ${read.kind}`);
    }
  }
  // Two over each other, as health and what was just lost of it.
  const health = `<div data-ui="Track" style="left:200px;top:80px;width:250px;height:22px;background:#333;border:4px solid #fff"><i data-ui="Lost" data-live style="position:absolute;left:0;top:0;width:60%;height:100%;background:#fff"></i><i data-ui="Fill" data-live style="position:absolute;left:0;top:0;width:40%;height:100%;background:#0f0"></i></div>`;
  assert.deepEqual(parts(find(await small(health), "Track")).map(({ name, children }) => [name, children.map((kid) => kid.name)]), [["Inside", ["Lost", "Fill"]]]);
  // With no border it needs no frame of its own, nor does what isn't a fill.
  assert.deepEqual([parts(find(await small(track(250, 22, "left:0;top:0;width:40%;height:100%", "")), "Track"))[0].name, parts(find(await small(track(250, 22, "inset:0").replace("data-live", "")), "Track"))[0].name], ["Fill", "Fill"]);
  // A gap at its start is there at its end too.
  const gap = await small(track(250, 22, "left:3px;top:3px;bottom:3px;width:40%"));
  assert.deepEqual([gap.errors, gap.listed], [[], [{ element: "Fill", what: "if a script sizes it, it is full at Size X 0.975, not at 1", todo: "size it up to that from the script" }]]);
  assert.deepEqual(whats(await small(track(200, 20, "left:20px;top:0;height:100%;width:40%", "")), "Fill"), ["if a script sizes it, it is full at Size X 0.9, not at 1"]);
  // Marks in a row and a picture on a card are live too, and no bar's fill.
  const mark = (name, x, y = 6) => `<i data-ui="${name}" data-live style="position:absolute;left:${x}px;top:${y}px;width:30px;height:30px;background:#0f0"></i>`;
  const card = (w, h, inside) => small(`<div data-ui="Card" style="left:200px;top:80px;width:${w}px;height:${h}px;background:#333;border:4px solid #fff">${inside}</div>`);
  for (const s of [await card(250, 50, mark("One", 6) + mark("Two", 42)), await card(130, 120, mark("One", 46, 20))]) assert.deepEqual(s.listed, []);
  near(sized(gap, [0.975, 0, 1, 0], [750, 369]).filter((_, k) => k % 2 === 0), [207, 236], 0.5);
  const upright = await small(track(30, 100, "left:2px;right:2px;bottom:2px;height:40%", ""));
  assert.deepEqual(whats(upright, "Fill"), ["if a script sizes it, it is full at Size Y 0.96, not at 1"]);
  // The same gap in a longer track is less of it.
  const inset = "left:3px;top:3px;bottom:3px;width:40%";
  const { out: both } = await convert(pageWith(track(250, 22, inset)), wideWith(track(600, 30, inset)));
  const [said] = whats(both, "Fill");
  const [, scale, offset] = /^if a script sizes it, it is full at Size X ([\d.]+) and (-?\d+) px, not at 1$/.exec(said).map(Number);
  for (const [size, w] of [[[750, 369], 236], [[1280, 720], 586]]) near([sized(both, [scale, offset, 1, 0], size)[2]], [w], 1, said);
});

test("a live fill of any shape is full at Scale 1 in a track with a border, and only one that a script sizes is listed", { skip }, async () => {
  const live = (name, style) => `<i data-ui="${name}" data-live style="position:absolute;background:#0f0;${style}"></i>`;
  const track = (w, h, inside, rim = "border:4px solid #fff") => `<div data-ui="Track" style="left:200px;top:80px;width:${w}px;height:${h}px;background:#333;${rim}">${inside}</div>`;
  // From both ends of a track, and a thin line at the bottom of a card.
  const ends = live("Red", "left:0;top:0;width:40%;height:100%") + live("Blue", "right:0;top:0;width:30%;height:100%");
  const line = live("Line", "left:0;bottom:0;width:57%;height:5px");
  for (const [inside, names, here, there] of [[ends, ["Red", "Blue"], [250, 22], [600, 30]], [line, ["Line"], [160, 50], [400, 50]]]) {
    const { phone: one, desktop: two, out: s } = await convert(pageWith(track(...here, inside)), wideWith(track(...there, inside)));
    assert.deepEqual([s.errors, names.flatMap((name) => whats(s, name).filter((what) => /full at/.test(what)))], [[], []]);
    for (const read of [one, two]) {
      const [x, , w] = by(read, "Track").box;
      for (const name of names) {
        near(studioLayout(s.trees[0], read.screen.slice(2)).get(name).box, by(read, name).box, 0.6, `${name} ${read.kind}`);
        const tree = structuredClone(s.trees[0]);
        const { Size } = find({ trees: [tree] }, name).props;
        Size.udim2 = [1, 0, ...Size.udim2.slice(2)];
        const [left, , wide] = studioLayout(tree, read.screen.slice(2)).get(name).box;
        near([left, wide], [x + 4, w - 8], 0.6, `${name} full ${read.kind}`);
      }
    }
  }
  const listed = async (...at) => (await small(track(...at))).listed.map(({ element, what }) => [element, what]);
  assert.deepEqual(await listed(250, 22, live("Red", "left:3px;top:3px;bottom:3px;width:40%") + live("Blue", "right:3px;top:3px;bottom:3px;width:30%")), [["Red, Blue", "if a script sizes it, it is full at Size X 0.975, not at 1"]]);
  assert.deepEqual(await listed(160, 50, live("Line", "left:6px;bottom:6px;width:40%;height:5px")), [["Line", "if a script sizes it, it is full at Size X 0.921, not at 1"]]);
  assert.deepEqual(await listed(130, 120, live("Line", "left:6px;bottom:6px;width:40%;height:5px")), [["Line", "if a script sizes it, it is full at Size X 0.902, not at 1"]]);
  // Lamps over it, or one before it, change nothing.
  const lamp = (name, x, y) => live(name, `left:${x}px;top:${y}px;width:14px;height:14px`);
  assert.deepEqual(await listed(160, 50, lamp("One", 6, 6) + lamp("Two", 26, 6) + live("Line", "left:6px;bottom:6px;width:40%;height:5px")), [["Line", "if a script sizes it, it is full at Size X 0.921, not at 1"]]);
  assert.deepEqual(await listed(250, 22, lamp("One", 0, 0) + live("Red", "left:20px;top:0;width:40%;height:100%")), [["Red", "if a script sizes it, it is full at Size X 0.917, not at 1"]]);
  // A lamp, a toggle's knob, cells in a row, a badge on a card and a button in it: no script sizes them.
  for (const rim of ["", "border:4px solid #fff"]) {
    for (const at of [[120, 40, live("Lamp", "left:5px;top:5px;width:22px;height:22px;border-radius:50%"), rim], [64, 32, live("Knob", `right:${rim ? 0 : 4}px;top:${rim ? 0 : 4}px;width:24px;height:24px`), rim], [72, 40, live("Knob", "left:4px;top:4px;width:24px;height:24px"), rim],
      [250, 50, [6, 60, 190].map((x, k) => live(`Cell${k}`, `left:${x}px;top:6px;width:40px;height:30px`)).join(""), rim], [160, 100, live("Badge", "left:6px;top:6px;width:24px;height:30px"), rim],
      [160, 100, live("Buy", "left:10px;bottom:10px;width:90px;height:24px").replace("></i>", `><b style="${FONT}">BUY</b></i>`), rim]]) assert.deepEqual((await listed(...at)).filter(([, what]) => /full at/.test(what)), [], at[2]);
  }
});

test("a border on one or three sides is frames, not a picture", { skip }, async () => {
  const box = (style, inside = "") => small(`<div data-ui="Tab" style="left:20px;top:10px;width:200px;height:40px;background:#333;${style}">${inside}</div>`);
  const under = await box("border-bottom:4px solid #f00", `<b style="font-weight:400;${FONT}">HI</b>`);
  const [line, label] = parts(find(under, "Tab"));
  assert.deepEqual([find(under, "Tab").props.BackgroundColor3, line.name, line.class, line.props.BackgroundColor3, helper(find(under, "Tab"), "UIStroke"), under.listed], ["#333333", "Border_Bottom", "Frame", "#FF0000", undefined, []]);
  assert.ok((line.props.ZIndex ?? 1) < (label.props.ZIndex ?? 1));
  near(layout(under.trees[0], [750, 369]).get(line.key), [20, 46, 200, 4], 0.01);
  // Three sides, the upright ones between the others, so a half-clear colour isn't there twice.
  const three = await box("border:solid #f008;border-width:0 4px 6px 2px");
  const boxes = layout(three.trees[0], [750, 369]);
  assert.deepEqual(parts(find(three, "Tab")).map((kid) => [kid.name, kid.props.BackgroundTransparency, boxes.get(kid.key).map((n) => Math.round(n * 100) / 100)]), [
    ["Border_Right", 0.467, [216, 10, 4, 34]], ["Border_Bottom", 0.467, [20, 44, 200, 6]], ["Border_Left", 0.467, [20, 10, 2, 34]]]);
  // Rounded, dashed, or two colours that meet at a slant.
  for (const style of ["border-bottom:4px solid #f00;border-radius:9px", "border-bottom:4px dashed #f00", "border-bottom:4px solid #f00;border-left:4px solid #00f"]) assert.deepEqual(parts(find(await box(style), "Tab")).map((kid) => kid.name), ["Art"], style);
  assert.deepEqual(parts(find(await box("border-bottom:4px solid #f00;border-top:4px solid #00f"), "Tab")).map((kid) => kid.name), ["Border_Top", "Border_Bottom"]);
  // The page cuts and scrolls inside it.
  const cut = await box("border-bottom:4px solid #f00;overflow:hidden", '<i data-ui="Tall" style="position:absolute;left:0;top:0;width:20px;height:90px;background:#fff"></i>');
  const inside = parts(find(cut, "Tab")).at(-1);
  assert.deepEqual([inside.name, inside.props.ClipsDescendants, find(cut, "Tab").props.ClipsDescendants], ["Inside", true, undefined]);
  near(layout(cut.trees[0], [750, 369]).get(inside.key), [20, 10, 200, 36], 0.01);
  // Its shadow inside starts at the border, and it fades with the box.
  const deep = helper(find(await box("border-left:10px solid #f00;box-shadow:inset 0 2px 0 #fff"), "Tab"), "UIShadow");
  assert.deepEqual([deep.Offset, deep.Spread], [{ udim2: [0.025, 0, 0.05, 0] }, { udim2: [0.05, 0, 0, 0] }]);
  const faint = find(await box("border-bottom:4px solid #f00;opacity:.5"), "Tab");
  assert.deepEqual([faint.class, faint.props.GroupTransparency], ["CanvasGroup", 0.5]);
  // It keeps its width on both pages.
  const tab = (w, h, n) => `<div data-ui="Tab" style="left:20px;top:10px;width:${w}px;height:${h}px;background:#333;border-bottom:${n}px solid #f00"></div>`;
  const wide = await convert(pageWith(tab(200, 40, 4)), wideWith(tab(900, 62, 6)));
  near(layout(wide.out.trees[0], [1280, 720]).get("Tab/Border_Bottom"), [20, 66, 900, 6], 1);
});

test("the quiet ones", { skip }, async () => {
  const box = (style, inside = "") => `<div data-ui="A" style="left:20px;top:10px;width:100px;height:20px;${style}">${inside}</div>`;
  const text = (style, inside = "HI") => box(`${FONT}${style}`, inside);
  const colors = (s, name = "A") => helper(find(s, name), "UIGradient").Color.colorseq;
  const said = (pattern, todo = /./) => ({ out: s }) => assert.ok(s.listed.some((entry) => entry.element.split(", ").includes("A") && pattern.test(entry.what) && todo.test(entry.todo)), JSON.stringify(s.listed));
  const cases = [
    ["gradient stops outside 0-100 %", box("background:linear-gradient(90deg,#000 -100%,#fff 100%)"), ({ out: s }) => {
      assert.deepEqual([colors(s)[0], colors(s).at(-1), s.listed], [[0, "#808080"], [1, "#FFFFFF"], []]);
    }],
    ["a hard stop at an end", box("background:linear-gradient(90deg,#f00 -50%,#f00 0,#00f 0,#0f0 150%)"), ({ out: s }) => {
      assert.deepEqual([colors(s)[0], colors(s).at(-1)], [[0, "#0000FF"], [1, "#00AA55"]]);
    }],
    ["a mirrored element's gradient and shadows", box("background:linear-gradient(90deg,#f00,#00f);box-shadow:6px 2px 0 #000;transform:scaleX(-1)"), ({ out: s }) => {
      assert.deepEqual([(helper(find(s, "A"), "UIGradient").Rotation + 360) % 360, helper(find(s, "A"), "UIShadow").Offset, s.listed], [180, { udim2: [-0.06, 0, 0.1, 0] }, []]);
    }],
    ["what is in a mirrored element, tilted, with a border and a drop-shadow", box("scale:1 -1;filter:drop-shadow(0 3px 0 #000)", '<i data-ui="In" style="position:absolute;left:10px;top:0;width:40px;height:20px;background:#f00;border-top:4px solid #000;rotate:10deg"></i>'), ({ out: s }) => {
      const inside = find(s, "In");
      assert.deepEqual([inside.props.Rotation, parts(inside).map((kid) => kid.name)], [-10, ["Border_Bottom"]]);
      // Up on the page, along the box's own axes.
      near(helper(inside, "UIShadow").Offset.udim2, [(3 * Math.sin(Math.PI / 18)) / 40, 0, (-3 * Math.cos(Math.PI / 18)) / 20, 0], 0.0001);
    }],
    ["mirrored letters", text("transform:scaleX(-1)"), said(/mirrored letters/)],
    ["transform on an inline element", text("", '<b data-ui="In" style="font-weight:400;transform:rotate(20deg) scale(2);rotate:9deg">GO</b>'), ({ phone: read, out: s }) => {
      assert.deepEqual([find(s, "In").props.Rotation, by(read, "In").zoom, by(read, "In").rotation, find(s, "In").props.ZIndex, s.listed], [undefined, 1, 0, 1, []]);
    }],
    ["a tilted wrapper with no size", '<div data-ui="A" style="left:100px;top:100px;transform:rotate(90deg)"><i data-ui="In" style="position:absolute;left:20px;top:0;width:40px;height:20px;background:#f00"></i></div>', ({ out: s }) => {
      // Turned by 90 degrees around 100, 100 the box is [80, 120, 20, 40] on the page; Roblox turns it around its centre.
      assert.equal(find(s, "A").props.Rotation, 90);
      const [x, y, w, h] = layout(s.trees[0], [750, 369]).get("In");
      near([x + w / 2, y + h / 2, w, h], [90, 140, 40, 20], 0.01);
    }],
    ["a visible child of a hidden wrapper", `<div data-ui="A" style="left:0;top:0;width:99px;height:40px">${box("visibility:hidden;background:#f00", '<i data-ui="In" style="visibility:visible;position:absolute;width:9px;height:9px;background:#0f0"></i>').replace('data-ui="A"', "")}</div>`, ({ out: s }) => {
      const [wrapper] = parts(find(s, "A"));
      assert.deepEqual([find(s, "In").props.Visible, wrapper.props.Visible, wrapper.props.BackgroundTransparency], [undefined, undefined, 1]);
    }],
    ["a visible child of a hidden wrapper with a name", box("visibility:hidden;background:#f00", '<i data-ui="In" style="visibility:visible;position:absolute;width:9px;height:9px;background:#0f0"></i>'), (all3) => {
      assert.deepEqual([find(all3.out, "A").props.Visible, find(all3.out, "A").props.BackgroundTransparency, find(all3.out, "In").props.Visible], [undefined, 1, undefined]);
      said(/hidden, and In in it isn't/)(all3);
    }],
    ["a named part of a hidden element with no name", box("background:#f00", '<div style="display:none"><i data-ui="In"></i></div><div style="visibility:hidden"><i data-ui="Too">x</i></div>'), ({ out: s }) => {
      assert.deepEqual(["In", "Too"].map((name) => [find(s, name), whats(s, name).length]), [[undefined, 1], [undefined, 1]]);
    }],
    ["text-decoration from a parent", box("text-decoration:underline", `<b data-ui="In" style="font-weight:400;${FONT}">GO</b><b data-ui="Off" style="position:absolute;left:50px;font-weight:400;${FONT}">NO</b>`), ({ out: s }) => {
      assert.deepEqual([whats(s, "In"), whats(s, "Off")], [["text-decoration underline"], []]);
    }],
    ["a dashed outline", box("background:#f00;outline:2px dashed #000"), said(/dashed outline/)],
    ["CSS zoom", box("zoom:1.5;border:2px solid #000;border-radius:4px", `<b data-ui="In" style="font-weight:400;${FONT}">GO</b>`), ({ phone: read, out: s }) => {
      assert.deepEqual([by(read, "A").zoom, by(read, "In").zoom], [1.5, 1.5]);
      near([helper(find(s, "A"), "UIStroke").Thickness], [3 / 30], 0.001);
      near([layout(s.trees[0], [750, 369]).get("In/Text")[3]], [30 * 1.17 + 0.5], 0.05);
    }],
    ["writing-mode", text("height:60px;writing-mode:vertical-rl"), said(/writing-mode vertical-rl/)],
    ["a gradient in oklab", box("background:linear-gradient(in oklab,#f00,#00f)"), said(/gradient/, /write its stops in rgb/)],
    ["a gradient mixed in linear light", box("background:linear-gradient(in srgb-linear,#f00,#00f)"), (all3) => {
      assert.deepEqual(parts(find(all3.out, "A")).map((kid) => kid.name), ["Art"]);
      said(/gradient/, /write its stops in rgb/)(all3);
    }],
    ["a gradient of oklch colours in letters", text("background:linear-gradient(oklch(0.7 0.1 50),#00f);-webkit-background-clip:text;color:transparent"), said(/gradient/, /write its stops in rgb/)],
  ];
  const wrong = [];
  for (const [name, html, check] of cases) {
    const result = await convert(pageWith(html));
    try {
      assert.deepEqual(result.out.errors, []);
      check(result);
    } catch (error) {
      wrong.push(`${name}: ${error.message}`);
    }
  }
  assert.equal(wrong.length, 0, wrong.join("\n\n"));
  // A scale on the screen, and one above it.
  for (const css of [".safe{transform:scale(1.5);transform-origin:0 0}", ".stage{scale:1.5;transform-origin:0 0}", ".stage{zoom:1.5}"]) {
    const { phone: read } = await convert(pageWith(box("background:#f00"), css));
    assert.deepEqual([by(read, "A").zoom, by(read, "A").box], [1.5, [30, 15, 150, 30]], css);
  }
});

test("the phone page's screen is the safe area of a phone", { skip }, async () => {
  const errors = async (css) => (await alone(`<div data-ui="A" style="width:50px;height:50px;background:red"></div>`, css)).errors;
  assert.deepEqual(await errors(".safe{left:0;width:844px;height:390px}"), ["the phone page's screen is 844x390, not 750x369: put the UI in .safe"]);
  assert.deepEqual(await errors(".safe{width:750.8px;height:368.4px}"), []);
  // One with no height, and nothing of what that makes of the sizes.
  assert.deepEqual(await errors(".safe{height:auto}"), ["the phone page's screen is 750x0, not 750x369: put the UI in .safe"]);
  const box = `<div data-ui="A" style="width:50px;height:50px;background:red"></div>`;
  assert.deepEqual((await both(box, box, ".safe{height:auto}")).errors.filter((error) => !/^the phone/.test(error)), ["the desktop page's screen is 1280x0, not 1280x720: put the UI in .safe"]);
});

test("a live fill straight in what follows the screen is listed", { skip }, async () => {
  const fill = (style, live = "data-live") => alone(`<div data-ui="All" style="left:0;top:0;width:750px;height:369px"><i data-ui="Fill" ${live} style="position:absolute;left:0;bottom:0;background:#0f0;${style}"></i></div>`);
  const s = await fill("width:300px;height:12px");
  assert.deepEqual([s.errors, s.listed], [[], [{ element: "Fill", what: "stretches with the screen, its thickness too", todo: "put the fill in a track" }]]);
  const quiet = async (...given) => whats(await fill(...given), "Fill").filter((what) => /thickness/.test(what));
  assert.deepEqual([await quiet("width:300px;height:12px", ""), await quiet("width:750px;height:369px")], [[], []]);
});

test("a part with a border on any side is drawn, so one that a z-index below 0 buries is listed", { skip }, async () => {
  const s = await small(`<div data-ui="Bar" style="width:120px;height:40px;background:#f00"><i data-ui="Line" style="position:absolute;left:0;top:0;width:90px;height:20px;border-bottom:3px solid #0f0;z-index:-1"></i></div>`);
  assert.equal(covers(s, "Line").length, 1);
  // A box that only has a border on a side is something to be behind too.
  const open = await small(`<div data-ui="Bar" style="width:120px;height:40px;border-bottom:3px solid #f00"><i data-ui="Glow" style="${PLATE}"></i></div>`);
  assert.equal(covers(open, "Glow").length, 1);
});

test("a shadow that falls out of what cuts the part that throws it is listed", { skip }, async () => {
  const wrap = (style, inside) => small(`<div data-ui="Wrap" style="left:20px;top:10px;width:100px;height:40px;filter:drop-shadow(0 6px 0 #000);${style}">${inside}</div>`);
  const plate = (style) => `<i data-ui="Plate" style="position:absolute;left:0;width:100px;background:#0f0;${style}"></i>`;
  const cut = (s, name) => whats(s, name).filter((what) => /cuts the drop-shadow/.test(what)).length;
  assert.equal(cut(await wrap("overflow:hidden", plate("top:0;height:40px")), "Wrap"), 1);
  assert.equal(cut(await wrap("overflow:hidden", plate("top:0;height:90px")), "Wrap"), 1);
  // The shadow stays inside, nothing cuts, or what cuts throws it itself.
  assert.equal(cut(await wrap("overflow:hidden", plate("top:0;height:30px")), "Wrap"), 0);
  assert.equal(cut(await wrap("", plate("top:0;height:40px")), "Wrap"), 0);
  assert.equal(cut(await wrap("overflow:hidden;background:#333", plate("top:0;height:40px")), "Wrap"), 0);
  // The one that cuts is between the two.
  const between = await wrap("", `<div data-ui="Mid" style="height:40px;overflow:hidden">${plate("top:0;height:40px").replace("absolute", "relative;display:block")}</div>`);
  assert.deepEqual([cut(between, "Mid"), cut(between, "Wrap")], [1, 0]);
});

const box = (name, x, y, w, h, more = "", inside = "", tag = "") => `<div data-ui="${name}" ${tag} style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;background:#f00;${more}">${inside}</div>`;
const near1 = (tree, size, key, want) => near(layout(tree, size).get(key), want, 0.3, `${key} at ${size}`);

test("a phone page alone: blocks stay at their corner and grow by the smaller axis, up to 1.6x", { skip }, async () => {
  const s = await alone(box("Dash", 650, 319, 100, 50, "", '<i data-ui="Mark" style="position:absolute;left:10px;top:10px;width:20px;height:20px;background:#0f0"></i>') + box("Low", 0, 0, 0, 0, "display:none"));
  assert.deepEqual([s.errors, s.listed.map(({ element }) => element)], [[], ["Low"]]);
  const [tree] = s.trees;
  near1(tree, [750, 369], "Dash", [650, 319, 100, 50]);
  near1(tree, [1920, 1080], "Dash", [1760, 1000, 160, 80]);
  near1(tree, [640, 360], "Dash", [554.7, 317.3, 85.3, 42.7]);
  assert.deepEqual(helper(find(s, "Dash"), "UISizeConstraint"), { MinSize: { v2: [85.3, 42.7] }, MaxSize: { v2: [160, 80] } });
  // What is in it is a Scale of it.
  near1(tree, [1920, 1080], "Mark", [1776, 1016, 32, 32]);
});

test("an element as large as the screen follows it, and what is in it are blocks", { skip }, async () => {
  const dash = box("Dash", 650, 319, 100, 50, "position:absolute");
  const check = async (html, ...follows) => {
    const s = await alone(html);
    assert.deepEqual([s.errors, s.listed], [[], []], html);
    for (const key of follows) near1(s.trees[0], [1920, 1080], key, [0, 0, 1920, 1080]);
    near1(s.trees[0], [1920, 1080], "Dash", [1760, 1000, 160, 80]);
    near1(s.trees[0], [750, 369], "Dash", [650, 319, 100, 50]);
    return s;
  };
  await check(`<div data-ui="Hud" style="inset:0">${dash}</div>`, "Hud");
  await check(`<div data-ui="Dim" style="inset:0;background:#0008"><div style="position:absolute;inset:0">${dash}</div></div>`, "Dim", "Dim_Div");
  // A wrapper with a margin, and one with no height that only holds what is placed on the screen.
  await check(`<div data-ui="Hud" style="inset:8px;">${dash.replace("left:650px;top:319px", "left:642px;top:311px")}</div>`);
  await check(`<div data-ui="Hud" style="left:0;top:0;width:100%">${dash}</div>`);
  // A panel nearly as large as the screen is a block.
  const panel = await alone(box("Shop", 25, 12, 700, 345));
  near1(panel.trees[0], [1920, 1080], "Shop", [400, 264, 1120, 552]);
  // Its own words are one block, lines and shadows together.
  const wait = await alone(`<div data-ui="Wait" style="inset:0;text-align:center;padding-top:100px;${FONT}${OUTLINE}${DROP}">GET<br>READY</div>`);
  assert.deepEqual([wait.errors, wait.listed, parts(find(wait, "Wait")).map((kid) => kid.name)], [[], [], ["Words"]]);
  const at = (size, key) => layout(wait.trees[0], size).get(key);
  const [small1, small2, big1, big2] = [[750, 369], [1920, 1080]].flatMap((size) => ["Wait/Text_1", "Wait/Text_2"].map((key) => at(size, key)));
  near([big1[3], big2[1] - big1[1], big2[0] + big2[2] / 2], [small1[3] * 1.6, (small2[1] - small1[1]) * 1.6, 960], 0.3);
  near([at([1920, 1080], "Wait/Text_1_Shadow")[1] - big1[1]], [8], 0.1);
});

test("one as wide as the screen is a block, and listed", { skip }, async () => {
  const s = await alone(box("Bar", 5, 300, 740, 40) + box("Side", 0, 0, 60, 369) + box("Card", 200, 100, 200, 100));
  assert.deepEqual(s.errors, []);
  near1(s.trees[0], [1920, 1080], "Bar", [368, 1080 * (340 / 369) - 64, 1184, 64]);
  assert.deepEqual([whats(s, "Bar"), whats(s, "Side"), whats(s, "Card")].map((said) => said.map((what) => /as (wide|high) as the screen/.exec(what)?.[1])), [["wide"], ["high"], []]);
  assert.match(s.listed[0].todo, /desktop page/);
  // What counts is what is drawn: a title in the middle or at the left of a box as wide stays there, and says nothing.
  const line = (name, y, more, inside) => `<div data-ui="${name}" style="left:0;top:${y}px;width:750px;height:30px;${FONT}${more}">${inside}</div>`;
  const pill = (side) => `<i style="position:absolute;${side}:10px;width:60px;height:30px;background:#0f0"></i>`;
  const lines = await alone(line("Mid", 0, "text-align:center", "HI") + line("Left", 40, "", "HI") + line("Ends", 80, "", pill("left") + pill("right")) + line("End", 120, "", pill("right")));
  assert.deepEqual([lines.errors, ["Mid", "Left", "Ends", "End"].map((name) => [find(lines, name).props.AnchorPoint.v2[0], whats(lines, name).length])], [[], [[0.5, 0], [0, 0], [0.5, 1], [1, 0]]]);
});

test("a picture and a live fill in what follows the screen", { skip }, async () => {
  const s = await alone(`<div data-ui="Glow" style="inset:0;background:radial-gradient(#0000,#000)">${box("Track", 10, 10, 200, 20, "position:absolute", '<i data-ui="Fill" data-live style="position:absolute;left:0;top:0;width:50%;height:100%;background:#0f0"></i>')}</div>`);
  assert.match(whats(s, "Glow").join(), /stretched/);
  assert.deepEqual([find(s, "Fill").props.AnchorPoint, helper(find(s, "Fill"), "UISizeConstraint")], [{ v2: [0, 0.5] }, undefined]);
});

test("a named part only on the phone page is built, and listed", { skip }, async () => {
  const { out: s } = await convert(pageWith(box("A", 0, 0, 50, 50) + box("Jump", 650, 309, 60, 60) + box("Toast", 300, 0, 60, 20, "visibility:hidden")), wideWith(box("A", 0, 0, 80, 80)));
  assert.deepEqual([s.errors, s.listed], [[], [{ element: "Jump, Toast", what: "only on the phone page", todo: "hide it on a desktop from a script, or add it to the desktop page" }]]);
  near1(s.trees[0], [750, 369], "Jump", [650, 309, 60, 60]);
  near1(s.trees[0], [1920, 1080], "Jump", [1920 * (710 / 750) - 96, 984, 96, 96]);
  // One as large as the screen follows it; a part of it that the desktop page has elsewhere goes with it.
  const { out: dim } = await convert(pageWith(box("A", 0, 0, 50, 50) + `<div data-ui="Dim" style="inset:0;background:#0008">${box("Gem", 0, 0, 50, 50, "position:absolute")}</div>`), wideWith(box("A", 0, 0, 80, 80) + box("Gem", 400, 400, 80, 80)));
  near1(dim.trees[0], [1920, 1080], "Dim", [0, 0, 1920, 1080]);
  near1(dim.trees[0], [1920, 1080], "Gem", [0, 0, 80, 80]);
});

test("two pages that share no name are an error", { skip }, async () => {
  const { out: s } = await convert(pageWith(box("A", 0, 0, 50, 50)), wideWith(box("B", 0, 0, 80, 80)));
  assert.deepEqual(s.errors, ["the two pages share no data-ui name"]);
  // With no name on one of them the reader has said so.
  const { out: none } = await convert(pageWith(box("A", 0, 0, 50, 50)), wideWith('<div style="width:9px;height:9px"></div>'));
  assert.equal(none.errors.some((error) => /share no/.test(error)), false);
});

const panel = (more = "", inside = "", tag = 'data-gui="Shop"') => box("Panel", 200, 50, 300, 200, more, inside, tag);

test("data-gui=\"Shop\" is a ScreenGui of its own", { skip }, async () => {
  const s = await alone(box("Coins", 0, 0, 50, 50) + panel("", '<i data-ui="Item" style="position:absolute;left:30px;top:20px;width:50px;height:50px;background:#0f0"></i>'));
  assert.deepEqual([s.errors, s.listed, s.trees.map((tree) => [tree.class, tree.name, tree.props.DisplayOrder, tree.props.Enabled ?? true])], [[], [], [["ScreenGui", "Hud", 0, true], ["ScreenGui", "Shop", 10, true]]]);
  assert.deepEqual(s.trees.map((tree) => parts(tree.children[0]).map((kid) => kid.name)), [["Coins"], ["Panel"]]);
  assert.deepEqual(s.trees[1].props.ScreenInsets, s.trees[0].props.ScreenInsets);
  near1(s.trees[1], [750, 369], "Panel", [200, 50, 300, 200]);
  near1(s.trees[1], [750, 369], "Item", [230, 70, 50, 50]);
  assert.deepEqual(s.trees.flatMap(checkTree), []);
  // Closed on the page: its parts are there to open, and one that hides itself stays hidden.
  const closed = await alone(box("Coins", 0, 0, 50, 50) + panel("visibility:hidden", '<i style="position:absolute;width:50px;height:50px;background:#0f0"></i><i data-ui="Sold" style="position:absolute;visibility:hidden;width:50px;height:50px;background:#0f0"></i>'));
  assert.deepEqual([closed.trees[1].props.Enabled, find(closed, "Panel").props.Visible, find(closed, "Panel_I")?.props.Visible], [false, undefined, undefined]);
  assert.deepEqual([closed.listed, find(closed, "Sold").props.Visible], [[], false]);
  // A ::before is as visible as the panel is, and what hides itself with no name is told.
  const striped = await alone(box("Coins", 0, 0, 50, 50) + panel("visibility:hidden", '<i class="off" style="position:absolute;visibility:hidden;width:50px;height:50px;background:#0f0"></i>', 'data-gui="Shop" class="p"'), '.p::before{content:"";position:absolute;left:9px;top:9px;width:20px;height:20px;background:#0f0}.p::after{content:"";position:absolute;visibility:hidden;left:99px;top:9px;width:20px;height:20px;background:#00f}');
  assert.deepEqual(parts(find(striped, "Panel")).map(({ name, props }) => [name, props.Visible]), [["Panel_Before", undefined]]);
  assert.deepEqual(striped.listed, [{ element: "Panel_Off, Panel_After", what: "hides itself in a hidden element and has no name, so it isn't built", todo: "give it a data-ui name, or take its own visibility: hidden off" }]);
  // Deep in the HUD, on both pages, with no data-ui.
  const deep = (k) => `<div data-ui="Hud" style="inset:0"><div class="store" data-gui="Store" style="position:absolute;left:${200 * k}px;top:${50 * k}px;width:${300 * k}px;height:${200 * k}px;background:#f00"></div><b data-ui="N" style="${FONT}">1</b></div>`;
  const { out: both } = await convert(pageWith(deep(1)), wideWith(deep(1.7)));
  assert.deepEqual([both.errors, both.listed, both.trees.length, parts(both.trees[1].children[0]).map((kid) => kid.name), parts(find(both, "Hud")).map((kid) => kid.name)], [[], [], 2, ["Store"], ["N"]]);
  near(layout(both.trees[1], [1280, 720]).get("Store"), [340, 85, 510, 340], 1);
});

test("data-gui names are unique, ignoring case, and a clash names both", { skip }, async () => {
  const errors = async (html, name) => (await alone(html, "", name)).errors;
  const gui = (name, x, id) => box(id, x, 0, 50, 50, "", "", `data-gui="${name}"`);
  assert.deepEqual(await errors(gui("Shop", 0, "A") + gui("shop", 60, "B")), ['phone page: data-gui "shop" and data-gui "Shop" are one name: give each its own']);
  assert.deepEqual(await errors(gui("Shop", 0, "A") + box("shop", 60, 0, 50, 50)), ['phone page: data-gui "Shop" and data-ui "shop" are one name: give each its own']);
  assert.deepEqual(await errors(gui("hud", 0, "A") + box("B", 60, 0, 50, 50)), ['phone page: data-gui "hud" and the GUI\'s own name "Hud" are one name: give each its own']);
  // Its own data-ui, or one deep in the HUD, isn't beside it.
  assert.deepEqual(await errors(gui("Shop", 0, "Shop") + box("B", 60, 0, 50, 50, "", '<i data-ui="Bag"></i>') + gui("Bag", 120, "C")), []);
});

test("no two parts of any of the trees have one key", { skip }, async () => {
  const s = await alone(box("Coins", 0, 0, 50, 50) + panel("", "", 'data-gui="Root"') + box("Bag", 520, 50, 50, 50, "", "", 'data-gui="Bag"'));
  const keys = s.trees.flatMap((tree) => all(tree)).map(({ node }) => node.key);
  assert.deepEqual([s.errors, s.trees.map((tree) => tree.name), keys.filter((key, k) => keys.indexOf(key) !== k)], [[], ["Hud", "Root", "Bag"], []]);
});

test("a data-gui in another, on one page only, or in what tilts, fades or hides it", { skip }, async () => {
  const inner = box("Sure", 100, 50, 100, 80, "position:absolute", "", 'data-gui="Confirm"');
  const nested = await alone(box("Coins", 0, 0, 50, 50) + panel("", inner));
  assert.deepEqual([nested.errors, nested.trees.map((tree) => [tree.name, tree.props.DisplayOrder])], [[], [["Hud", 0], ["Shop", 10], ["Confirm", 11]]]);
  assert.match(whats(nested, "Sure").join(), /in Shop on the page/);
  near1(nested.trees[2], [750, 369], "Sure", [300, 100, 100, 80]);
  assert.equal(all(nested.trees[1]).some(({ node }) => node.key === "Sure"), false);

  const coins = box("Coins", 0, 0, 50, 50);
  const { out: phoneOnly } = await convert(pageWith(coins + panel("", "", 'data-gui="Store"')), wideWith(coins));
  assert.deepEqual([phoneOnly.errors, phoneOnly.trees.map((tree) => tree.name), whats(phoneOnly, "Panel")], [[], ["Shop", "Store"], ["only on the phone page"]]);
  const { out: wideOnly } = await convert(pageWith(coins), wideWith(coins + panel("", "", 'data-gui="Store"') + '<div data-gui="Bag" style="width:9px;height:9px;background:red"></div>'));
  assert.deepEqual([wideOnly.errors, wideOnly.trees.length, whats(wideOnly, "Panel"), whats(wideOnly, "Bag")], [[], 1, ["only on the desktop page"], ["only on the desktop page"]]);
  // The desktop page calls it otherwise.
  const { out: named } = await convert(pageWith(coins + panel("", "", 'data-gui="Store"')), wideWith(coins + panel("", "", "")));
  assert.match(whats(named, "Panel").join(), /data-gui/);

  for (const [style, said] of [["transform:rotate(5deg)", /tilts/], ["opacity:.5", /fades/], ["overflow:hidden", /cuts/]]) {
    const s = await alone(box("Card", 100, 20, 200, 100, style, panel("left:50px;position:absolute")));
    assert.match(whats(s, "Panel").join(), said);
  }
  // With no size there is nothing to build, which is told; a wrapper that is hidden closes it.
  const none = await alone(coins + panel("display:none"));
  assert.deepEqual([none.trees.length, whats(none, "Panel").length], [1, 1]);
  const wrapped = await alone(`${coins}<div style="visibility:hidden;left:0;top:0;width:600px;height:300px">${panel("position:absolute")}</div>`);
  assert.deepEqual([wrapped.errors, wrapped.listed, wrapped.trees[1].props.Enabled], [[], [], false]);
  const clear = await alone(coins + panel("opacity:0"));
  assert.match(whats(clear, "Panel").join(), /opacity/);
});

test("a data-gui is no part of the picture, the box or the name of what it is in", { skip }, async () => {
  const s = await alone(`<div data-ui="Bag" style="left:10px;top:10px">${box("Btn", 0, 0, 40, 40, "position:absolute")}${panel("position:absolute")}</div><div data-ui="Cut" style="left:0;top:200px;width:90px;height:90px;background:#00f;clip-path:inset(0)"><div data-gui="Tip" style="width:20px;height:20px;background:#0f0"></div></div><div style="left:0;top:0">${panel("position:absolute", "", 'data-gui="Two"').replace("Panel", "Panel2")}</div>`);
  assert.deepEqual([s.errors, s.trees.map((tree) => tree.name).sort()], [[], ["Hud", "Shop", "Tip", "Two"]]);
  near1(s.trees[0], [750, 369], "Bag", [10, 10, 40, 40]);
  assert.equal(find(s, "Tip").props.BackgroundColor3, "#00FF00");
});

const badge = (z, more = "") => `<i data-ui="Badge" style="position:absolute;right:-15px;top:-5px;width:30px;height:20px;background:#0f0;z-index:${z};${more}"></i>`;

test("a badge over the next positioned element stays on top", { skip }, async () => {
  const row = (inside, more = "", next = "") => small(box("One", 10, 40, 80, 60, more, inside) + box("Two", 95, 40, 80, 60, next));
  const up = await row(badge(2));
  const [one, two] = ordered(up, ["One", "Two"]);
  assert.ok(one > two, `${one} ${two}`);
  assert.deepEqual(up.listed, []);
  // The page has it under the next one: the first is a stacking context.
  const down = await row(badge(2), "isolation:isolate");
  assert.deepEqual([ordered(down, ["One", "Two"]), down.listed], [[2, 2], []]);
  // The next one lies over the first too: no ZIndex gives both.
  const both = await row(badge(2), "", "left:80px");
  assert.deepEqual([ordered(both, ["One", "Two"]), both.listed], [[2, 2], [{ element: "Badge", what: "is over Two on the page, and under it in Roblox", todo: "write it as an element beside One, not in it, with a data-ui name and a z-index" }]]);
  // Its shadow gives way, and that is told.
  const shaded = await row(badge(2), "box-shadow:0 0 20px #000");
  const [first, second] = ordered(shaded, ["One", "Two"]);
  assert.ok(first > second);
  assert.match(shaded.listed.map(({ what }) => what).join(), /shadow/);
  // What a list has below its fold is over nothing.
  const list1 = await small(box("List", 10, 40, 80, 60, "overflow-y:auto", `<div style="height:200px"></div><i data-ui="Row" style="position:relative;z-index:3;display:block;height:60px;background:#0f0"></i>`) + box("Bar", 10, 110, 80, 200));
  assert.deepEqual([ordered(list1, ["List", "Bar"]), list1.listed], [[2, 2], [{ element: "List", ...NO_BAR }]]);
  // A part that isn't built has no say.
  const gone = await row(badge(2, "visibility:hidden").replace('data-ui="Badge"', ""));
  assert.deepEqual([ordered(gone, ["One", "Two"]), gone.listed], [[2, 2], []]);
});

test("what a picture holds takes part in the painting order", { skip }, async () => {
  const spot = "position:absolute;right:-15px;top:-5px;width:30px;height:20px;background:#0f0;z-index:2;";
  const css = `.tag::after{content:"";${spot}}`;
  const glow = "background:radial-gradient(#f00,#800);";
  const row = (more, inside = "", next = "") => small(box("One", 10, 40, 80, 60, `${glow}${more}`, inside, 'class="tag"') + box("Two", 95, 40, 80, 60, next), css);
  // The ::after is in the picture of the card's own shape, or of the card with all that is in it.
  for (const inside of ["", '<b data-ui="In" style="position:absolute;left:0;top:40px;width:20px;height:9px;background:#00f"></b>']) {
    for (const more of ["", "box-shadow:0 3px 0 #000;"]) {
      const up = await row(more, inside);
      const [one, two] = ordered(up, ["One", "Two"]);
      assert.ok(one > two, `${more} ${one} ${two}`);
      assert.deepEqual([up.errors, up.listed], [[], []]);
    }
  }
  const whole = await small(box("One", 10, 40, 80, 60, glow, `<i style="${spot}"></i>`) + box("Two", 95, 40, 80, 60));
  assert.ok(ordered(whole, ["One", "Two"])[0] > ordered(whole, ["One", "Two"])[1]);
  assert.deepEqual(whole.listed, []);
  // A stacking context is under the next card with all it holds, and a part that is cut off is over nothing.
  for (const more of ["isolation:isolate", "overflow:hidden"]) {
    const down = await row(more);
    assert.deepEqual([ordered(down, ["One", "Two"]), down.listed], [[2, 2], []], more);
  }
  // The next one lies over the card too: no ZIndex gives both.
  const both = await row("", "", "left:80px");
  assert.deepEqual([ordered(both, ["One", "Two"]), both.listed], [[2, 2], [{ element: "One_After", what: "is over Two on the page, and under it in Roblox", todo: "write it as an element beside One, not in it, with a data-ui name and a z-index" }]]);
  // Its shadow alone.
  const shade = await small(box("One", 10, 40, 80, 60, glow, "", 'class="tag"') + box("Two", 110, 40, 80, 60) + box("Low", 10, 140, 80, 20), css.replace("z-index:2", "z-index:2;box-shadow:0 0 0 9px #ff0"));
  assert.ok(ordered(shade, ["One", "Two"])[0] > ordered(shade, ["One", "Two"])[1]);
  assert.deepEqual(shade.listed, []);
});

test("a ::after in a picture that the page paints over a part or the letters beside it is listed", { skip }, async () => {
  const card = (more, inside, own = "") => small(box("Card", 10, 40, 80, 60, `background:radial-gradient(#f00,#800);${own}`, inside, 'class="tag"'), `.tag::after{content:"";position:absolute;left:0;top:0;width:40px;height:20px;background:#0f0;${more}}`);
  const item = (left) => `<b data-ui="Item" style="position:absolute;left:${left}px;top:0;width:20px;height:20px;background:#00f"></b>`;
  const todo = "write it as an element in Card, with a data-ui name and a z-index";
  const over = await card("z-index:2", item(10));
  assert.deepEqual([over.errors, over.listed], [[], [{ element: "Card_After", what: "is over Item on the page, and under it in Roblox", todo }]]);
  // Beside it, or under it on the page as well.
  assert.deepEqual([(await card("z-index:2", item(50))).listed, (await card("z-index:-1", item(10), "isolation:isolate")).listed], [[], []]);
  const letters = await card("", "HELLO", `${FONT}position:absolute;`);
  assert.deepEqual([letters.errors, letters.listed], [[], [{ element: "Card_After", what: "is over the letters of Card on the page, and under them in Roblox", todo }]]);
  // A picture in it counts, and of one that nothing fills its lines do.
  const icon = await card("background:none;content:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='20'%3E%3Crect width='40' height='20'/%3E%3C/svg%3E\")", "HELLO", FONT);
  assert.deepEqual([icon.errors, icon.listed.map(({ what }) => what)], [[], ["is over the letters of Card on the page, and under them in Roblox"]]);
  const ring = (more) => card(`background:none;width:80px;height:60px;${more}`, item(30).replace("top:0", "top:20px"));
  for (const line of ["border:2px dashed #fff", "box-shadow:inset 0 3px 0 #fff,0 0 0 4px #000", "outline:3px solid #fff"]) assert.deepEqual((await ring(line)).listed, [], line);
  assert.match(whats(await ring("border-top:24px solid #fff"), "Card_After").join(), /^is over Item/);
  assert.match(whats(await ring("box-shadow:inset 0 24px 0 #fff"), "Card_After").join(), /^where a shadow .* is over Item/);
  // One in the flow is under them there too.
  assert.deepEqual((await card("position:static;display:block;margin-bottom:-20px", "HELLO", FONT)).listed, []);
});

test("letters are painted after the blocks beside them", { skip }, async () => {
  const column = (style, low = "") => small(`<div data-ui="Col" style="left:20px;top:10px;width:200px"><div data-ui="A" style="height:40px;font:400 40px/40px Fredoka One;color:#fff;${style}">HI</div><div data-ui="B" style="margin-top:-20px;height:40px;background:#f00;${low}"></div></div>`);
  const [up, down] = [await column(""), await column("", "position:relative")];
  assert.deepEqual([ordered(up, ["A", "B"]), up.errors, up.listed], [[2, 1], [], []]);
  assert.deepEqual([ordered(down, ["A", "B"]), down.listed], [[1, 2], []]);
  // With a box of its own under B, no ZIndex gives both.
  const both = await column("background:#333");
  assert.deepEqual(both.listed, [{ element: "A", what: "its letters are over B on the page, and under it in Roblox", todo: "move them apart, or write the text as an element beside it, with a data-ui name and a z-index" }]);
  // A block in the element itself: what is in it is drawn over its label.
  const card = (style) => small(`<div data-ui="Card" style="left:20px;top:10px;width:200px;height:60px;font:400 40px/40px Fredoka One;color:#fff">HI<div data-ui="Bar" style="margin-top:-20px;height:20px;background:#f00;${style}"></div></div>`);
  assert.deepEqual((await card("")).listed, [{ element: "Card", what: "its letters are over Bar on the page, and under it in Roblox", todo: "write the text as an element in Card, with a data-ui name and a z-index" }]);
  assert.deepEqual((await card("position:relative")).listed, []);
});

test("an animation that stays at its end keeps the part it is on together", { skip }, async () => {
  const row = (fill) => small(box("One", 10, 40, 80, 60, `animation:pop .1s ${fill}`, badge(2)) + box("Two", 95, 40, 80, 60), "@keyframes pop{from{opacity:0}to{opacity:1}}");
  assert.deepEqual(ordered(await row("both"), ["One", "Two"]), [2, 2]);
  const [one, two] = ordered(await row("backwards"), ["One", "Two"]);
  assert.ok(one > two, `${one} ${two}`);
});

test("a part of the HUD that is over an open panel on the page is listed", { skip }, async () => {
  const s = await alone(box("Coins", 210, 60, 50, 50, "z-index:5") + box("Far", 0, 300, 50, 50, "z-index:5") + panel());
  assert.deepEqual([s.errors, whats(s, "Coins"), whats(s, "Far")], [[], ["is over Shop on the page, and under it in Roblox"], []]);
  // Panels are over each other as on the page.
  const two = await alone(panel("z-index:4") + panel("", "", 'data-gui="Bag"').replace("Panel", "Panel2"));
  assert.deepEqual([two.listed, two.trees.map((tree) => [tree.name, tree.props.DisplayOrder])], [[], [["Hud", 0], ["Bag", 10], ["Shop", 11]]]);
});

test("a data-ui name that the converter gives to a part of its own beside it is an error", { skip }, async () => {
  const inside = (name, style, more = "") => small(`<div data-ui="Bar" style="width:100px;height:40px;background:#f00;${FONT}${style}"><i data-ui="${name}" style="position:absolute;left:-5px;top:0;width:20px;height:20px;background:#0f0"></i>${more}</div>`);
  const clash = (name) => [`Bar: two parts in it are named ${name}, and one is the converter's own: give data-ui "${name}" another name`];
  assert.deepEqual((await inside("Text", "", "HI")).errors, clash("Text"));
  assert.deepEqual((await inside("Text_Shadow", `${OUTLINE}${DROP}`, "HI")).errors.filter((error) => /Text_Shadow/.test(error)), []);
  assert.deepEqual((await inside("Border_Bottom", "border-bottom:3px solid #000")).errors, clash("Border_Bottom"));
  assert.deepEqual((await inside("Art", "clip-path:inset(0)")).errors, clash("Art"));
  // With nothing of that name beside it, it is a name like others.
  assert.deepEqual([(await inside("Text", "")).errors, (await inside("Scroll", "")).errors], [[], []]);
});

const STRIPES = "repeating-linear-gradient(-45deg,#fff 0 6px,#ddd 6px 12px)";
/** A bar with a fill of `w` px in a track of `track`, `h` px high. */
const live = (look, { w = 108, track = 180, h = 30, bar = "", more = "" } = {}) => `<div data-ui="Bar" style="left:20px;top:20px;width:${track}px;height:${h}px;background:#222;${bar}"><i data-ui="Fill" data-live style="position:absolute;left:0;top:0;width:${w}px;height:${h}px;background:${look};${more}"></i></div>`;
/** The tree with the fill at a share of its track, as a script sizes it. */
function filled(result, share, k = 0) {
  const trees = structuredClone(result.trees);
  all(trees[0]).find(({ node }) => node.key === "Fill").node.props.Size.udim2[2 * k] = share;
  return studioLayout(trees[0], [750, 369]);
}
const boxesOf = (laid, ...keys) => keys.map((key) => laid.get(key).box);

test("a one-colour shape is a white picture with an ImageColor3", { skip }, async () => {
  const badge = (name, colour, x) => `<div data-ui="${name}" style="left:${x}px;width:60px;height:24px;background:${colour};clip-path:polygon(0 0,100% 0,80% 100%,0 100%)"></div>`;
  const two = await small(badge("A", "#f00", 0) + badge("B", "#00f", 80) + badge("C", "#fff", 160) + badge("D", "linear-gradient(#f00,#00f)", 240));
  assert.deepEqual([two.errors, two.listed], [[], []]);
  assert.deepEqual(["A", "B", "C", "D"].map((name) => find(two, `${name}/Art`).props).map(({ Image, ImageColor3 }) => [Image, ImageColor3]), [["art:A", "#FF0000"], ["art:A", "#0000FF"], ["art:A", undefined], ["art:D", undefined]]);
});

test("stripes are a tile in a label, over what Roblox draws itself", { skip }, async () => {
  const bar = await small(`<div data-ui="Bar" style="width:120px;height:40px;border:3px solid #000;border-radius:12px;background:${STRIPES} #f00"></div>`);
  const [stroke, art] = [helper(find(bar, "Bar"), "UIStroke"), find(bar, "Bar/Art")];
  assert.deepEqual([bar.errors, bar.listed, find(bar, "Bar").class, find(bar, "Bar").props.BackgroundColor3, stroke.Color], [[], [], "Frame", "#FF0000", "#000000"]);
  assert.deepEqual([art.class, art.props.ScaleType, art.props.ZIndex, art.props.ImageColor3], ["ImageLabel", { enum: "Enum.ScaleType.Tile" }, 0, undefined]);
  near(layout(bar.trees[0], [750, 369]).get("Bar/Art"), [3, 3, 114, 34], 0.01);
  near(art.props.TileSize.udim2, [16.9706 / 114, 0, 16.9706 / 34, 0], 0.0001);
  // Its corner is that of the padding box: 12 less the border's 3.
  near(helper(art, "UICorner").CornerRadius.udim, [9 / 34, 0], 0.0001);
});

test("a tile is as large on the desktop page as there, and in what follows the screen it keeps its px", { skip }, async () => {
  const bar = (w, h) => `<div data-ui="Bar" style="width:${w}px;height:${h}px;background:repeating-linear-gradient(90deg,#fff 0 6px,#ddd 6px 12px)"></div>`;
  const { out: both } = await convert(pageWith(bar(120, 30)), wideWith(bar(400, 45)));
  assert.deepEqual([both.errors, both.listed], [[], []]);
  for (const [screen, w, h] of [[[750, 369], 120, 30], [[1280, 720], 400, 45]]) {
    const [, , lw, lh] = studioLayout(both.trees[0], screen).get("Bar/Art").box;
    const [xs, xo, ys, yo] = find(both, "Bar/Art").props.TileSize.udim2;
    near([lw, lh, xs * lw + xo, ys * lh + yo], [w, h, 12, h], 0.6, screen.join());
  }
  const ground = await alone(`<div data-ui="Ground" style="inset:0;background:${STRIPES}"></div>`);
  assert.deepEqual([ground.errors, ground.listed], [[], []]);
  near(find(ground, "Ground/Art").props.TileSize.udim2, [0, 16.971, 0, 16.971], 0.001);
});

const DOTS = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16'%3E%3Ccircle cx='8' cy='8' r='5' fill='%23fc6'/%3E%3C/svg%3E")`;
const apart = "put each repeating layer in an element of its own, or one in ::before and one in ::after";

test("a picture that repeats is a tile over all of its box", { skip }, async () => {
  const plate = (w, h, look) => `<div data-ui="Plate" style="left:20px;top:20px;width:${w}px;height:${h}px"></div><style>[data-ui=Plate]{background:${look}}</style>`;
  const on = (look) => convert(pageWith(plate(120, 120, look)), wideWith(plate(300, 140, look)));
  const { out: s } = await on(`#357 ${DOTS} 1px 1px/20px 20px`);
  assert.deepEqual([s.errors, s.listed, find(s, "Plate").props.BackgroundColor3, find(s, "Plate/Art").props.ScaleType], [[], [], "#335577", { enum: "Enum.ScaleType.Tile" }]);
  for (const [screen, size] of [[[750, 369], [120, 120]], [[1280, 720], [300, 140]]]) {
    near(studioLayout(s.trees[0], screen).get("Plate/Art").box.slice(2), size, 0.6, screen.join());
    near(tileOn(s, "Plate/Art", screen), [20, 20], 0.1, screen.join());
  }
  // Its own size isn't written on the page, so it is one picture, and the line says what to write.
  const { out: own } = await on(`#357 ${DOTS}`);
  assert.deepEqual([own.errors, own.listed], [[], [{ element: "Plate", what: "its pattern is stretched, 2.5x as wide and 1.2x as high as on the desktop page", todo: "write both sides of its background-size in px, so that it is a tile" }]]);
  // Two that repeat can't be one label.
  const { out: two } = await on(`repeating-linear-gradient(120deg,#fff3 0 9px,#0000 9px 21px),${DOTS} 1px 1px/20px 20px`);
  assert.deepEqual([two.errors, two.listed], [[], [
    { element: "Plate", what: "its pattern is stretched, 2.5x as wide and 1.2x as high as on the desktop page: 2 layers of its background repeat, so it is a picture, not a tile", todo: `${apart}: then each is a tile and keeps its size. Or draw the pattern the same share of the element on both pages` },
  ]]);
  const { out: kept } = await convert(...[pageWith, wideWith].map((write) => write(plate(120, 120, `repeating-linear-gradient(120deg,#fff3 0 9px,#0000 9px 21px),${DOTS} 1px 1px/20px 20px`))));
  assert.deepEqual([kept.errors, kept.listed], [[], [{ element: "Plate", what: "2 layers of its background repeat, so it is a picture, not a tile", todo: apart }]]);
  // What the line says to do works.
  const split = await small(`<div data-ui="Plate" class="p" style="width:120px;height:60px"></div>`, `.p{background:${DOTS} 1px 1px/20px 20px}.p::before{content:"";position:absolute;inset:0;background:${STRIPES}}`);
  assert.deepEqual([split.errors, split.listed, ["Plate/Art", "Plate_Before/Art"].map((key) => find(split, key).props.ScaleType.enum)], [[], [], Array(2).fill("Enum.ScaleType.Tile")]);
});

test("a part that isn't the same share of its block on the desktop page is built as the phone page's share, and listed", { skip }, async () => {
  /** A stage that keeps its shape, with two floors, and a mark in the first. */
  const stage = (grow, floors, left = 40) => `<div data-ui="Stage" style="left:100px;top:40px;width:${200 * grow}px;height:${240 * grow}px">${["A", "B"].map((name, k) => `<i data-ui="Floor${name}" style="position:absolute;left:${(left + 60 * k) * grow}px;top:${200 * grow}px;width:${50 * grow}px;height:${floors[k]}px;background:#0005"><i data-ui="Mark${name}" style="position:absolute;left:20%;top:0;width:60%;height:100%;background:#fff"></i></i>`).join("")}</div>`;
  const said = async (...more) => (await convert(pageWith(stage(1, [12, 12])), wideWith(stage(2, ...more)))).out;
  assert.deepEqual((await said([24, 24])).listed, []);
  // A px of rounding, and less than the 3 % that two shapes can differ by.
  assert.deepEqual((await said([23, 25])).listed, []);
  const todo = "draw it the same share of what it is in on both pages, or set it there from a script";
  const lower = await said([19.2, 24]);
  assert.deepEqual([lower.errors, lower.listed], [[], [{ element: "FloorA", what: "is built 100x24 px on the desktop page's screen, where the page has it 100x19", todo }]]);
  assert.deepEqual((await said([19.2, 16])).listed, [
    { element: "FloorA, FloorB", elements: ["FloorA: is built 100x24 px on the desktop page's screen, where the page has it 100x19", "FloorB: is built 100x24 px on the desktop page's screen, where the page has it 100x16"],
      what: "is built in another size than the desktop page has it there, by up to 8 px", todo },
  ]);
  // What is in one that has moved is where it is in it.
  assert.deepEqual((await said([24, 24], 45)).listed, [{ element: "FloorA, FloorB", what: "is built 10 px from its place on the desktop page", todo }]);
});

test("a part that is right on the desktop page isn't listed for what it is in", { skip }, async () => {
  /** A stage that keeps its shape, with a floor and a mark in that, each at its place in the stage. */
  const stage = (grow, floor, mark) => {
    const [[x, y, w, h], [mx, my, mw, mh]] = [floor, mark];
    return `<div data-ui="Stage" style="left:100px;top:40px;width:${200 * grow}px;height:${240 * grow}px"><i data-ui="Floor" style="position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;background:#0005"><i data-ui="Mark" style="position:absolute;left:${mx - x}px;top:${my - y}px;width:${mw}px;height:${mh}px;background:#fff"></i></i></div>`;
  };
  const said = async (floor, mark) => {
    const { out: s } = await convert(pageWith(stage(1, [40, 200, 50, 12], [50, 203, 30, 6])), wideWith(stage(2, floor, mark)));
    return [s.errors, s.listed.map(({ element, what }) => [element, what])];
  };
  assert.deepEqual(await said([80, 400, 100, 24], [100, 406, 60, 12]), [[], []]);
  assert.deepEqual(await said([80, 400, 100, 19], [100, 406, 60, 12]), [[], [["Floor", "is built 100x24 px on the desktop page's screen, where the page has it 100x19"]]]);
  assert.deepEqual(await said([90, 400, 100, 24], [100, 406, 60, 12]), [[], [["Floor", "is built 10 px from its place on the desktop page"]]]);
  // One that is off itself is still listed, with how far it is off on the screen.
  assert.deepEqual(await said([80, 400, 100, 19], [100, 406, 60, 18]), [[], [["Floor, Mark", "is built in another size than the desktop page has it there, by up to 6 px"]]]);
  assert.deepEqual(await said([90, 400, 100, 24], [120, 406, 60, 12]), [[], [["Floor, Mark", "is built up to 20 px from its place on the desktop page"]]]);
});

test("what is in an element is fitted to the size that this is built with on the desktop page", { skip }, async () => {
  const at = ([x, y, w, h]) => `left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
  /** A card with a border that cuts what is in it, a list that scrolls and a row in that; each box in what it is in. */
  const card = (box, chip, list, row) => `<div data-ui="Card" style="${at(box)};background:#234"><b data-ui="Chip" style="position:absolute;${at(chip)};background:#fff"></b><div data-ui="List" style="position:absolute;${at(list)};border:2px solid #000;background:#111;overflow:auto"><b data-ui="Row" style="display:block;position:relative;${at(row)};background:#a00"></b></div></div>`;
  for (const [here, there] of [[151, 152], [152.67, 150], [150.67, 150.67]]) {
    const { phone: one, desktop: two, out: s } = await convert(pageWith(card([200.3, 60.7, here, 120], [7, 8, 86, 21.5], [6, 40, 130, 70], [3, 0, 60, 200])),
      wideWith(card([341.6, 120.2, there, 230], [6, 15, 137.6, 34.4], [5.5, 70, 140, 140], [4.4, 0, 100, 420])));
    assert.deepEqual(s.errors, []);
    for (const read of [one, two]) {
      const laid = studioLayout(s.trees[0], read.screen.slice(2));
      for (const name of ["Card", "Chip", "List", "Row"]) near(laid.get(name).box, by(read, name).box, read === one ? 0.05 : name === "Chip" ? 0.5 : 0.8, `${name} ${here} ${there} ${read.kind}`);
    }
    assert.ok(Math.abs(find(s, "Chip").props.Size.udim2[0]) <= 1);
    assert.deepEqual(s.listed.filter(({ what }) => /is built/.test(what)), []);
  }
});

test("what changes in an element of one size on both pages is as on the phone page, and listed", { skip }, async () => {
  /** A side panel as wide on both pages, a column in it that is built a part of a px off, and what changes in that. */
  const panel = ([x, y, w, h], column, chip, dot, bar) => `<div data-ui="Panel" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;background:#234"><div data-ui="Column" style="position:absolute;left:8px;top:8px;${column};background:#345">${[["Chip", chip], ["Dot", dot], ["Bar", bar]].map(([name, box]) => `<b data-ui="${name}" style="position:absolute;left:${box[0]}px;top:${box[1]}px;width:${box[2]}px;height:${box[3]}px;background:#fff"></b>`).join("")}</div></div>`;
  const isWide = "width:calc(100% - 16px);height:calc(100% - 16px)";
  for (const [name, one, two] of [
    ["as wide", [[20, 60, 210, 150], isWide, [4, 6, 40, 16], [4, 40, 20, 20], [4, 80, 60, 16]], [[30, 120, 210, 260], isWide, [24, 12, 40, 16], [14, 80, 30, 30], [4, 160, 120, 16]]],
    ["as high", [[20, 60, 150, 210], isWide, [6, 4, 16, 40], [40, 4, 20, 20], [80, 4, 16, 60]], [[30, 120, 260, 210], isWide, [12, 24, 16, 40], [80, 14, 30, 30], [160, 4, 16, 120]]],
  ]) {
    const { phone: small, desktop: large, out: s } = await convert(pageWith(panel(...one)), wideWith(panel(...two)));
    assert.deepEqual(s.errors, []);
    const laid = studioLayout(s.trees[0], small.screen.slice(2));
    for (const part of ["Panel", "Column", "Chip", "Dot", "Bar"]) near(laid.get(part).box, by(small, part).box, 0.05, `${name} ${part}`);
    // The dot is a block: its size is right on both pages, by its other side.
    near(studioLayout(s.trees[0], large.screen.slice(2)).get("Dot").box.slice(2), [30, 30], 0.5, name);
    for (const part of ["Chip", "Dot", "Bar"]) assert.ok([...find(s, part).props.Size.udim2, ...find(s, part).props.Position.udim2].every((n, k) => k % 2 === 1 || Math.abs(n) <= 1), `${name} ${part}`);
    const said = s.listed.filter(({ what }) => /is built/.test(what)).map(({ element, what }) => [element, what]);
    assert.deepEqual(said, [["Chip, Dot", "is built up to 20 px from its place on the desktop page"], ["Bar", name === "as wide" ? "is built 60x16 px on the desktop page's screen, where the page has it 120x16" : "is built 16x60 px on the desktop page's screen, where the page has it 16x120"]]);
  }
});

test("a pattern in a picture that is drawn in another size than on the desktop page comes first, with how much", { skip }, async () => {
  /** Two layers, so it is a picture. `px`: how coarse they are. */
  const plate = (grow, px, more = "") => `<div data-ui="Late" data-live style="left:300px;top:20px;width:${120 * grow}px;font:400 20px/1.5 Fredoka One">words in several lines here</div>
    <div data-ui="Plate" style="left:20px;top:20px;width:${120 * grow}px;height:${90 * grow}px"></div><style>[data-ui=Plate]{background:repeating-linear-gradient(120deg,#fff3 0 ${px / 2}px,#0000 ${px / 2}px ${px}px),${DOTS} 1px 1px/${px}px ${px}px;${more}}</style>`;
  const layers = "2 layers of its background repeat, so it is a picture, not a tile";
  const todo = `${apart}: then each is a tile and keeps its size. Or draw the pattern the same share of the element on both pages`;
  const said = async (...there) => (await convert(pageWith(plate(1, 20)), wideWith(plate(...there)))).out.listed;
  const [first] = await said(1.7, 20);
  assert.deepEqual(first, { element: "Plate", what: `its pattern is drawn 1.7x larger than on the desktop page: ${layers}`, todo });
  assert.equal((await said(1.7, 68))[0].what, `its pattern is drawn 2x smaller than on the desktop page: ${layers}`);
  // As coarse there: only what it is, after what the player sees.
  const same = await said(1.5, 30);
  assert.deepEqual([same.length > 1, same.filter(({ element }) => element === "Plate")], [true, [{ element: "Plate", what: layers, todo: apart }]]);
  // Two that are stretched by another number each are one line.
  const bars = (...wide) => wide.map((w, k) => `<div data-ui="Bar${k + 1}" style="left:20px;top:${20 + 70 * k}px;width:${w}px;height:40px;clip-path:ellipse();background:${STRIPES}"></div>`).join("");
  const [both] = (await convert(pageWith(bars(100, 100)), wideWith(bars(150, 250)))).out.listed;
  assert.deepEqual([both.element, both.what, both.elements.length], ["Bar1, Bar2", "its pattern is drawn in another size or shape than on the desktop page, by up to 2.5x", 2]);
  // One repeating layer in a shape that makes it a picture.
  const [cut] = (await convert(...[[pageWith, 1], [wideWith, 1.7]].map(([write, grow]) => write(`<div data-ui="Plate" style="left:20px;top:20px;width:${120 * grow}px;height:${90 * grow}px;clip-path:ellipse();background:${STRIPES}"></div>`)))).out.listed;
  assert.deepEqual(cut, { element: "Plate", what: "its pattern is drawn 1.7x larger than on the desktop page", todo: "draw the pattern the same share of the element on both pages, or in an element of its own with nothing else to cut" });
});

test("a border that is a large part of a small element is said with its px", { skip }, async () => {
  const dot = (name, size, border, colour = "#000") => `<i data-ui="${name}" style="left:${name === "A" ? 20 : 300}px;top:20px;width:${size}px;height:${size}px;border:${border}px solid ${colour}"></i>`;
  const said = async (here, there) => (await convert(pageWith(here), wideWith(there))).out.listed;
  const todo = "make both pages alike, or change it there from a script";
  assert.deepEqual(await said(dot("A", 24, 3), dot("A", 48, 2)), [{ element: "A", what: "looks different to the player on the desktop page: its border is 2 px there and 6 px built, on 48 px", todo }]);
  assert.deepEqual(await said(dot("A", 24, 3) + dot("B", 30, 4), dot("A", 48, 2) + dot("B", 60, 2)), [{
    element: "A, B", elements: ["A: looks different to the player on the desktop page: its border is 2 px there and 6 px built, on 48 px", "B: looks different to the player on the desktop page: its border is 2 px there and 8 px built, on 60 px"],
    what: "looks different to the player on the desktop page: the border of small parts is off by up to 6 px", todo,
  }]);
  // A small share of a large one, and one that has only another colour.
  assert.deepEqual((await said(dot("A", 120, 3), dot("A", 240, 3))).map(({ what }) => what), [`${LOOKS} (border)`]);
  assert.deepEqual((await said(dot("A", 24, 3), dot("A", 48, 6, "#fff"))).map(({ what }) => what), [`${LOOKS} (border)`]);
});

test("a picture with fewer px than its box on the desktop page is listed as soft", { skip }, async () => {
  const rings = (px) => `repeating-radial-gradient(#fe9 0 ${px}px,#da5 ${px}px ${2 * px}px)`;
  const band = (w, h, look) => `<div data-ui="Band" style="left:2px;top:200px;width:${w}px;height:${h}px;background:${look};clip-path:polygon(0 5px,5px 5px,5px 0,100% 0,100% 100%,0 100%)"></div>`;
  const { out: s } = await convert(pageWith(band(700, 90, rings(3))), wideWith(band(1120, 144, rings(4.8))));
  assert.deepEqual([s.errors, s.listed], [[], [{ element: "Band", what: "its picture is 1024 px for 1120 px on the desktop page: it looks soft there", todo: "make it of smaller parts, or draw it with plain CSS: Roblox keeps 1024 px a side" }]]);
  // Large enough there; and one colour that is stretched in the middle has its ends' px.
  assert.deepEqual((await convert(pageWith(band(400, 90, rings(3))), wideWith(band(800, 180, rings(6))))).out.listed, []);
  assert.deepEqual((await convert(pageWith(band(330, 40, "#fe9")), wideWith(band(1200, 60, "#fe9")))).out.listed, []);
  // The page's own file.
  const icon = (w) => `<img data-ui="Icon" src="data:image/png;base64,${encodePng(8, 8, Buffer.from(Array.from({ length: 64 }, (_, k) => [k, 200 - k, 9, 255]).flat())).toString("base64")}" style="left:9px;top:9px;width:${w}px;height:${w}px">`;
  const { out: small8 } = await convert(pageWith(icon(8)), wideWith(icon(20)));
  assert.deepEqual([small8.errors, small8.listed], [[], [{ element: "Icon", what: "its picture is 8 px for 20 px on the desktop page: it looks soft there", todo: "give the page a larger file" }]]);
  // One with round corners is cut from the page, 3 times as large as it is there: its file has px enough.
  const photo = encodePng(200, 200, Buffer.from(Array.from({ length: 40000 }, (_, k) => [k % 200, Math.floor(k / 200), 9, 255]).flat())).toString("base64");
  const face = (w) => `<img data-ui="Icon" src="data:image/png;base64,${photo}" style="left:9px;top:9px;width:${w}px;height:${w}px;border-radius:30%">`;
  const { out: cut } = await convert(pageWith(face(40)), wideWith(face(160)));
  assert.deepEqual([cut.errors, cut.listed], [[], [{ element: "Icon", what: "its picture is 120 px for 160 px on the desktop page: it looks soft there", todo: "draw it nearer to its desktop size on the phone page" }]]);
});

test("the gaps of a tilted bar are as wide as Studio draws them, half a px larger on every side of a box", { skip }, async () => {
  const bar = (tilt, gap, { size = 1, last = "", ui = false } = {}) => {
    const cell = (k, more = "") => `<i ${ui ? `data-ui="Cell${k}"` : ""} style="position:absolute;left:${(2 + k * (10 + gap)) * size}px;top:${2 * size}px;width:${10 * size}px;height:${6 * size}px;background:#e33;${more}"></i>`;
    return `<div data-ui="Bar" style="left:${40 * size}px;top:${40 * size}px;width:${40 * size}px;height:${10 * size}px;background:#222;transform:rotate(${tilt}deg)">${cell(0)}${cell(1)}${cell(2, last)}</div>`;
  };
  const cells = (result, screen) => {
    const boxes = layout(result.trees[0], screen);
    const [bx, by] = boxes.get("Bar");
    return parts(find(result, "Bar")).map(({ key }) => boxes.get(key)).map(([x, y, w, h]) => [x - bx, y - by, w, h]);
  };
  const same = [[2, 2, 10, 6], [13, 2, 10, 6], [24, 2, 10, 6]];
  const drawn = [[2, 2, 9.5, 6], [13.5, 2, 9, 6], [24.5, 2, 9.5, 6]];
  for (const [tilt, want] of [[0, same], [-4, drawn]]) {
    // With no name they are a share of the bar; with one, each has its place on both pages.
    for (const ui of [false, true]) {
      const { out: s } = await convert(pageWith(bar(tilt, 1, { ui })), wideWith(bar(tilt, 1, { ui, size: 2 })));
      assert.deepEqual([s.errors, s.listed.filter(({ what }) => /gap/.test(what))], [[], []]);
      cells(s, [750, 369]).forEach((box, k) => near(box, want[k], 0.05, `${tilt} ${ui} ${k}`));
      // The half px is one on a larger screen too.
      const [, middle] = cells(s, [1280, 720]);
      near([middle[2]], [tilt === 0 ? 20 : 19], 0.3, `${tilt} ${ui} desktop`);
    }
  }
  // A box with another at one side alone gives up half a px there, on the desktop page too, in a bar that changes shape.
  const row = (bw, bh, boxes) => `<div data-ui="Bar" style="left:40px;top:40px;width:${bw}px;height:${bh}px;background:#222;transform:rotate(-4deg)">${boxes.map(([x, w], k) => `<i data-ui="Cell${k}" style="position:absolute;left:${x}px;top:${bh / 5}px;width:${w}px;height:${(bh * 3) / 5}px;background:#e33"></i>`).join("")}</div>`;
  const { out: uneven } = await convert(pageWith(row(40, 10, [[2, 10], [13, 10], [24, 10]])), wideWith(row(60, 20, [[3, 15.4], [19.5, 15], [35.5, 15.4]])));
  const ends = (screen) => cells(uneven, screen).map(([x, , w]) => [x, x + w]);
  ends([750, 369]).forEach((edges, k) => near(edges, [[2, 11.5], [13.5, 22.5], [24.5, 34]][k], 0.05, `one side ${k}`));
  ends([1280, 720]).forEach((edges, k) => near(edges, [[3, 17.9], [20, 34], [36, 50.9]][k], 0.35, `one side ${k}, desktop`));
  // Boxes that touch stay so, and what is far away changes nothing.
  for (const gap of [0, 3]) cells(await small(bar(-4, gap)), [750, 369]).forEach((box, k) => near(box, [2 + k * (10 + gap), 2, 10, 6], 0.05, `gap ${gap}`));
  // One with a border or round corners keeps its size: only what is beside it gives way.
  const s = await small(bar(-4, 2, { last: "border-radius:2px" }));
  cells(s, [750, 369]).forEach((box, k) => near(box, [[2, 2, 9.5, 6], [14.5, 2, 9, 6], [26, 2, 10, 6]][k], 0.05, "round"));
  assert.deepEqual(s.listed, []);
  // Where a picture beside it ends isn't known.
  const cut = await small(bar(-4, 1, { ui: true, last: "clip-path:circle(40%)" }));
  near(cells(cut, [750, 369])[1], [13.5, 2, 9.5, 6], 0.05, "picture");
  assert.deepEqual(cut.listed.filter(({ what }) => /gap/.test(what)), []);
  const gaps = async (...of) => (await small(bar(...of))).listed.map(({ element, what }) => `${element}: ${what}`);
  assert.deepEqual(await gaps(0, 0.5), []);
  assert.deepEqual(await gaps(-4, 1, { ui: true, last: "border-radius:2px" }), ["Cell1: its gap to Cell2 is tilted, and drawn 0.5 px wide"]);
  assert.deepEqual(await gaps(-4, 0.5, { ui: true }), ["Cell0, Cell1: its gap to what is beside it is tilted, and drawn 0.5 px wide"]);
});

/** How large a tile of a label is on a screen, as Studio draws it. */
function tileOn(result, key, screen) {
  const [, , w, h] = studioLayout(result.trees[0], screen).get(key).box;
  const [xs, xo, ys, yo] = find(result, key).props.TileSize.udim2;
  return [xs * w + xo, ys * h + yo];
}

test("a pattern in a block, and one in a part of it, is as coarse on the desktop page as there", { skip }, async () => {
  const card = (w, h, stripes = STRIPES) => `<div data-ui="Card" style="left:20px;top:20px;width:${w}px;height:${h}px;background:#222"><div data-ui="Band" style="position:absolute;left:10%;top:20%;width:80%;height:50%;background:${stripes}"></div></div>
    <div data-ui="Plate" style="left:20px;top:200px;width:${w}px;height:${h}px;background:${stripes}"></div>`;
  const { out: same } = await convert(pageWith(card(200, 60)), wideWith(card(300, 90)));
  assert.deepEqual([same.errors, same.listed], [[], []]);
  const { out: larger } = await convert(pageWith(card(200, 60)), wideWith(card(300, 90, "repeating-linear-gradient(-45deg,#fff 0 8px,#ddd 8px 16px)")));
  assert.deepEqual([larger.errors, larger.listed], [[], []]);
  for (const key of ["Band/Art", "Plate/Art"]) {
    near([...tileOn(same, key, [750, 369]), ...tileOn(same, key, [1280, 720])], Array(4).fill(16.9706), 0.05, key);
    near([...tileOn(larger, key, [750, 369]), ...tileOn(larger, key, [1280, 720])], [16.9706, 16.9706, 22.6274, 22.6274], 0.3, key);
  }
});

test("a live fill's stripes are as coarse on the desktop page as there", { skip }, async () => {
  const { out } = await convert(pageWith(live(STRIPES)), wideWith(live(STRIPES, { w: 162, track: 270, h: 45 })));
  assert.deepEqual([out.errors, out.listed], [[], []]);
  near([...tileOn(out, "Fill/Art/Tile", [750, 369]), ...tileOn(out, "Fill/Art/Tile", [1280, 720])], Array(4).fill(16.9706), 0.15);
});

test("a pattern that no line through both pages fits keeps the phone page's share, and is listed", { skip }, async () => {
  const bar = (w, h, look) => `<div data-ui="Bar" style="left:20px;top:20px;width:${w}px;height:${h}px;background:${look}"></div>`;
  const stripes = (px) => `repeating-linear-gradient(90deg,#fff 0 ${px / 2}px,#ddd ${px / 2}px ${px}px)`;
  for (const [what, wide, line, here = 200] of [
    ["none there", bar(300, 60, "#0a0"), /its pattern isn't on the desktop page/],
    ["the bar is as wide there, its stripes aren't", bar(200, 60, stripes(24)), /^its pattern is stretched, 0.5x as wide and 1x as high as on the desktop page: no size fits both/],
    ["and it is built a part of a px wider", bar(150.05, 60, stripes(36)), /^its pattern is stretched, 0.33x as wide and 1x as high as on the desktop page: no size fits both/, 150.05],
    ["it would have no size on a small phone", bar(212, 60, stripes(90)), /^its pattern is stretched, 0.14x as wide and 1x as high as on the desktop page: no size fits both/],
  ]) {
    const { out } = await convert(pageWith(bar(here, 40, stripes(12))), wideWith(wide));
    assert.deepEqual(out.errors, [], what);
    assert.match(whats(out, "Bar").join(), line, what);
    near([...tileOn(out, "Bar/Art", [750, 369])], [12, 40], 0.1, what);
    for (const { name, size } of SCREENS) assert.ok(tileOn(out, "Bar/Art", size).every((px) => px > 0), `${what}: ${name}`);
  }
});

test("a hidden element's pattern is listed", { skip }, async () => {
  const s = await small(`<div data-ui="A" style="visibility:hidden;width:120px;height:40px;background:${STRIPES}"></div>`);
  assert.match(whats(s, "A").join(), /its pattern: it is hidden/);
});

test("a tile of its own reaches no round corner; a square one in it does", { skip }, async () => {
  const look = (more) => `width:120px;height:40px;border-radius:12px;overflow:hidden;background:${more};${FONT}`;
  const own = await small(`<div data-ui="Bar" style="${look(STRIPES)}">7</div>`);
  assert.deepEqual([own.errors, own.listed, find(own, "Bar").class, helper(find(own, "Bar/Art"), "UICorner")], [[], [], "Frame", { CornerRadius: { udim: [0.3, 0] } }]);
  const square = await small(`<div data-ui="Bar" class="b" style="${look("#f00")}">7</div>`, `.b::before{content:"";position:absolute;inset:0;background:${STRIPES}}`);
  assert.deepEqual([square.errors, find(square, "Bar").class, helper(find(square, "Bar_Before/Art"), "UICorner")], [[], "CanvasGroup", undefined]);
});

test("a live bar's stripes don't stretch", { skip }, async () => {
  const s = await small(live(STRIPES));
  const [holder, tile] = [find(s, "Fill/Art"), find(s, "Fill/Art/Tile")];
  assert.deepEqual([s.errors, s.listed, holder.class, holder.props.ClipsDescendants, tile.class], [[], [], "Frame", true, "ImageLabel"]);
  assert.deepEqual([tile.props.SizeConstraint, tile.props.Size, tile.props.AnchorPoint, tile.children], [{ enum: "Enum.SizeConstraint.RelativeYY" }, { udim2: [6, 0, 1, 0] }, { v2: [0, 0.5] }, []]);
  near(tile.props.TileSize.udim2, [16.9706 / 180, 0, 16.9706 / 30, 0], 0.0001);
  for (const share of [0.3, 0.6, 1]) {
    const [hole, all180] = boxesOf(filled(s, share), "Fill/Art", "Fill/Art/Tile");
    near([...hole, ...all180], [20, 20, 180 * share, 30, 20, 20, 180, 30], 0.05, `at ${share}`);
  }
  // From the right, and from the bottom; round, and tilted, what cuts is a CanvasGroup.
  const right = await small(live(STRIPES, { more: "left:auto;right:0;" }));
  near(boxesOf(filled(right, 0.3), "Fill/Art/Tile")[0], [20, 20, 180, 30], 0.05);
  const up = await small(live(STRIPES, { w: 30, track: 30, h: 120, more: "height:60px;top:auto;bottom:0;" }));
  assert.deepEqual(find(up, "Fill/Art/Tile").props.SizeConstraint, { enum: "Enum.SizeConstraint.RelativeXX" });
  near(boxesOf(filled(up, 0.3, 1), "Fill/Art/Tile")[0], [20, 20, 30, 120], 0.05);
  const round = await small(live(STRIPES, { more: "border-radius:9px;" }));
  assert.deepEqual([find(round, "Fill/Art").class, helper(find(round, "Fill/Art"), "UICorner")], ["CanvasGroup", { CornerRadius: { udim: [0.3, 0] } }]);
  assert.equal(find(await small(live(STRIPES, { bar: "transform:rotate(-4deg);" })), "Fill/Art").class, "CanvasGroup");
  // A tile that is longer than the fill is now, and not than the full one; upright too. As long as the full one it is a picture.
  const wide = "repeating-linear-gradient(-45deg,#fff 0 12px,#ddd 12px 24px)";
  const little = await small(live(wide, { w: 30 }));
  assert.deepEqual([little.errors, little.listed], [[], []]);
  near(find(little, "Fill/Art/Tile").props.TileSize.udim2, [33.9411 / 180, 0, 33.9411 / 30, 0], 0.0001);
  near(boxesOf(filled(little, 0.6), "Fill/Art/Tile")[0], [20, 20, 180, 30], 0.05);
  const low = await small(live(wide, { w: 30, track: 30, h: 180, more: "height:30px;top:auto;bottom:0;" }));
  near(find(low, "Fill/Art/Tile").props.TileSize.udim2, [33.9411 / 30, 0, 33.9411 / 180, 0], 0.0001);
  assert.equal(find(await small(live("repeating-linear-gradient(-45deg,#fff 0 80px,#ddd 80px 160px)", { w: 30 })), "Fill/Art/Tile"), undefined);
  // Stripes of a ::before all over the fill.
  const over = await small(live("#0a0").replace("<i ", '<i class="f" '), `.f::before{content:"";position:absolute;inset:0;background:${STRIPES}}`);
  near(boxesOf(filled(over, 0.3), "Fill_Before/Art", "Fill_Before/Art/Tile").flat(), [20, 20, 54, 30, 20, 20, 180, 30], 0.05);
  // Over a gradient, written in one `background:`: that one stays on the frame.
  for (const [look, size] of [["repeating-linear-gradient(-45deg,#fff6 0 6px,#0000 6px 12px)", 16.9706], ["radial-gradient(#fff6 2px,#0000 2px) 0 0/8px 8px", 8]]) {
    const layered = await small(live(`${look},linear-gradient(#5fe,#0a6)`));
    assert.deepEqual([layered.errors, layered.listed, helper(find(layered, "Fill"), "UIGradient")], [[], [], helper(find(await small(live("linear-gradient(#5fe,#0a6)")), "Fill"), "UIGradient")], look);
    near(find(layered, "Fill/Art/Tile").props.TileSize.udim2, [size / 180, 0, size / 30, 0], 0.0001);
    near(boxesOf(filled(layered, 0.3), "Fill/Art", "Fill/Art/Tile").flat(), [20, 20, 54, 30, 20, 20, 180, 30], 0.05, look);
  }
});

const ENDS = ["Left", "Middle", "Right"].map((name) => `Fill/Art/${name}`);

test("a slanted live bar is sliced", { skip }, async () => {
  for (const look of ["#1fc46a", "linear-gradient(90deg,#1fc46a,#0a9)"]) {
    const s = await small(live(look, { more: "transform:skewX(-9deg);" }));
    const labels = ENDS.map((key) => find(s, key).props);
    assert.deepEqual([s.errors, find(s, "Fill/Art").class, find(s, "Fill/Art").props.ClipsDescendants, new Set(labels.map(({ Image }) => Image)).size], [[], "Frame", true, 1], look);
    assert.deepEqual(helper(find(s, "Fill/Art"), "UIListLayout"), {
      FillDirection: { enum: "Enum.FillDirection.Horizontal" }, HorizontalAlignment: { enum: "Enum.HorizontalAlignment.Left" }, SortOrder: { enum: "Enum.SortOrder.LayoutOrder" },
    });
    assert.deepEqual(helper(find(s, "Fill/Art/Middle"), "UIFlexItem"), { FlexMode: { enum: "Enum.UIFlexMode.Fill" } });
    // The parts of the picture, side by side.
    const [left, middle, right] = labels.map(({ ImageRectOffset, ImageRectSize }) => [ImageRectOffset.v2[0], ImageRectSize.v2[0]]);
    assert.deepEqual([left[0], middle, right[0]], [0, [left[1], 16], left[1] + 16], look);
    // The ends are as wide as on the page at every length, and the middle takes the rest.
    for (const share of [1, 0.6, 0.3]) {
      const [art, l, m, r] = boxesOf(filled(s, share), "Fill/Art", ...ENDS);
      near([l[2], r[2], l[0], m[0], r[0] + r[2]], [left[1] / 3, right[1] / 3, art[0], l[0] + l[2], art[0] + art[2]], 0.05, `${look} at ${share}`);
      near([l[3], m[3], r[3]], [30, 30, 30], 0.05);
    }
  }
});

test("a slanted live bar can run empty", { skip }, async () => {
  const ten = "transform:skewX(-9deg);border-radius:5px;";
  const s = await small(live("#1fc46a", { w: 180, more: ten }));
  const { Size, Position } = find(s, "Fill/Art").props;
  assert.deepEqual([Size.udim2[1], Size.udim2[3], Position.udim2[1], Position.udim2[3]], [0, 0, 0, 0]);
  assert.deepEqual(find(s, "Fill").children.concat(find(s, "Fill/Art").children).filter((kid) => /SizeConstraint|AspectRatio/.test(kid.class)), []);
  const full = boxesOf(filled(s, 1), "Fill/Art")[0][2];
  assert.ok(full > 182 && full < 186, `${full}`);
  near([boxesOf(filled(s, 0.05), "Fill/Art")[0][2], boxesOf(filled(s, 0), "Fill/Art")[0][2]], [full * 0.05, 0], 0.01);
  const ends = [0, 2].reduce((sum, k) => sum + boxesOf(filled(s, 1), ENDS[k])[0][2], 0);
  assert.deepEqual(s.listed, [{ element: "Fill", what: `below ${Math.ceil((ends / full) * 100)} % its right end is cut off upright`, todo: "give the fill upright ends, or accept it" }]);
  const right = await small(live("#1fc46a", { more: `${ten}left:auto;right:0;` }));
  assert.deepEqual([helper(find(right, "Fill/Art"), "UIListLayout").HorizontalAlignment, /its left end/.test(right.listed[0].what)], [{ enum: "Enum.HorizontalAlignment.Right" }, true]);
  // Too short for both ends, the start of it is what shows.
  const [art, l, , r] = boxesOf(filled(right, 0.05), "Fill/Art", ...ENDS);
  near([r[0] + r[2], l[0] + l[2]], [art[0] + art[2], r[0]], 0.05);
  const tilted = await small(live("#1fc46a", { bar: "transform:rotate(-4deg);", more: ten }));
  assert.deepEqual([find(tilted, "Fill/Art").class, find(tilted, "Fill/Art").props.ClipsDescendants], ["CanvasGroup", undefined]);
});

test("the cut end of a sliced fill is listed only when it isn't upright already", { skip }, async () => {
  const gloss = "linear-gradient(rgba(255,255,255,.5),rgba(255,255,255,0) 50%),linear-gradient(#5fe,#0a6)";
  // One end leans, by 9 px of 180, and the other is upright.
  const leans = (shape, more = "") => small(live("#1fc46a", { more: `clip-path:polygon(${shape});${more}` }));
  const [atRight, atLeft] = ["0 0,100% 0,95% 100%,0 100%", "5% 0,100% 0,100% 100%,0 100%"];
  const fromRight = "left:auto;right:0;";
  for (const s of [await small(live(gloss)), await small(live(gloss, { more: "width:60.3%;" })), await small(live(gloss, { more: fromRight })), await leans(atLeft), await leans(atRight, fromRight)]) {
    assert.deepEqual([s.errors, s.listed, find(s, "Fill/Art/Middle").class], [[], [], "ImageLabel"]);
  }
  for (const [s, end] of [[await leans(atRight), "right"], [await leans(atLeft, fromRight), "left"]]) assert.match(whats(s, "Fill").join(), new RegExp(`^below \\d+ % its ${end} end is cut off upright$`));
});

test("a shape that is wider on the desktop page is sliced too, and one that can't be is stretched", { skip }, async () => {
  const tab = (w, h, look) => `<div data-ui="Tab" style="width:${w}px;height:${h}px;background:#07f;clip-path:${look}"></div>`;
  const cut = "polygon(10px 0,calc(100% - 10px) 0,100% 100%,0 100%)";
  const { out: wider } = await convert(pageWith(tab(150, 30, cut)), wideWith(tab(400, 30, cut)));
  assert.deepEqual([wider.errors, wider.listed], [[], []]);
  for (const [screen, w] of [[[750, 369], 150], [[1280, 720], 400]]) {
    const [art, l, m, r] = boxesOf(studioLayout(wider.trees[0], screen), "Tab/Art", "Tab/Art/Left", "Tab/Art/Middle", "Tab/Art/Right");
    near([art[2], l[2] + m[2] + r[2]], [w, w], 0.6);
    near([l[2], r[2]], [10, 10], 0.5);
  }
  const { out: kept } = await convert(pageWith(tab(150, 30, "ellipse()")), wideWith(tab(400, 30, "ellipse()")));
  assert.deepEqual([kept.errors, kept.listed], [[], [{ element: "Tab", what: "its picture is stretched, 2.7x as wide as it should be for its height: its shape changes between the pages", todo: "keep its shape on both pages, or draw it with plain CSS" }]]);
  near(boxesOf(studioLayout(kept.trees[0], [1280, 720]), "Tab/Art")[0].slice(2), [400, 30], 0.6);
  // A script makes this one shorter: it can't keep its shape.
  const fill = await small(live("#1fc46a", { more: "clip-path:ellipse();" }));
  assert.match(whats(fill, "Fill").join(), /its picture is squeezed as the fill gets shorter/);
});

test("a faded tile and faded slices", { skip }, async () => {
  const s = await small(live("#1fc46a", { more: "transform:skewX(-9deg);opacity:.5;" }));
  assert.deepEqual(ENDS.map((key) => find(s, key).props.ImageTransparency), [0.5, 0.5, 0.5]);
  const tile = (look) => small(`<div data-ui="A" style="width:120px;height:40px;opacity:.5;background:${look}"></div>`);
  assert.deepEqual([find(await tile(STRIPES), "A").class, find(await tile(STRIPES), "A/Art").props.ImageTransparency], ["Frame", 0.5]);
  // Over a colour they fade as one.
  const both = await tile(`${STRIPES} #f00`);
  assert.deepEqual([find(both, "A").class, find(both, "A").props.GroupTransparency, find(both, "A/Art").props.ImageTransparency], ["CanvasGroup", 0.5, undefined]);
});

test("every animation at rest in one picture is listed", { skip }, async () => {
  const s = await small(`<div data-ui="Gem" style="width:60px;height:60px;clip-path:inset(0);background:#07f"><p style="margin:0"><i class="spin" style="position:absolute;left:9px;top:9px;width:20px;height:20px;background:#fff"></i></p></div>`, "@keyframes spin{to{transform:rotate(360deg)}}.spin{animation:spin 2s linear infinite}");
  assert.deepEqual([s.errors, s.listed.filter(({ what }) => /spin/.test(what))], [[], [{ element: "Gem_Spin", what: "the animation spin", todo: "at rest in the picture of Gem: to play it, give it a data-ui name" }]]);
});

test("letters over a block in a hidden element are listed too", { skip }, async () => {
  const s = await small(`<div data-ui="A" style="visibility:hidden;width:120px;height:40px;background:#f00;${FONT}">HELLO<i data-ui="B" style="position:absolute;left:0;top:0;width:60px;height:40px;background:#0f0"></i></div>`);
  const shown = await small(`<div data-ui="A" style="width:120px;height:40px;background:#f00;${FONT}"><i data-ui="B" style="display:block;width:60px;height:20px;margin-bottom:-20px;background:#0f0"></i>HELLO</div>`);
  const hidden = await small(`<div data-ui="A" style="visibility:hidden;width:120px;height:40px;background:#f00;${FONT}"><i data-ui="B" style="display:block;width:60px;height:20px;margin-bottom:-20px;background:#0f0"></i>HELLO</div>`);
  assert.deepEqual([whats(s, "A"), whats(shown, "A").length, whats(hidden, "A")], [[], 1, whats(shown, "A")]);
});

test("a list that opens at its end, and a part that CSS doesn't cut, on the desktop page alone", { skip }, async () => {
  const rows = Array.from({ length: 8 }, () => '<p style="margin:0;height:40px;flex:none;background:#0f0"></p>').join("");
  const list8 = (w, more) => `<div data-ui="List" style="width:${w}px;height:120px;overflow-y:scroll;display:flex;flex-direction:${more};background:#222">${rows}</div>`;
  const { out: ends } = await convert(pageWith(list8(200, "column")), wideWith(list8(400, "column-reverse")));
  assert.deepEqual(whats(ends, "List"), ["opens at its end on the desktop page, and at its start in Roblox", NO_BAR.what]);
  const card = (w, more) => `<div data-ui="Card" style="width:${w}px;height:60px;background:#222"><div data-ui="Box" style="width:100%;height:60px;overflow:hidden;${more}"><i data-ui="Dot" style="position:absolute;left:10px;top:50px;width:30px;height:30px;background:#0f0"></i></div></div>`;
  const { out: loose } = await convert(pageWith(card(200, "position:relative")), wideWith(card(400, "")));
  assert.deepEqual(whats(loose, "Dot"), ["isn't cut by Box on the desktop page, and is in Roblox"]);
  const { out: same } = await convert(pageWith(card(200, "")), wideWith(card(400, "")));
  assert.deepEqual(whats(same, "Dot"), ["isn't cut by Box on the page, and is in Roblox"]);
});

test("a box that runs over two lines is listed, on either page", { skip }, async () => {
  const text = (w, own, more = "") => `<p data-ui="Hl" style="margin:0;width:${w}px;${more}">Get <span style="${own}">double <b>coins</b> and gems</span> all week</p>`;
  const said = async (...of) => whats(await small(text(...of)), "Hl_Span");
  assert.deepEqual(await said(150, "background:#fc3"), ["its background runs over 2 lines, and is built as one box around both"]);
  assert.deepEqual(await said(90, "border:1px solid #c00"), ["its border runs over 3 lines, and is built as one box around all"]);
  for (const [w, own] of [[450, "background:#fc3"], [150, "color:#c00"], [150, "background:#fc3;display:inline-block"]]) assert.deepEqual(await said(w, own), [], own);
  // Both pages place this one: its box is the desktop page's there.
  const [one, two] = [text(300, "background:#fc3", "height:50px"), text(150, "background:#fc3", "height:200px")];
  assert.deepEqual(whats((await convert(pageWith(one), wideWith(two))).out, "Hl_Span").slice(0, 1), ["its background runs over 2 lines on the desktop page, and is built as one box around both"]);
});

test("what the browser draws by itself is listed: bullets, numbers, a bar, a first letter, a shadow root", { skip }, async () => {
  const list = (css, tag = "ul", item = "li") => `<${tag} data-ui="Notes" style="width:200px;margin:0;padding-left:30px;${css}"><${item}>New map</${item}></${tag}>`;
  const bullet = ["its bullet or number"];
  const said = async (html, css, name = "Notes_Li") => whats(await small(html, css), name);
  assert.deepEqual(await said(list("")), bullet);
  assert.deepEqual(await said(list("", "ol")), bullet);
  assert.deepEqual(await said(list(`list-style:none;list-style-image:url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='9' height='9'><path d='M0 0H9V9z'/></svg>")`.replaceAll('"', "&quot;"))), bullet);
  assert.deepEqual(await said("<details data-ui=\"More\" open><summary>More</summary>inside</details>", "", "More_Summary"), bullet);
  assert.deepEqual(await said(list("list-style:none")), []);
  assert.deepEqual(await said(list(""), 'li::marker{content:""}'), []);
  assert.deepEqual(await said(list(""), "li{display:flex}"), []);
  // A picture of the whole list has them, one of an item's own box doesn't.
  assert.deepEqual((await small(`<div data-ui="Pic" style="width:90px;height:60px;clip-path:inset(0);background:#07f"><ul style="margin:0"><li><i style="display:block;width:20px;height:9px;background:#fff"></i></li></ul></div>`)).listed, []);
  assert.deepEqual(await said(list(""), "li{background:radial-gradient(#fff,#ccc)}"), bullet);

  const bar = await small('<div data-ui="Xp" style="width:200px;height:20px"><progress value="60" max="100">60 %</progress></div><meter data-ui="Hp" value="0.6"></meter>');
  assert.deepEqual(bar.listed, [
    { element: "Xp_Progress", what: "a <progress>", todo: "draw it as a track with a data-live fill" },
    { element: "Hp", what: "a <meter>", todo: "draw it as a track with a data-live fill" },
  ]);

  const first = (css) => said('<div data-ui="A">Hello</div>', css, "A");
  assert.deepEqual(await first("[data-ui=A]::first-letter{font-size:30px}"), ["its ::first-letter"]);
  assert.deepEqual(await first("[data-ui=A]::first-letter{float:left}"), ["its ::first-letter"]);
  assert.deepEqual(await first("[data-ui=A]{font-size:30px;float:left;background:#fc3;text-transform:uppercase}"), []);
  assert.deepEqual(await said('<x-card data-ui="Card" style="display:block;width:90px;height:40px"></x-card><script>document.querySelector("x-card").attachShadow({ mode: "open" }).innerHTML = "<b>hi</b>"</script>', "", "Card"), ["what is in its shadow root"]);
});

test("a scale that differs by side is listed for letters, borders and corners", { skip }, async () => {
  const box = (css, inside = "") => `<div data-ui="A" style="width:100px;height:40px;background:#fc3;${css}">${inside}</div>`;
  const said = async (html) => whats(await small(html), "A");
  assert.deepEqual(await said(box("transform:scaleY(1.6)", "WIN")), ["its letters are stretched"]);
  assert.deepEqual(await said(box("scale:.5 1;border:6px solid #c00;border-radius:12px")), ["its border and corners are stretched"]);
  assert.deepEqual(await said(box("transform:scaleX(.6);border-radius:9px")), ["its corners are stretched"]);
  for (const css of ["transform:scale(1.6)", "transform:rotate(9deg) scale(1.6)", "transform:scaleX(-1)"]) assert.deepEqual((await said(box(`${css};border-radius:9px`, "WIN"))).filter((what) => /stretched/.test(what)), [], css);
  // A plain box has nothing that a scale spoils, a lean has its own remark, and what is scaled back is right.
  assert.deepEqual(await said(box("transform:scaleX(.6)")), []);
  assert.doesNotMatch((await said(box("transform:skewX(-20deg)", "WIN"))).join(), /stretched/);
  const back = await small(`<div data-ui="A" style="width:100px;height:40px;background:#fc3;transform:scaleX(.5)"><b data-ui="B" style="display:block;transform:scaleX(2)">WIN</b></div>`);
  assert.deepEqual(back.listed, []);
});

test("lists that scroll and show no bar are one line, with what a script can set", { skip }, async () => {
  const { out: s } = await convert(pageWith(["Bag", "Shop"].map((name, k) => list(`margin-left:${230 * k}px`, '<div style="height:300px;background:#00f"></div>').replace("List", name)).join("")));
  assert.deepEqual([s.errors, s.listed], [[], [{ element: "Bag, Shop", ...NO_BAR }]]);
});

test("a part that only the desktop page has is drawn hidden on the phone page: what to do about it leaves nothing listed", { skip }, async () => {
  const hint = (more) => `<div data-ui="Hint" style="left:300px;top:100px;width:60px;height:30px;background:#246;${more}"></div><div data-gui="Bag" style="left:300px;top:200px;width:90px;height:60px;background:#642;${more}"></div>`;
  const go = '<div data-ui="Go" style="left:20px;top:100px;width:60px;height:30px;background:#0a0"></div>';
  const todo = "draw it on the phone page too, with visibility: hidden, and show it from a script";
  assert.deepEqual((await convert(pageWith(go), wideWith(go + hint("")))).out.listed.map((one) => [one.what, one.todo]), [["only on the desktop page", todo]]);
  const { out: done } = await convert(pageWith(go + hint("visibility:hidden")), wideWith(go + hint("")));
  assert.deepEqual([done.errors, done.listed, find(done, "Hint").props.Visible, done.trees[1].props.Enabled], [[], [], false, false]);
});

test("a picture that a script swaps is listed, a fill's isn't", { skip }, async () => {
  const icon = (live) => `<svg ${live} data-ui="Icon" style="left:300px;top:100px;width:64px;height:64px" viewBox="0 0 48 48"><path d="M20 2h8v44h-8z" fill="#fc3"/><path d="M22 6h4v8h-4z" fill="#a50"/></svg>`;
  const swapped = { what: "its picture is cut to this drawing, so another one stretches in it", todo: "set ScaleType and Size when you swap it" };
  assert.deepEqual((await alone(icon("data-live"))).listed, [{ element: "Icon", ...swapped }]);
  assert.deepEqual((await alone(icon(""))).listed, []);
  const held = `<div data-ui="Slot" data-live style="left:300px;top:100px;width:80px;height:80px;background:#246">${icon("").replace(' data-ui="Icon"', "").replace("left:300px;top:100px;", "")}</div>`;
  assert.deepEqual((await alone(held)).listed, [{ element: "Slot_Icon", ...swapped }]);
  const fill = '<div data-ui="Bar" style="left:300px;top:100px;width:100px;height:20px;background:#222"><div data-ui="Fill" data-live style="width:60%;height:100%;background:repeating-radial-gradient(#fe9 0 3px,#da5 3px 6px)"></div></div>';
  assert.ok(!(await alone(fill)).listed.some(({ what }) => what === swapped.what));
  // A picture that fills its box isn't cut smaller: another one of that shape is right there.
  const photo = (w, h, css) => {
    const png = encodePng(w, h, Buffer.from(Array.from({ length: w * h }, (_, k) => [k % w, Math.floor(k / w), 9, 255]).flat())).toString("base64");
    return `<img data-live data-ui="Icon" src="data:image/png;base64,${png}" style="left:300px;top:100px;${css}">`;
  };
  const full = '<svg data-live data-ui="Icon" style="left:300px;top:100px;width:64px;height:64px" viewBox="0 0 48 48"><path d="M0 0h48v48h-48z" fill="#fc3"/><path d="M22 6h4v8h-4z" fill="#a50"/></svg>';
  for (const page of [photo(48, 48, "width:64px;height:64px"), photo(48, 48, "width:64px;height:64px;border-radius:50%"), photo(40, 24, "width:80px;height:48px"), full]) {
    const s = await alone(page);
    assert.deepEqual([s.errors, s.listed, Boolean(find(s, "Icon/Art"))], [[], [], true], page.replace(/base64,[^"]+/, ""));
  }
  assert.deepEqual((await alone(photo(40, 40, "width:80px;height:40px;object-fit:contain"))).listed, [{ element: "Icon", ...swapped }]);
});

test("a picture that the page keeps in sharp px is sharp in Roblox, and no larger file is asked for", { skip }, async () => {
  const png = encodePng(8, 8, Buffer.from(Array.from({ length: 64 }, (_, k) => [k, 200 - k, 9, 255]).flat())).toString("base64");
  const icon = (w, look) => `<img data-ui="Icon" src="data:image/png;base64,${png}" style="left:300px;top:100px;width:${w}px;height:${w}px;image-rendering:${look}">`;
  const mode = async (look) => {
    const { out: s } = await convert(pageWith(icon(40, look)), wideWith(icon(80, look)));
    assert.deepEqual(s.errors, []);
    return [find(s, "Icon/Art").props.ResampleMode, s.listed.length];
  };
  assert.deepEqual([await mode("pixelated"), await mode("auto")], [[{ enum: "Enum.ResamplerMode.Pixelated" }, 0], [undefined, 1]]);
  // Cut out of the page it is drawn 3 times as large, with smooth edges.
  const { out: round } = await convert(pageWith(icon(40, "pixelated;border-radius:30%")));
  assert.deepEqual([round.errors, find(round, "Icon/Art").props.ResampleMode], [[], undefined]);
});
