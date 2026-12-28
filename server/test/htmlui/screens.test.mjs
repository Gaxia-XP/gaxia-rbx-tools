import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withBrowser } from "../../lib/htmlui/browser.mjs";
import { convertPages } from "../../lib/htmlui/convert.mjs";
import { fitBlock, fitInside, fitPhone } from "../../lib/htmlui/fit.mjs";
import { loadFamilies } from "../../lib/htmlui/fonts.mjs";
import { readPage } from "../../lib/htmlui/read.mjs";
import { SCREENS, checkScreens, faultsOf, layout } from "../../lib/htmlui/screens.mjs";
import { fixture, pageWith, skip } from "./page.mjs";

const PAGE = [750, 369];
const near = (got, want, by) => got.forEach((n, k) => assert.ok(Math.abs(n - want[k]) <= by, `${got} is not ${want}`));

const placed = ({ Size, Position, AnchorPoint, aspect, min, max }) => ({
  props: { Size: { udim2: Size }, Position: { udim2: Position }, AnchorPoint: { v2: AnchorPoint } },
  helpers: [
    ...(aspect === null ? [] : [{ name: "UIAspectRatioConstraint", class: "UIAspectRatioConstraint", props: { AspectRatio: aspect }, children: [] }]),
    ...(min === null ? [] : [{ name: "UISizeConstraint", class: "UISizeConstraint", props: { MinSize: { v2: min }, ...(max && { MaxSize: { v2: max } }) }, children: [] }]),
  ],
});
/** A part of a tree. `more` is its class, more props and marks. */
const part = (key, fit, { class: className = "Frame", props = {}, ...marks } = {}, children = []) => {
  const { props: place, helpers } = placed(fit);
  return { key, name: key.split("/").at(-1), class: className, props: { ...place, BackgroundTransparency: 1, ...props }, ...marks, children: [...helpers.map((one) => ({ ...one, key: `${key}/${one.name}` })), ...children] };
};
const button = { class: "ImageButton" };
const filled = { props: { BackgroundTransparency: 0 } };
/** A label whose letters cover all of it on the phone page (gui works out their width). */
const label = (key, fit, textSize = 20, more = {}) => part(key, fit, { class: "TextLabel", props: { Text: "GO" }, textSize, letters: { width: Infinity, top: 0, height: 1 }, ...more });
/** The size that both pages give, with no smallest one: as a part of a fill has it. */
const freely = (here, there) => ({ ...fitBlock({ box: here, parent: PAGE }, { box: there, parent: [1280, 720] }), min: null });
/** One line of text that fills its element. */
const words = (name, textSize) => label(`${name}/Text`, fitInside([0, 0, 1, 1], [0, 0, 1, 1]), textSize);
function gui(name, children, props = {}) {
  const tree = { key: `//${name}`, name, class: "ScreenGui", props, children: [part(`//${name}/Root`, fitInside([0, 0, 1, 1], [0, 0, 1, 1]), {}, children)] };
  const boxes = layout(tree, PAGE);
  (function fill({ key, letters, children: kids }) {
    if (letters?.width === Infinity) letters.width = boxes.get(key).box[2] / boxes.get(key).box[3];
    kids.forEach(fill);
  })(tree);
  return tree;
}
const check = (...parts) => checkScreens([gui("Hud", parts)]);
/** What is said of the elements on one screen, without their numbers. */
const on = (found, screen) => found.filter((one) => one.screen === screen);
/** A block with the same px on both pages, so it doesn't shrink; its middle moves with the screen's width. */
const fixed = ([x, y, w, h]) => fitBlock({ box: [x, y, w, h], parent: PAGE }, { box: [((x + w / 2) / 750) * 1280 - w / 2, y, w, h], parent: [1280, 720] });

const families = loadFamilies(fixture("families"));
let page, done, closed;
before(async () => {
  if (skip) return;
  await new Promise((ready, failed) => {
    closed = withBrowser(async (browser) => {
      page = await browser.newPage({ width: 844, height: 390 });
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

test("the screens are ui lint's", () => {
  const source = readFileSync(new URL("../../../plugin/src/ui.lua", import.meta.url), "utf8");
  const [, presets] = /local SCREEN_PRESETS = \{\r?\n([\s\S]*?)\r?\n\}/.exec(source);
  const wanted = [...presets.matchAll(/name = "(\w+)", size = \{ (\d+), (\d+) \}/g)].map(([, name, w, h]) => ({ name, size: [Number(w), Number(h)] }));
  assert.equal(wanted.length, 7);
  assert.deepEqual(SCREENS, wanted);
});

test("layout agrees with Studio", () => {
  const dash = fitBlock({ box: [676, 281, 66, 66], parent: PAGE }, { box: [1153.7, 573.7, 102.3, 102.3], parent: [1280, 720] });
  const wide = { Size: [0.2, 0, 0.08, 0], Position: [0.4842, 0, 0, 5.93], AnchorPoint: [0.5, 0], aspect: 5.277, min: [170.4, 32.3], max: null };
  const boxes = layout(gui("Hud", [part("Dash", dash), part("Wide", wide)]), [640, 360]);
  near(boxes.get("Dash").box, [576.85, 280.04, 58.52, 58.52], 0.5);
  near(boxes.get("Wide").box, [224.71, 5.93, 170.35, 32.28], 0.5);
});

test("what is in a tilted part turns with it, around its middle", () => {
  const inside = part("In", fitInside([150, 0, 50, 100], [0, 0, 200, 100]), { props: { Rotation: 10 } });
  const boxes = layout(gui("Hud", [part("Card", fitInside([100, 100, 200, 100], [0, 0, ...PAGE]), { props: { Rotation: 90 } }, [inside])]), PAGE);
  near(boxes.get("Card").box, [100, 100, 200, 100], 0.01);
  // Its middle, 75 px right of the card's, is 75 px below it.
  near(boxes.get("In").box, [175, 175, 50, 100], 0.01);
  assert.deepEqual([boxes.get("Card").rotation, boxes.get("In").rotation], [90, 100]);
});

test("a side that is a share of the other side, and three parts side by side of which the middle one gives way", () => {
  const constraint = (axis) => ({ SizeConstraint: { enum: `Enum.SizeConstraint.${axis}` } });
  const at = (Size, anchor = [0, 0]) => ({ Size, Position: [anchor[0], 0, anchor[1], 0], AnchorPoint: anchor, aspect: null, min: null, max: null });
  const row = (side) => ({ key: `Row_${side}/List`, name: "UIListLayout", class: "UIListLayout", props: { HorizontalAlignment: { enum: `Enum.HorizontalAlignment.${side}` } }, children: [] });
  const three = (side) => [row(side), ...["Left", "Middle", "Right"].map((name) => {
    const isFlex = name === "Middle";
    const kid = part(`Row_${side}/${name}`, at(isFlex ? [0, 0, 1, 0] : [1 / 3, 0, 1, 0]), { props: isFlex ? {} : constraint("RelativeYY") });
    return isFlex ? { ...kid, children: [{ key: `Row_${side}/Flex`, name: "UIFlexItem", class: "UIFlexItem", props: {}, children: [] }] } : kid;
  })];
  // As Studio laid them out: a bar of 180x30 at 60 and 5 %, and an upright one of 30x120 at 30 %.
  for (const [w, side, want] of [[108, "Left", [0, 10, 98]], [9, "Left", [0, 10, 10]], [108, "Right", [0, 10, 98]], [9, "Right", [-11, -1, -1]]]) {
    const laid = layout(gui("Hud", [part(`Row_${side}`, fitInside([0, 0, w, 30], [0, 0, ...PAGE]), {}, three(side))]), PAGE);
    const boxes = ["Left", "Middle", "Right"].map((name) => laid.get(`Row_${side}/${name}`).box);
    near(boxes.map(([x]) => x), want, 0.01);
    near(boxes.flatMap(([, , width, height]) => [width, height]), [10, 30, Math.max(0, w - 20), 30, 10, 30], 0.01);
  }
  const fills = gui("Hud", [
    part("Low", fitInside([10, 10, 54, 30], [0, 0, ...PAGE]), {}, [part("Low/Tile", at([6, 0, 1, 0], [0, 0.5]), { props: constraint("RelativeYY") })]),
    part("Up", fitInside([100, 94, 30, 36], [0, 0, ...PAGE]), {}, [part("Up/Tile", at([1, 0, 4, 0], [0.5, 1]), { props: constraint("RelativeXX") })]),
  ]);
  const laid = layout(fills, PAGE);
  near([...laid.get("Low/Tile").box, ...laid.get("Up/Tile").box], [10, 10, 180, 30, 100, 10, 30, 120], 0.01);
});

test("text under 14 px, half a pixel allowed", () => {
  const line = (name, y, size) => part(name, fitPhone([300, y, 100, size * 1.2 + 0.5], PAGE), {}, [words(name, size)]);
  assert.deepEqual(check(line("A", 100, 17), line("B", 150, 16)), []);
  const found = check(line("A", 100, 17), line("B", 150, 16), line("C", 200, 15), line("D", 250, 15));
  assert.deepEqual(on(found, "phone_small"), [{ screen: "phone_small", what: "letters of 12.8 px, under 14: write 17 px on the phone page", elements: ["C", "D"], by: 1.2 }]);
  assert.deepEqual(found.map(({ screen }) => screen), ["phone_small"]);
  // One that is too small on the page itself is so on more screens, and each names the size that is enough on all.
  const tiny = check(line("E", 100, 13));
  assert.deepEqual(tiny.map(({ screen, what }) => [screen, /write (\d+)/.exec(what)[1]]), [["phone_small", "17"], ["vr", "17"], ["phone", "17"]]);
});

test("letters that their label is too narrow for", () => {
  // 100 px of words in a label as wide as them on the phone page and `wide` px on the desktop page: between the two it is a line.
  const line = (name, wide, size = 20) => label(`${name}/Text`, freely([300, 100, 100, 24], [512, 200, wide, 24]), size, { letters: { width: 100 / 24, top: 0, height: 1 } });
  const small = (...parts) => on(check(...parts), "phone_small");
  // 100 - 110 * 0.302 = 66.8 px of label is 13.4 px of letters.
  assert.deepEqual([small(line("A", 100)), small(line("B", 250))], [[], []]);
  const narrow = "its label is too narrow for its words: write the same words on both pages, or give them more width";
  assert.deepEqual(small(line("C", 260)), [{ screen: "phone_small", what: `letters of 13.4 px, under 14: ${narrow}`, elements: ["C"], by: 0.6 }]);
  // Too small by its height as well.
  assert.deepEqual(small(line("D", 260, 13)).map(({ what }) => what), [`letters of 8.7 px, under 14: ${narrow}, and write 14 px on the phone page`]);
});

test("a label that wraps has its words in more lines where it is narrow, and in fewer where it is wide", () => {
  // Two lines of 20 px letters on the phone page, in a label that has another shape on the desktop page.
  const wrapping = (wide, high, Text) => label("Info/Text", freely([300, 100, 200, 60], [512, 200, wide, high]), 20, { props: { Text, LineHeight: 1.5 }, letters: { width: 200 / 60, top: 0, height: 1, lines: 2 } });
  const said = (wide, high, text = "some words to wrap") => check(wrapping(wide, high, text)).filter(({ what }) => /letters/.test(what)).map(({ screen, what }) => [screen, /[\d.]+/.exec(what)[0]]);
  // On phone_small the label is 96 px wide and 59 high: three lines, not two of 9.6 px. Two lines have 2.5 times their
  // text size of it, with a LineHeight of 1.5, and three have 4 times.
  assert.deepEqual(said(700, 90), [["phone_small", "12.3"]]);
  // Its own line breaks stay, and with no space there are no others.
  assert.deepEqual(said(700, 90, "some\nwords"), [["phone_small", "9.6"]]);
  // On desktop_hd it is half as high as on the phone page, and wide enough for one line: the letters stay as large.
  assert.deepEqual(said(500, 45), []);
  // 30 px high there, two lines have letters half as large.
  assert.deepEqual(said(500, 45, "some\nwords"), [["desktop_hd", "9.7"], ["tablet_large", "10.5"]]);
});

test("a button under 44 px", () => {
  const tap = (name, x, w, h = w) => part(name, fitPhone([x, 200, w, h], PAGE), button);
  assert.deepEqual(check(tap("A", 300, 52)), []);
  assert.deepEqual(check(tap("A", 200, 52), tap("B", 300, 50), tap("C", 400, 120, 50)), [
    { screen: "phone_small", what: "42.7 px, under the 44 of a button: make it 52 px on the phone page", elements: ["B", "C"], by: 1.3 },
  ]);
});

test("off the screen", () => {
  const at = (name, box, more = filled, kids = []) => part(name, { ...fitInside(box, [0, 0, ...PAGE]) }, more, kids);
  // An offset that the smallest phone has no room for.
  const pushed = (name, x, more = filled, kids = []) => part(name, { Size: [0, 100, 0, 50], Position: [0, x, 0, 100], AnchorPoint: [0, 0], aspect: null, min: null, max: null }, more, kids);
  assert.deepEqual(check(pushed("Near", 541)), []);
  const found = check(pushed("Far", 550, filled, [part("In", fitInside([50, 0, 50, 50], [0, 0, 100, 50]), filled)]));
  assert.deepEqual(found, [{ screen: "phone_small", what: "10 px off the screen, at the right: move it 10 px left on the phone page", elements: ["Far"], by: 10 }]);
  // The page itself has it outside, there or everywhere it goes with the screen.
  assert.deepEqual(check(pushed("Out", 660), at("Ribbon", [-20, 200, 100, 50])), []);
  // A hair outside on the page is some hairs on a larger screen.
  assert.deepEqual(check(at("Edge", [-0.9, 200, 100, 50])), []);
  // It draws nothing: what is in it counts, by its box and not by its picture, which has room for its glow.
  assert.deepEqual(check(pushed("Bare", 550, {})), []);
  assert.deepEqual(check(pushed("Bare", 550, {}, [part("Pic", fitInside([50, 0, 50, 50], [0, 0, 100, 50]), {}, [part("Pic/Art", fitInside([-5, 0, 60, 50], [0, 0, 50, 50]), { class: "ImageLabel" })])])).map(({ elements, by }) => [elements, by]), [[["Pic"], 10]]);
  // Tilted, it is as wide as the box around it: 100x50 at 45 degrees reaches 3 px further on each side.
  assert.deepEqual(check(pushed("Tilt", 539, { props: { BackgroundTransparency: 0, Rotation: 45 } })).map(({ by }) => by), [2]);
});

test("under Roblox's top-bar buttons", () => {
  const at = (name, box, more, kids) => part(name, fitInside(box, [0, 0, 1, 1]), more, kids);
  const all = check(at("Menu", [0, 0, 0.4, 0.3], button, [part("Word", fitInside([0, 0, 1, 1], [0, 0, 1, 1]), {}, [words("Word", 40)])]), at("Title", [0, 0.31, 0.2, 0.2], {}, [words("Title", 90)]));
  const under = all.filter(({ what }) => /top-bar/.test(what));
  assert.deepEqual(under.map(({ screen, elements }) => [screen, elements]).sort(), SCREENS.filter(({ name }) => name !== "vr").map(({ name }) => [name, ["Menu"]]).sort());
  // The area ends at 164, 58; a card that only holds it isn't text or a button.
  const px = (name, x, y, more) => part(name, { Size: [0, 60, 0, 60], Position: [0, x, 0, y], AnchorPoint: [0, 0], aspect: null, min: null, max: null }, more);
  assert.deepEqual(check(px("Beside", 164, 0, button), px("Below", 0, 58, button)), []);
  assert.deepEqual(check(px("Card", 0, 0, filled)), []);
  const text = checkScreens([gui("Hud", [label("Low/Text", { Size: [0, 60, 0, 30], Position: [0, 100, 0, 50], AnchorPoint: [0, 0], aspect: null, min: null, max: null }, 25)])]);
  assert.deepEqual([text.length, text[0].elements, text[0].by, text[0].what], [6, ["Low"], 8, "8 px under Roblox's top-bar buttons, which take 164x58 px at the top left: move it 64 px right or 8 px down on the phone page"]);
});

test("a text is where its letters are, not all of its label", () => {
  // 80x20 px of letters in a label of 200x40, whose first 64 px are in the top bar's area.
  const under = (align, { width = 2, turn = 0, y = 0, live } = {}) => {
    const place = { Size: [0, 200, 0, 40], Position: [0, 100, 0, y], AnchorPoint: [0, 0], aspect: null, min: null, max: null };
    const props = { Text: "GO", TextXAlignment: { enum: `Enum.TextXAlignment.${align}` }, Rotation: turn };
    return on(check(label("Low/Text", place, 34, { props, letters: { live, width, top: 0.25, height: 0.5 } })), "phone_small").map(({ by }) => by);
  };
  assert.deepEqual([under("Left"), under("Center"), under("Right")], [[20], [4], []]);
  // They start 10 px below its top, and the area ends at 58.
  assert.deepEqual([under("Left", { y: 38 }), under("Left", { y: 48 })], [[10], []]);
  // Turned, they are at the other end.
  assert.deepEqual([under("Left", { turn: 180 }), under("Right", { turn: 180 })], [[], [20]]);
  // Letters never pass their label: TextScaled draws them smaller.
  assert.deepEqual(under("Right", { width: 10 }), [20]);
  // A script can write a longer one.
  assert.deepEqual(under("Right", { live: true }), [20]);
});

test("a new overlap", () => {
  const left = part("Left", { Size: [0, 360, 0, 60], Position: [0, 10, 0, 200], AnchorPoint: [0, 0], aspect: null, min: null, max: null }, filled, [part("Left_Go", fitInside([300, 0, 60, 60], [0, 0, 360, 60]), button)]);
  const right = part("Right", fixed([380, 200, 100, 60]), filled, [words("Right", 40)]);
  // The parts, not again what is in them.
  assert.deepEqual(check(left, right), [
    { screen: "phone_small", what: "overlap by 53.1 px, and not on the phone page: put 54 px more between them from side to side, on the phone page", elements: ["Left", "Right"], by: 53.1 },
    { screen: "vr", what: "overlap by 26.1 px, and not on the phone page: put 54 px more between them from side to side, on the phone page", elements: ["Left", "Right"], by: 26.1 },
  ]);
  // The parts too when the text isn't the first in one.
  const icon = part("Icon", fitInside([0, 0, 0.2, 1], [0, 0, 1, 1]), filled);
  assert.deepEqual(check(left, part("Right", fixed([380, 200, 100, 60]), filled, [icon, words("Right", 40), part("Buy", fitInside([0, 0, 1, 1], [0, 0, 1, 1]), button)])).map(({ elements }) => elements), [["Left", "Right"], ["Left", "Right"]]);
  // On the page too.
  assert.deepEqual(check(left, part("Right", fixed([360, 200, 100, 60]), filled, [words("Right", 40)])), []);
  // One of the two is enough; two plain boxes can be over one another.
  assert.deepEqual(check(left, part("Right", fixed([380, 200, 100, 60]), filled)).map(({ elements }) => elements), [["Left", "Right"], ["Left", "Right"]]);
  assert.deepEqual(check(part("Left", { Size: [0, 360, 0, 60], Position: [0, 10, 0, 200], AnchorPoint: [0, 0], aspect: null, min: null, max: null }, filled), part("Right", fixed([380, 200, 100, 60]), filled)), []);
  // Another GUI covers this one on purpose.
  assert.deepEqual(checkScreens([gui("Hud", [left]), gui("Shop", [right], { Enabled: false })]), []);
  // A hair on the page grows with its parts, and is no overlap on a larger screen.
  const at = (name, box) => part(name, fitInside(box, [0, 0, ...PAGE]), filled, [words(name, 40)]);
  assert.deepEqual(check(at("One", [200, 100, 100, 60]), at("Two", [299.2, 100, 100, 60])), []);
});

/** A part whose px don't change with the screen, at x px from the left. */
const still = (name, [x, y, w, h], more = filled, kids = []) => part(name, { Size: [0, w, 0, h], Position: [0, x, 0, y], AnchorPoint: [0, 0], aspect: null, min: null, max: null }, more, kids);
const whats = (found) => [...new Set(found.map(({ what }) => what))];

test("a plain box over a live bar, and a live bar that draws nothing yet", () => {
  // The button ends 4 px beside the bar, whose middle moves with the screen.
  const go = still("Go", [300, 200, 60, 60], button);
  const bar = (marks) => part("Bar", fixed([364, 200, 200, 20]), filled, [part("Fill", fitInside([0, 0, 0.5, 1], [0, 0, 1, 1]), marks)]);
  const box = still("Box", [300, 200, 60, 60]);
  const pairs = (...parts) => on(check(...parts), "phone_small").map(({ elements }) => elements);
  assert.deepEqual([pairs(go, bar(filled)), pairs(box, bar({ ...filled, live: true })), pairs(box, bar({ live: true })), pairs(box, bar(filled))], [[["Go", "Bar"]], [["Box", "Bar"]], [["Box", "Bar"]], []]);
});

test("a remark names what has to move: the outermost element, but none as wide as the screen, and none that holds both", () => {
  const whole = { Size: [1, 0, 1, 0], Position: [0, 0, 0, 0], AnchorPoint: [0, 0], aspect: null, min: null, max: null };
  const inner = (name, box, kids) => still(name, box, button, kids);
  const pushed = part("Screen", whole, {}, [still("Panel", [400, 100, 250, 100], {}, [inner("Buy", [180, 20, 60, 60])])]);
  assert.deepEqual([on(check(pushed), "phone_small").map(({ elements }) => elements), whats(check(pushed))], [[], []]);
  const out = part("Screen", whole, {}, [still("Panel", [420, 100, 250, 100], {}, [inner("Buy", [180, 20, 60, 60])])]);
  assert.deepEqual(check(out).map(({ elements, what }) => [elements, what]), [[["Buy"], "20 px off the screen, at the right: move Panel 20 px left on the phone page"]]);
  const bar = part("Top", { ...whole, Size: [1, 0, 0, 60] }, filled, [still("Menu", [150, 0, 60, 60], {}, [inner("Tap", [0, 0, 60, 60])])]);
  assert.deepEqual(whats(check(bar)), ["14 px under Roblox's top-bar buttons, which take 164x58 px at the top left: move Menu 14 px right or 58 px down on the phone page"]);
  // The two are in one panel, and each in a box of its own there.
  const side = (name, at) => part(name, at, {}, [part(`${name}_Go`, fitInside([0, 0, 1, 1], [0, 0, 1, 1]), button)]);
  const both = part("Screen", whole, {}, [side("One", { ...whole, Size: [0, 60, 0, 60], Position: [0, 300, 0, 200] }), side("Two", fixed([364, 200, 60, 60]))]);
  assert.deepEqual(on(check(both), "phone_small").map(({ elements, what }) => [elements, /: (.*)/.exec(what)[1]]), [[["One_Go", "Two_Go"], "put 54 px more between One and Two from side to side, on the phone page"]]);
});

test("two parts that come over one another are parted the way that they are on the phone page", () => {
  // Side by side there, one 40 px lower than the other: on the small phone they share 20 px of their height.
  const found = on(check(still("Go", [300, 200, 60, 60], button), part("Buy", { ...fixed([364, 240, 60, 60]), Position: [0.5, 19, 0, 240], AnchorPoint: [0.5, 0], Size: [0, 60, 0, 60] }, button)), "phone_small");
  assert.deepEqual(found.map(({ what }) => what), ["overlap by 20 px, and not on the phone page: put 51 px more between them from side to side, on the phone page"]);
});

test("a step names one direction, the one that takes the fewest px on all the screens together", () => {
  /** A 60x60 button whose px don't change, its place shares of the screen and px. */
  const at = (name, [sx, x], [sy, y]) => part(name, { Size: [0, 60, 0, 60], Position: [sx, x, sy, y], AnchorPoint: [0, 0], aspect: null, min: null, max: null }, button);
  const steps = (...parts) => check(...parts).filter(({ what }) => /^overlap/.test(what)).map(({ screen, what }) => [screen, /: (.*)/.exec(what)[1]]);
  // On the phone page Buy is 4 px right of Go and 3 px below it. On the small phone 54.7 px sideways would part them too.
  assert.deepEqual(steps(at("Go", [0, 200], [0, 200]), at("Buy", [0.5333, 264 - 400], [0.5333, 263 - 196.8])), [["phone_small", "put 2 px more between them from top to bottom, on the phone page"]]);
  // On the tablets sideways is less, on the desktop screens downwards; the largest needs 113 or 69 px.
  const all = steps(at("Go", [0.1, 200 - 75], [0.1, 200 - 36.9]), at("Buy", [0, 264], [0, 263]));
  assert.deepEqual(all.map(([screen]) => screen).sort(), ["desktop", "desktop_hd", "tablet", "tablet_large"]);
  assert.deepEqual([...new Set(all.map(([, step]) => step))], ["put 69 px more between them from top to bottom, on the phone page"]);
  // Buy is cut off on the phone page, so nothing says there how the two are apart.
  const cut = part("Cut", { Size: [0, 100, 1, -300], Position: [0, 300, 0, 100], AnchorPoint: [0, 0], aspect: null, min: null, max: null }, { props: { ClipsDescendants: true } }, [at("Buy", [0, 0], [0, 100])]);
  assert.deepEqual([...new Set(steps(cut, at("Go", [0, 310], [0, 160])).map(([, step]) => step))], ["put 20 px more between Cut and Go from top to bottom, on the phone page"]);
});

test("pairs that are parted in different directions are two lines", () => {
  const low = part("Low", { Size: [0, 60, 0, 60], Position: [0, 500, 1, 163 - 369], AnchorPoint: [0, 0], aspect: null, min: null, max: null }, button);
  const found = check(still("Go", [300, 200, 60, 60], button), part("Buy", fixed([364, 200, 60, 60]), button), still("Cap", [500, 100, 60, 60], button), low);
  assert.deepEqual(faultsOf(found.filter(({ screen }) => screen === "phone_small")).map(({ element, what }) => [element, /: (.*)/.exec(what)[1]]), [
    ["Go, Buy", "put 54 px more between them from side to side, on the phone page"],
    ["Cap, Low", "put 6 px more between them from top to bottom, on the phone page"],
  ]);
});

test("a button beside one label of an element and above another has a step for each, with its px", () => {
  /** The element's top, and the button's left, move with the screen. */
  const info = (...labels) => part("Info", { Size: [0, 200, 0, 60], Position: [0, 300, 0.5, 15.5], AnchorPoint: [0, 0], aspect: null, min: null, max: null }, {}, labels.map(([x, y, w, h], k) => {
    const { props } = still("Text", [x, y, w, h]);
    return label(`Info/Text_${k + 1}`, { Size: props.Size.udim2, Position: props.Position.udim2, AnchorPoint: [0, 0], aspect: null, min: null, max: null });
  }));
  const go = (right = 0, up = 0) => part("Go", { Size: [0, 60, 0, 50], Position: [0.5, 364 - 375 + right, 0, 179 - up], AnchorPoint: [0, 0], aspect: null, min: null, max: null }, button);
  const steps = (...labels) => faultsOf(on(check(info(...labels), go()), "phone_small")).map(({ element, what }) => [element, /: (.*)/.exec(what)[1]]);
  const [beside, below] = [[0, 0, 60, 30], [0, 30, 200, 30]];
  const both = [["Info, Go", "put 51 px more between them from side to side, on the phone page"], ["Info, Go", "put 4 px more between them from top to bottom, on the phone page"]];
  assert.deepEqual(steps(beside, below), both);
  assert.deepEqual(on(check(info(beside, below), go(51, 4)), "phone_small"), []);
  // Apart both ways from a third: it goes with those that go its way.
  assert.deepEqual(steps(beside, below, [50, 31, 12, 29]), both);
  // One way that parts all of them is one step.
  assert.deepEqual(steps(beside, [0, 31, 62, 29]), [["Info, Go", "put 53 px more between them from side to side, on the phone page"]]);
});

test("on a screen larger than the phone page both pages have a say", () => {
  const go = still("Go", [10, 200, 100, 60], button);
  const grown = part("Card", fitBlock({ box: [120, 200, 200, 100], parent: PAGE }, { box: [60, 200, 200, 100], parent: [1280, 720] }), filled);
  const said = (hasDesktop) => whats(checkScreens([gui("Hud", [go, grown])], hasDesktop)).filter((what) => /^overlap/.test(what)).map((what) => /between them from side to side, (.*)/.exec(what)[1]);
  assert.deepEqual([said(true), said(false)].map((all) => [...new Set(all)]), [["on both pages"], ["on the phone page"]]);
});

test("an overlap says when only one of the two is shown at first", () => {
  const go = (shown) => still("Go", [300, 200, 60, 60], { ...button, props: { Visible: shown } });
  const card = (shown) => part("Card", fixed([364, 200, 60, 60]), { props: { BackgroundTransparency: 0, Visible: shown } }, [part("Buy", fitInside([0, 0, 1, 1], [0, 0, 1, 1]), button)]);
  const said = (...parts) => on(check(...parts), "phone_small").map(({ what }) => /phone page(.*?):/.exec(what)[1]);
  assert.deepEqual([said(go(true), card(true)), said(go(true), card(false)), said(go(false), card(false))], [[""], [", only if both are shown at once (Card is hidden)"], [", only if both are shown at once (Go and Card are hidden)"]]);
  // Both are in the hidden one: they are shown together.
  const panel = part("Panel", { Size: [1, 0, 1, 0], Position: [0, 0, 0, 0], AnchorPoint: [0, 0], aspect: null, min: null, max: null }, { props: { Visible: false } }, [go(true), card(true)]);
  assert.deepEqual(said(panel), [""]);
});

test("a closed panel is checked as if it were open", () => {
  const panel = part("Panel", { Size: [0, 300, 0, 200], Position: [0, 380, 0, 100], AnchorPoint: [0, 0], aspect: null, min: null, max: null }, { props: { ...filled.props, Visible: false } }, [
    part("Buy", fitInside([10, 10, 40, 40], [0, 0, 300, 200]), button),
  ]);
  const found = on(checkScreens([gui("Hud", []), gui("Shop", [panel], { Enabled: false })]), "phone_small");
  assert.deepEqual(found.map(({ elements, by }) => [elements, by]), [[["Panel"], 40], [["Buy"], 4]]);
});

test("the shadow copy of a text counts for nothing", () => {
  const place = { Size: [0, 100, 0, 15], Position: [0, 0, 0, 0], AnchorPoint: [0, 0], aspect: null, min: null, max: null };
  const copy = label("Low/Text_Shadow", place, 12, { shadowOf: "Low/Text" });
  const group = part("Low/Text_Shadow_2", place, { class: "CanvasGroup", shadowOf: "Low/Text" }, [label("Low/Text_Shadow_2/Text", fitInside([0, 0, 1, 1], [0, 0, 1, 1]), 12, { shadowOf: "Low/Text" })]);
  assert.deepEqual(check(copy, group), []);
});

/** A 200x100 list with a 4 px border, whose content is 300 high in a view of 92, at a place and size of its own. */
const bordered = (size) => {
  const view = [4, 4, 192, 92];
  const row = (k) => part(`Row${k + 1}`, fitInside([0, 100 * k, 192, 100], [0, 0, 192, 300]));
  const scroll = part("List/Scroll", fitInside(view, view), { class: "ScrollingFrame", props: { CanvasSize: { udim2: [0, 0, 300 / 92, 0] } } }, [0, 1, 2].map(row));
  return gui("Hud", [part("List", { Size: [0, size[0], 0, size[1]], Position: [0, 0, 0, 0], AnchorPoint: [0, 0], aspect: null, min: null, max: null }, {}, [part("List/Inside", fitInside(view, [0, 0, 200, 100]), { class: "CanvasGroup" }, [scroll])])]);
};

test("a list is laid out in its canvas", () => {
  near(layout(bordered([200, 100]), PAGE).get("Row2").box, [4, 104, 192, 100], 0.5);
  near(layout(bordered([310, 155]), PAGE).get("Row2").box, [6.2, 161.2, 297.6, 155], 0.5);
  // Its Scale is of what the frame is in: 3 on a 200x100 frame in a 1920x1080 GUI made a canvas 3240 high.
  const loose = part("Loose", { Size: [0, 200, 0, 100], Position: [0, 0, 0, 0], AnchorPoint: [0, 0], aspect: null, min: null, max: null }, { class: "ScrollingFrame", props: { CanvasSize: { udim2: [0, 0, 3, 0] } } }, [part("Half", fitInside([0, 0, 1, 1], [0, 0, 1, 2]))]);
  near(layout(gui("Hud", [loose]), [1920, 1080]).get("Half").box, [0, 0, 200, 1620], 0.5);
});

/** A list on `box` whose content is `long` times as high as it is, with `kids` placed in page px. */
const list = (box, long, kids, more = filled) => {
  const canvas = [box[0], box[1], box[2], box[3] * long];
  const scroll = part("List/Scroll", fitInside(box, box), { class: "ScrollingFrame", props: { CanvasSize: { udim2: [0, 0, long, 0] } } }, kids(canvas));
  return part("List", fitPhone(box, PAGE), more, [scroll]);
};
const high = (size) => size * 1.2 + 0.5;

test("what is below the fold of a list counts for its size alone", () => {
  const tap = (canvas) => part("Buy", fitInside([210, 560, 52, 52], canvas), button);
  const line = (size) => (canvas) => part("Line", fitInside([210, 500, 100, high(size)], canvas), {}, [words("Line", size)]);
  const both = (size) => list([200, 100, 300, 200], 3, (canvas) => [line(size)(canvas), tap(canvas)]);
  // Another block lies where the line's box is, below the list.
  const dock = part("Dock", fitPhone([200, 305, 300, 60], PAGE), button);
  assert.deepEqual(check(both(17), dock), []);
  assert.deepEqual(check(both(15), dock).map(({ screen, elements }) => [screen, elements]), [["phone_small", ["Line"]]]);
  // A box that is cut off whole isn't seen either: here above y 100, where the top bar is.
  const cut = part("Cut", fitInside([0, 100, 160, 100], [0, 0, ...PAGE]), { props: { ClipsDescendants: true } }, [part("Up", fitInside([0, 0, 60, 60], [0, 100, 160, 100]), button)]);
  assert.deepEqual(check(cut).filter(({ what }) => /top-bar/.test(what)), []);
});

test("two parts of one list are compared whole, and a part under a block beside the list isn't new", () => {
  // Below the fold, a part with a size in px reaches its neighbour on a small phone.
  const low = (canvas) => [
    part("One", { Size: [0, 130, 0.1, 0], Position: [0, 0, 0.8, 0], AnchorPoint: [0, 0], aspect: null, min: null, max: null }, button),
    part("Two", fitInside([canvas[0] + 140, canvas[1] + 0.8 * canvas[3], 100, 60], canvas), button),
  ];
  assert.deepEqual(check(list([200, 100, 300, 200], 3, low)).filter(({ screen }) => screen === "phone_small").map(({ elements }) => elements), [["One", "Two"]]);
  // A button over the lower end of the list, beside its first row there: the next row comes under it on the page too.
  const rows = (canvas) => [0, 1, 2, 3, 4, 5].map((k) => part(`Row${k}`, { ...fitInside([200, 100 + 100 * k, 300, 90], canvas) }, filled, [words(`Row${k}`, 40)]));
  const grows = { Size: [0, 300, 1, -190], Position: [0, 200, 0, 100], AnchorPoint: [0, 0], aspect: null, min: null, max: null };
  const scroll = (canvas) => part("List/Scroll", fitInside([0, 0, 1, 1], [0, 0, 1, 1]), { class: "ScrollingFrame", props: { CanvasSize: { udim2: [0, 0, 0, 600] } } }, rows(canvas));
  const over = part("Over", { Size: [0, 60, 0, 60], Position: [0, 420, 1, -140], AnchorPoint: [0, 0], aspect: null, min: null, max: null }, button);
  assert.deepEqual(check(part("List", grows, filled, [scroll([200, 100, 300, 600])]), over).filter(({ what }) => /overlap/.test(what)), []);
});

test("a list whose content grows faster than it does still scrolls", () => {
  // 600 px of content in 200 on the phone page, 1200 in 300 on the desktop one: 6 times its height less 600.
  const list = fitBlock({ box: [200, 100, 300, 200], parent: PAGE }, { box: [200, 100, 300, 300], parent: [1280, 720] });
  const canvas = { udim2: [0, 0, ...fitBlock({ box: [0, 0, 300, 600], parent: [300, 200] }, { box: [0, 0, 300, 1200], parent: [300, 300] }).Size.slice(2)] };
  assert.deepEqual(canvas, { udim2: [0, 0, 6, -600] });
  const rows = [0, 1, 2, 3, 4, 5].map((k) => part(`Row${k}`, fitInside([0, 100 * k, 300, 90], [0, 0, 300, 600]), filled, [words(`Row${k}`, 40)]));
  const scroll = part("List/Scroll", fitInside([0, 0, 1, 1], [0, 0, 1, 1]), { class: "ScrollingFrame", props: { CanvasSize: canvas } }, rows);
  // Beside the first row on the phone page, and over it where the rows are higher.
  const over = part("Over", fitBlock({ box: [420, 200, 60, 60], parent: PAGE }, { box: [420, 220, 60, 60], parent: [1280, 720] }), button);
  assert.deepEqual(check(part("List", list, filled, [scroll]), over).filter(({ what }) => /overlap/.test(what)), []);
});

test("a list that scrolls sideways, and whose content grows faster than it does, still scrolls", () => {
  // 900 px of content in 300 on the phone page, 1800 in 450 on the desktop one: 6 times its width less 900.
  const list = fitBlock({ box: [200, 100, 300, 200], parent: PAGE }, { box: [200, 100, 450, 200], parent: [1280, 720] });
  const canvas = { udim2: [...fitBlock({ box: [0, 0, 900, 200], parent: [300, 200] }, { box: [0, 0, 1800, 200], parent: [450, 200] }).Size.slice(0, 2), 0, 0] };
  assert.deepEqual(canvas, { udim2: [6, -900, 0, 0] });
  const cards = [0, 1, 2, 3, 4, 5].map((k) => part(`Card${k}`, fitInside([150 * k, 0, 140, 200], [0, 0, 900, 200]), filled, [words(`Card${k}`, 40)]));
  const scroll = part("List/Scroll", fitInside([0, 0, 1, 1], [0, 0, 1, 1]), { class: "ScrollingFrame", props: { CanvasSize: canvas } }, cards);
  // Beside the first card on the phone page, and over it where the cards are wider.
  const over = part("Over", fitBlock({ box: [350, 150, 60, 60], parent: PAGE }, { box: [370, 150, 60, 60], parent: [1280, 720] }), button);
  assert.deepEqual(check(part("List", list, filled, [scroll]), over).filter(({ what }) => /overlap/.test(what)), []);
});

test("a tilted Frame cuts nothing, a CanvasGroup does", () => {
  const held = (kind) => part("Cut", fitInside([0, 100, 160, 100], [0, 0, ...PAGE]), { ...kind, props: { ClipsDescendants: true, Rotation: 1 } }, [part("Up", fitInside([0, 0, 60, 60], [0, 100, 160, 100]), button)]);
  assert.deepEqual([held({}), held({ class: "CanvasGroup" })].map((cut) => check(cut).some(({ what }) => /top-bar/.test(what))), [true, false]);
});

test("worst first", () => {
  const found = check(part("A", fitPhone([300, 200, 40, 40], PAGE), button), part("B", fitPhone([400, 200, 30, 30], PAGE), button));
  assert.deepEqual(found.map(({ by }) => by), found.map(({ by }) => by).sort((a, b) => b - a));
  assert.deepEqual([found[0].screen, found[0].elements], ["phone_small", ["B"]]);
});

test("a converted page: its texts, buttons, list and closed panel", { skip }, async () => {
  const FONT = "font:400 17px/1.2 'Fredoka One';color:#fff;";
  const html = (small, tap) => `<div data-ui="Fine" style="left:300px;top:100px;${FONT}">READY</div>
    <div data-ui="Small" style="left:300px;top:140px;${FONT}font-size:${small}px;filter:drop-shadow(0 2px 0 #000);-webkit-text-stroke:2px #000">SOON</div>
    <div data-ui="Go" data-button style="left:680px;top:300px;width:${tap}px;height:${tap}px;background:#0a0"></div>
    <div data-ui="Shop" data-gui="Root" style="visibility:hidden;left:200px;top:60px;width:300px;height:200px;background:#222">
      <div data-ui="List" style="position:absolute;left:10px;top:60px;width:200px;height:100px;overflow-y:auto">
        <div style="height:200px"></div><div data-ui="Low" style="height:100px;${FONT}font-size:${small}px">LAST</div></div></div>`;
  const convert = async (...sizes) => {
    const phone = await readPage(page, pageWith(html(...sizes)), "phone");
    const { trees, errors } = convertPages({ phone, desktop: null, families, art: new Map(), name: "Hud" });
    assert.deepEqual(errors, []);
    return checkScreens(trees);
  };
  assert.deepEqual(await convert(17, 52), []);
  assert.deepEqual(await convert(15, 50), [
    { screen: "phone_small", what: "42.7 px, under the 44 of a button: make it 52 px on the phone page", elements: ["Go"], by: 1.3 },
    { screen: "phone_small", what: "letters of 12.8 px, under 14: write 17 px on the phone page", elements: ["Small", "Low"], by: 1.2 },
  ]);
});

test("a converted text close to a button on the page, and in it on a small phone", { skip }, async () => {
  const WIDE = ".stage{width:1280px;height:720px}.safe{left:0;width:1280px;height:720px}";
  /** A title that ends at 474 px on both pages, and a button `gap` px beside it that stays at the right. */
  const overlaps = async (gap, twoPages = true) => {
    const html = (width) => `<div data-ui="Title" style="right:${width - 474}px;top:100px;white-space:nowrap;font:400 17px/1.2 'Fredoka One';color:#fff">COLLECT EVERY GOLD COIN</div>
      <div data-ui="Go" data-button style="right:${750 - 474 - gap - 60}px;top:80px;width:60px;height:60px;background:#0a0"></div>`;
    const desktop = twoPages ? await readPage(page, pageWith(html(1280), WIDE), "desktop") : null;
    const phone = await readPage(page, pageWith(html(750)), "phone");
    const { trees, errors } = convertPages({ phone, desktop, families, art: new Map(), name: "Hud" });
    assert.deepEqual(errors, []);
    return checkScreens(trees).filter(({ what }) => /overlap/.test(what)).map(({ screen, elements }) => [screen, elements]);
  };
  // The label has room for wider letters, which reaches into the button on the page too.
  const both = [["phone_small", ["Title", "Go"]], ["vr", ["Title", "Go"]]];
  assert.deepEqual([await overlaps(8), await overlaps(30)], [both, both]);
  assert.deepEqual([await overlaps(-4), await overlaps(8, false)], [[], []]);
});

test("the px that a remark asks for are enough", { skip }, async () => {
  const said = async (small, large) => {
    const desktop = await readPage(page, pageWith(large, ".stage{width:1280px;height:720px}.safe{left:0;width:1280px;height:720px}"), "desktop");
    const phone = await readPage(page, pageWith(small), "phone");
    const { trees, errors } = convertPages({ phone, desktop, families, art: new Map(), name: "Hud" });
    assert.deepEqual(errors, []);
    return faultsOf(checkScreens(trees, true)).map(({ element, what }) => `${element}: ${what}`);
  };
  const box = (name, css, more = "") => `<div data-ui="${name}" ${more} style="${css};background:#0a0"></div>`;
  const panel = (right) => box("Panel", `right:${right}px;top:150px;width:200px;height:80px`);
  const large = box("Panel", "right:16px;top:300px;width:310px;height:124px");
  assert.deepEqual([await said(panel(0), large), await said(panel(4), large)], [["Panel: 3.2 px off the screen, at the right: move it 4 px left on the phone page"], []]);
  // A button at the left and a panel in the middle, 4 px apart.
  const pair = (left) => box("Go", `left:${left}px;top:200px;width:62px;height:62px`, "data-button") + box("Card", "left:250px;top:200px;width:250px;height:60px");
  const apart = box("Go", "left:184px;top:400px;width:62px;height:62px", "data-button") + box("Card", "left:515px;top:400px;width:250px;height:60px");
  const [line] = await said(pair(184), apart);
  assert.match(line, /^Go, Card: overlap by [\d.]+ px, and not on the phone page: put \d+ px more between them from side to side, on the phone page$/);
  assert.deepEqual(await said(pair(184 - Number(/put (\d+)/.exec(line)[1])), apart), []);
  // Two buttons, the second moved as the line says: that way, and on the pages that it names.
  const moved = ([x, y, w, h], [, px, way, pages], isDesktop) => {
    const by = isDesktop && pages !== "both pages" ? 0 : Number(px);
    return way === "side to side" ? [x + by, y, w, h] : [x, y + by, w, h];
  };
  const two = (first, second) => [["Star", first], ["Gift", second]].map(([name, [x, y, w, h]]) => box(name, `left:${x}px;top:${y}px;width:${w}px;height:${h}px`, "data-button")).join("");
  const step = /^Star, Gift: overlap by .*: put (\d+) px more between them from (.*), on (.*)$/;
  for (const [ways, [first, second], [wide, beside]] of [
    // One under the other on the phone page, side by side on the desktop page.
    [["top to bottom", "both pages"], [[540, 60, 140, 60], [575, 125, 105, 60]], [[960, 40, 140, 100], [1105, 115, 100, 100]]],
    // Apart both ways on the phone page.
    [["top to bottom", "the phone page"], [[400, 90, 180, 70], [250, 163, 120, 70]], [[1000, 60, 180, 70], [400, 460, 120, 70]]],
  ]) {
    const [line] = await said(two(first, second), two(wide, beside));
    const told = step.exec(line);
    assert.deepEqual(told?.slice(2), ways, line);
    assert.deepEqual(await said(two(first, moved(second, told, false)), two(wide, moved(beside, told, true))), []);
  }
});

test("a window that no place on a small phone is wide enough for has to be narrower, by as many px as are enough", { skip }, async () => {
  const WIDE = ".stage{width:1280px;height:720px}.safe{left:0;width:1280px;height:720px}";
  // A close button that sticks 15 px out of its corner; in the middle of the desktop page.
  const win = (x, y, w, h, k) => `<div data-gui="Bag" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;background:#246;transform:scale(${k});transform-origin:0 0"><div data-ui="CloseBag" data-button style="position:absolute;right:-15px;top:-15px;width:52px;height:52px;background:#c00"></div></div>`;
  const said = async (x, y, w, h, k) => {
    const desktop = await readPage(page, pageWith(win(640 - (w * k) / 2, 360 - (h * k) / 2, w, h, k), WIDE), "desktop");
    const phone = await readPage(page, pageWith(win(x, y, w, h, 1)), "phone");
    const { trees, errors } = convertPages({ phone, desktop, families, art: new Map(), name: "Hud" });
    assert.deepEqual(errors, []);
    return faultsOf(checkScreens(trees, true)).map(({ element, what }) => `${element}: ${what}`);
  };
  const step = /^(?:Bag|CloseBag|Bag, CloseBag|CloseBag, Bag): (?:up to )?[\d.]+ px off the screen, with no room to move it: make Bag (\d+) px narrower around its middle, (.*)$/;
  for (const [k, w] of [[1.5, 710], [1.3, 690]]) {
    for (const x of [2, 8, 15, 20]) {
      const lines = await said(x, 80, w, 270, k);
      const told = step.exec(lines[0]);
      assert.deepEqual([lines.length, told?.[2]], [1, "or larger on the desktop page"], `${x} ${lines}`);
      assert.deepEqual(await said(x + told[1] / 2, 80, w - told[1], 270, k), [], `${x} less ${told[1]}`);
    }
  }
  // One that is only in the wrong place has that said.
  assert.match((await said(2, 80, 660, 270, 1.5)).join(), /^Bag: [\d.]+ px off the screen, at the left: move it \d+ px right on the phone page$/);
  const [high, ...more] = await said(200, 15, 300, 350, 2);
  const less = /^CloseBag: [\d.]+ px off the screen, with no room to move it: make Bag (\d+) px less high around its middle, on both pages$/.exec(high)?.[1];
  assert.deepEqual([Number(less) > 0, more], [true, []], high);
  assert.deepEqual(await said(200, 15 + less / 2, 300, 350 - less, 2), []);
});

test("a live text can be as wide as its label", { skip }, async () => {
  // A score with 8 px beside it to a button that stays at the right.
  const found = async (live) => {
    const html = `<div data-ui="Score" ${live} style="left:220px;top:100px;width:250px;font:400 17px/1.2 'Fredoka One';color:#fff">7</div>
      <div data-ui="Go" data-button style="left:478px;top:80px;width:60px;height:60px;background:#0a0"></div>`;
    const wide = html.replace("left:478px", "left:1008px");
    const desktop = await readPage(page, pageWith(wide, ".stage{width:1280px;height:720px}.safe{left:0;width:1280px;height:720px}"), "desktop");
    const phone = await readPage(page, pageWith(html), "phone");
    const { trees, errors } = convertPages({ phone, desktop, families, art: new Map(), name: "Hud" });
    assert.deepEqual(errors, []);
    return on(checkScreens(trees), "phone_small").filter(({ what }) => /overlap/.test(what)).map(({ elements }) => elements);
  };
  assert.deepEqual([await found("data-live"), await found("")], [[["Score", "Go"]], []]);
});

test("a live bar has a mark, and of a live text only its label", { skip }, async () => {
  const phone = await readPage(page, pageWith(`<div data-ui="Bar" style="left:300px;top:200px;width:200px;height:24px"><div data-ui="Fill" data-live style="width:50%;height:100%;background:#0a0"></div></div>
    <div data-ui="Score" data-live style="left:300px;top:100px;width:200px;font:400 17px/1.2 'Fredoka One';color:#fff">7</div>`), "phone");
  const { trees, errors } = convertPages({ phone, desktop: null, families, art: new Map(), name: "Hud" });
  assert.deepEqual(errors, []);
  const marked = (node) => [...(node.live || node.letters?.live ? [node.key] : []), ...node.children.flatMap(marked)];
  assert.deepEqual(trees.flatMap(marked), ["Fill", "Score/Text"]);
});

test("a live text's letters count too, when its label is over a button or off the screen on the phone page", { skip }, async () => {
  /** A box of `width` px that 25 digits don't fill, and a button; both at a `left` on the phone page and one on the desktop page. */
  const found = async (live, width, score, go) => {
    const html = (k) => `<div data-ui="Score" ${live} style="left:${score[k]}px;top:100px;width:${width}px;font:400 17px/1.2 'Fredoka One';color:#fff">1234567890123456789012345</div>
      <div data-ui="Go" data-button style="left:${go[k]}px;top:80px;width:60px;height:60px;background:#0a0"></div>`;
    const desktop = await readPage(page, pageWith(html(1), ".stage{width:1280px;height:720px}.safe{left:0;width:1280px;height:720px}"), "desktop");
    const phone = await readPage(page, pageWith(html(0)), "phone");
    const { trees, errors } = convertPages({ phone, desktop, families, art: new Map(), name: "Hud" });
    assert.deepEqual(errors, []);
    return checkScreens(trees).filter(({ what }) => /overlap|off the screen/.test(what)).map(({ screen, what }) => `${screen}: ${what.split(/: |, and/)[0]}`);
  };
  const pages = [[400, [220, 220], [478, 1008]], [500, [160, 160], [420, 950]], [300, [500, 760], [100, 100]]];
  const [plain, live] = [[], []];
  for (const at of pages) {
    plain.push(await found("", ...at));
    live.push(await found("data-live", ...at));
  }
  const over = ["phone_small: overlap by 9.5 px", "vr: overlap by 9.5 px"];
  const off = (by) => `phone_small: ${by} px off the screen, at the right`;
  assert.deepEqual(plain, [over, over, [off(18.6)]]);
  // The second one's label leaves the small screen too.
  assert.deepEqual(live, [over, [off(19.9), ...over], [off(18.6)]]);
});

test("faultsOf: one line a fault, however many screens and elements have it, with its worst number", () => {
  const found = [
    { screen: "small", what: "20 px, under the 44 of a button: make it 60 px on the phone page", elements: ["Buy", "Sell"], by: 24 },
    { screen: "wide", what: "30 px, under the 44 of a button: make it 60 px on the phone page", elements: ["Buy", "Sell", "Tab"], by: 14 },
    { screen: "small", what: "12.5 px off the screen, at the left", elements: ["Buy"], by: 12.5 },
    { screen: "small", what: "overlap by 9 px: put 11 px more between them", elements: ["Buy", "Sell"], by: 9 },
    { screen: "wide", what: "overlap by 3 px: put 11 px more between them", elements: ["Buy", "Sell"], by: 3 },
    { screen: "wide", what: "2 px off the screen, at the right", elements: ["Buy"], by: 2 },
  ];
  assert.deepEqual(faultsOf(found), [
    { element: "Buy", what: found[2].what, screens: ["small"] },
    { element: "Buy, Sell", what: found[3].what, screens: ["small", "wide"] },
    { element: "Buy", what: found[5].what, screens: ["wide"] },
    // What is only too small comes after what is in the wrong place.
    { element: "Buy, Sell", what: found[0].what, screens: ["small", "wide"] },
    { element: "Tab", what: found[1].what, screens: ["wide"] },
  ]);
});

test("faultsOf: overlaps and parts off the screen that say the same are one line, with their number and the worst px", () => {
  const over = (k, by, need, screen = "small") => ({ screen, what: `overlap by ${by} px: put ${need} px more between them`, elements: [`Note${k}`, `Stamp${k}`], by });
  const found = [over(1, 29.4, 31), over(2, 12, 14), over(2, 11, 14, "wide"), over(3, 9, 35), over(4, 8, 9)];
  // On both pages is right for all of them, where some need it.
  const where = (page) => ({ ...over(1, 9, 9), elements: [page, "Stamp"], what: `overlap by 9 px: put 9 px more between them from side to side, on ${page}` });
  assert.deepEqual(faultsOf([where("the phone page"), where("both pages")]).map(({ what }) => what), ["overlap by 9 px: put 9 px more between them from side to side, on both pages"]);
  // Those in a row of cards differ by the card's number alone.
  const card = (k, by) => ({ screen: "small", what: `overlap by ${by} px (Card${k}_Notes is hidden): put 9 px more between Card${k}_Notes and Card${k}_Stamp`, elements: [`Card${k}_Note`, `Card${k}_Stamp`], by });
  assert.deepEqual(faultsOf([card(1, 8), card(2, 7)]), [
    { element: "Card1_Note with Card1_Stamp, Card2_Note with Card2_Stamp", elements: [1, 2].map((k) => `Card${k}_Note with Card${k}_Stamp: ${card(k, 9 - k).what} (small)`), what: "overlap by up to 8 px (Card1_Notes is hidden): put 9 px more between Card1_Notes and Card1_Stamp, and so for the others", screens: ["small"] },
  ]);
  const off = (name, by, need) => ({ screen: "small", what: `${by} px off the screen, at the right: move Panel ${need} px left`, elements: [name], by });
  assert.deepEqual(faultsOf([...found, off("Buy", 6, 7), off("Sell", 5, 6)]), [
    // Each pair's own px and screens, for remarks.txt.
    { element: "Note1 with Stamp1, Note2 with Stamp2, Note3 with Stamp3 and 1 more, 4 in all", elements: [
      "Note1 with Stamp1: overlap by 29.4 px: put 31 px more between them (small)", "Note2 with Stamp2: overlap by 12 px: put 14 px more between them (small, wide)",
      "Note3 with Stamp3: overlap by 9 px: put 35 px more between them (small)", "Note4 with Stamp4: overlap by 8 px: put 9 px more between them (small)",
    ], what: "overlap by up to 29.4 px: put 35 px more between them", screens: ["small", "wide"] },
    { element: "Buy, Sell", elements: ["Buy: 6 px off the screen, at the right: move Panel 7 px left (small)", "Sell: 5 px off the screen, at the right: move Panel 6 px left (small)"], what: "up to 6 px off the screen, at the right: move Panel 7 px left", screens: ["small"] },
  ]);
  // The same px on other screens are told apart too, and four that are alike in all are names.
  const tab = (k, screen) => ({ ...off(`Tab${k}`, 4, 5), screen });
  assert.deepEqual(faultsOf([tab(1, "small"), tab(2, "wide")])[0].elements, ["Tab1: 4 px off the screen, at the right: move Panel 5 px left (small)", "Tab2: 4 px off the screen, at the right: move Panel 5 px left (wide)"]);
  assert.equal(faultsOf([tab(1, "small"), tab(2, "small")])[0].elements, undefined);
  assert.deepEqual(faultsOf([1, 2, 3, 4].map((k) => tab(k, "small")))[0].elements, ["Tab1", "Tab2", "Tab3", "Tab4"]);
});

test("faultsOf: a button that is too small on every screen is one fault", () => {
  const found = check(part("Buy", fixed([300, 100, 20, 20]), button));
  assert.ok(found.length > 1);
  assert.deepEqual(faultsOf(found).map(({ element, screens }) => [element, screens.length]), [["Buy", found.length]]);
});
