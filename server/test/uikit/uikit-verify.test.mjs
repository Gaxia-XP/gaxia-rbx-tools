import { test } from "node:test";
import assert from "node:assert/strict";
import { SPACING, SCREENS, crowdedGap, nearEdge, paddingIssues, checkView, checkScreenRoot } from "../../lib/uikit/verify.mjs";
import { layout } from "../../lib/uikit/layout.mjs";
import { gap, contains } from "../../lib/uikit/geometry.mjs";

// The pure helpers mirror the plugin's (draft PR Gaxia-XP/gaxia-rbx-tools#40): same cases, same messages.
const R = (l, t, r, b) => ({ l, t, r, b });
const grownBy = (r, by) => R(r.l - by, r.t - by, r.r + by, r.b + by);

test("crowdedGap matches the plugin's cases", () => {
  assert.equal(crowdedGap(grownBy(R(0, 0, 100, 60), 6), grownBy(R(110, 0, 210, 60), 6), 12), -2);
  assert.equal(crowdedGap(R(0, 0, 100, 60), R(112, 0, 212, 60), 12), null);
  assert.equal(crowdedGap(R(0, 0, 100, 60), R(105, 0, 205, 60), 12), 5);
  assert.equal(crowdedGap(R(0, 0, 100, 60), R(10, 10, 40, 40), 12), null);
  assert.equal(crowdedGap(R(0, 0, 200, 120), R(190, -10, 210, 10), 12), null);
  assert.equal(crowdedGap(R(0, 0, 100, 20), R(92, 0, 192, 20), 12), -8);
  assert.equal(crowdedGap(R(0, 0, 100, 60), R(111, 0, 211, 60), 12), 11);
  assert.equal(gap(R(0, 0, 10, 10), R(20, 0, 30, 10)), 10);
  assert.ok(contains(R(0, 0, 100, 100), R(0.5, 10, 100.5, 20)) && !contains(R(0, 0, 10, 10), R(5, 5, 15, 15)));
});

test("nearEdge matches the plugin's cases", () => {
  const box = R(0, 0, 100, 100), inner = R(0, 0, 100, 100), outer = R(-6, -6, 106, 106);
  assert.match(nearEdge(box, inner, outer, R(30, 1, 70, 41), 4, 12), /touches the top edge/);
  assert.equal(nearEdge(box, inner, outer, R(30, -20, 70, 20), 4, 12), null);
  assert.match(nearEdge(box, inner, outer, R(30, -10, 70, 30), 4, 12), /grazes the top edge/);
  assert.equal(nearEdge(box, inner, outer, R(30, 10, 70, 50), 4, 12), null);
  assert.equal(nearEdge(box, inner, outer, R(0, 0, 100, 100), 4, 12), null);
  assert.match(nearEdge(box, inner, outer, R(110, 20, 150, 60), 4, 12), /4 px beside its right edge/);
  assert.equal(nearEdge(box, inner, outer, R(130, 20, 170, 60), 4, 12), null);
  assert.notEqual(nearEdge(box, R(4, 4, 96, 96), box, R(30, 5, 70, 45), 4, 12), null);
});

test("paddingIssues matches the plugin's cases", () => {
  const pill = paddingIssues(R(0, 0, 300, 60), R(10, 15, 120, 45), 12, false);
  assert.ok(pill.length >= 1 && /180 px on the right/.test(pill[0]), pill.join(" | "));
  assert.equal(paddingIssues(R(0, 0, 300, 60), R(60, 15, 240, 45), 12, false).length, 0);
  const uneven = paddingIssues(R(0, 0, 200, 60), R(6, 10, 180, 50), 12, false);
  assert.ok(uneven.length === 1 && /left\/right padding 6 \/ 20 px/.test(uneven[0]), uneven.join(" | "));
  const narrow = paddingIssues(R(0, 0, 400, 60), R(140, 15, 260, 45), 12, false);
  assert.ok(narrow.length === 1 && /fills 30%/.test(narrow[0]), narrow.join(" | "));
  assert.equal(paddingIssues(R(0, 0, 400, 60), R(140, 15, 260, 45), 12, true).length, 0);
  const third = paddingIssues(R(0, 0, 300, 60), R(10, 15, 200, 45), 12, false);
  assert.ok(third.length === 1 && /10 px empty on the left, 100 px on the right of 300 px/.test(third[0]), third.join(" | "));
  const half = paddingIssues(R(0, 0, 400, 60), R(110, 15, 290, 45), 12, false);
  assert.ok(half.length === 1 && /fills 45%/.test(half[0]), half.join(" | "));
  assert.deepEqual(SPACING, { gap: 12, floor: 4, touch: 4, breakOut: 0.25, listGap: 6, listFloor: 2 });
});

test("the seven screens match the plugin's SCREEN_PRESETS", () => {
  assert.deepEqual(SCREENS.map((s) => `${s.name} ${s.w}x${s.h}`), [
    "phone_small 640x360", "phone 749x368", "tablet 1024x768", "tablet_large 1366x1024", "desktop 1280x720", "desktop_hd 1920x1080", "vr 687x678",
  ]);
});

// View checks on small trees under a ScreenGui > Screen frame.
function screenTree(children) {
  const nodes = [{ id: "G", parent: null, class: "ScreenGui", name: "G", props: {} }, { id: "G.Screen", parent: "G", class: "Frame", name: "Screen", props: { Size: [1, 0, 1, 0], BackgroundTransparency: 1 } }];
  const walk = (s, parent) => {
    const id = `${parent}.${s.name}`;
    nodes.push({ id, parent, class: s.class, name: s.name, props: s.props ?? {} });
    for (const c of s.children ?? []) walk(c, id);
  };
  for (const c of children) walk(c, "G.Screen");
  return nodes;
}
const codesAt = (nodes, w, h) => checkView(nodes, layout(nodes, { w, h }), { w, h }).map((i) => `${i.code} ${i.id}`).sort();
const button = (name, x, y, w, h, extra = {}) => ({ name, class: "TextButton", props: { Position: [0, x, 0, y], Size: [0, w, 0, h], Text: "", ...extra } });

test("crowded: two buttons 8 or 11 px apart at 1080p (it needs 12); 14 px is fine", () => {
  assert.deepEqual(codesAt(screenTree([button("A", 100, 100, 100, 50), button("B", 208, 100, 100, 50)]), 1920, 1080), ["crowded G.Screen.A"]);
  assert.deepEqual(codesAt(screenTree([button("A", 100, 100, 100, 50), button("B", 211, 100, 100, 50)]), 1920, 1080), ["crowded G.Screen.A"]);
  assert.deepEqual(codesAt(screenTree([button("A", 100, 100, 100, 50), button("B", 214, 100, 100, 50)]), 1920, 1080), []);
});

test("small_target, off_screen (not inside a ScrollingFrame), overlap outside layouts", () => {
  assert.deepEqual(codesAt(screenTree([button("A", 10, 10, 30, 30)]), 640, 360), ["small_target G.Screen.A"]);
  assert.deepEqual(codesAt(screenTree([button("A", 10, 10, 42, 42)]), 640, 360), ["small_target G.Screen.A"]);
  assert.deepEqual(codesAt(screenTree([button("A", 10, 330, 100, 50)]), 640, 360), ["off_screen G.Screen.A"]); // past the bottom
  assert.deepEqual(codesAt(screenTree([button("A", 600, 10, 100, 50)]), 640, 360), ["off_screen G.Screen.A"]);
  const scroll = { name: "S", class: "ScrollingFrame", props: { Size: [0, 200, 0, 100], BackgroundTransparency: 1 }, children: [button("A", 10, 300, 100, 50)] };
  assert.deepEqual(codesAt(screenTree([scroll]), 640, 360), []);
  const codes = codesAt(screenTree([button("A", 100, 100, 100, 50), button("B", 150, 120, 100, 50)]), 1920, 1080);
  assert.ok(codes.includes("overlap G.Screen.A"), codes.join(", "));
});

test("an Inner stroke draws inside its box: framed boxes 14 px apart at 1080p aren't crowded", () => {
  const framed = (name, x) => ({ name, class: "Frame", props: { Position: [0, x, 0, 100], Size: [0, 100, 0, 50], BackgroundTransparency: 0 }, children: [
    { name: "S", class: "UIStroke", props: { Thickness: 3, ApplyStrokeMode: "Border", BorderStrokePosition: "Inner" } }] });
  assert.deepEqual(codesAt(screenTree([framed("A", 100), framed("B", 214)]), 1920, 1080), []);
});

test("text_overflow when the minimum size can't fit on one line", () => {
  const label = { name: "L", class: "TextLabel", props: { Size: [0, 60, 0, 20], Text: "Legendary Blade of Night", TextScaled: true, Font: "SourceSansBold", BackgroundTransparency: 1 }, children: [{ name: "C", class: "UITextSizeConstraint", props: { MinTextSize: 14, MaxTextSize: 24 } }] };
  assert.deepEqual(codesAt(screenTree([label]), 640, 360), ["text_overflow G.Screen.L"]);
});

test("lopsided: short text pushed left in a wide filled pill", () => {
  const pill = { name: "P", class: "TextLabel", props: { Position: [0, 20, 0, 20], Size: [0, 300, 0, 60], Text: "[E] Roll", TextScaled: true, Font: "SourceSansBold", TextXAlignment: "Left", BackgroundTransparency: 0 }, children: [
    { name: "C", class: "UITextSizeConstraint", props: { MinTextSize: 12, MaxTextSize: 24 } },
    { name: "Pad", class: "UIPadding", props: { PaddingLeft: [0, 10], PaddingRight: [0, 10], PaddingTop: [0, 15], PaddingBottom: [0, 15] } }] };
  assert.deepEqual(codesAt(screenTree([pill]), 1920, 1080), ["lopsided G.Screen.P"]);
  pill.props.TextXAlignment = "Center";
  assert.deepEqual(codesAt(screenTree([pill]), 1920, 1080), ["lopsided G.Screen.P"]); // still fills under half of a wide bar
  pill.props.Size = [0, 110, 0, 60];
  assert.deepEqual(codesAt(screenTree([pill]), 1920, 1080), []);
});

test("near_edge: an icon touching its card's top edge from inside", () => {
  const card = { name: "Card", class: "Frame", props: { Position: [0, 100, 0, 100], Size: [0, 200, 0, 200], BackgroundTransparency: 0 }, children: [
    { name: "Icon", class: "Frame", props: { Position: [0, 50, 0, 1], Size: [0, 100, 0, 100], BackgroundTransparency: 0 } }] };
  const codes = codesAt(screenTree([card]), 1920, 1080);
  assert.ok(codes.includes("near_edge G.Screen.Card.Icon"), codes.join(", "));
});

test("nearEdge skips the sides along a scroll axis: scrolled content runs under them", () => {
  const box = R(0, 0, 100, 100), inner = R(0, 0, 100, 100), outer = R(-6, -6, 106, 106);
  assert.equal(nearEdge(box, inner, outer, R(30, 1, 70, 41), 4, 12, "Y"), null);
  assert.equal(nearEdge(box, inner, outer, R(30, -10, 70, 30), 4, 12, "Y"), null);
  assert.match(nearEdge(box, inner, outer, R(30, 1, 70, 41), 4, 12, "X"), /touches the top edge/);
  assert.equal(nearEdge(box, inner, outer, R(110, 20, 150, 60), 4, 12, "X"), null);
  assert.match(nearEdge(box, inner, outer, R(110, 20, 150, 60), 4, 12, "Y"), /4 px beside its right edge/);
  assert.match(nearEdge(box, inner, outer, R(1, 30, 41, 70), 4, 12, "Y"), /touches the left edge/);
  assert.equal(nearEdge(box, inner, outer, R(1, 1, 41, 41), 4, 12, "XY"), null);
});

test("near_edge: a row cut by a drawn scrolling window's bottom edge is fine; across its scroll axis it isn't", () => {
  const win = (dir, x) => ({ name: "Win", class: "ScrollingFrame", props: { Position: [0, 100, 0, 100], Size: [0, 300, 0, 200], BackgroundTransparency: 0, ScrollingDirection: dir, CanvasSize: [0, 0, 0, 400] }, children: [
    { name: "Top", class: "Frame", props: { Position: [0, 20, 0, 1], Size: [0, 200, 0, 60], BackgroundTransparency: 0 } },
    { name: "Cut", class: "Frame", props: { Position: [0, 20, 0, 170], Size: [0, 200, 0, 60], BackgroundTransparency: 0 } },
    { name: "Side", class: "Frame", props: { Position: [0, x, 0, 80], Size: [0, 60, 0, 60], BackgroundTransparency: 0 } }] });
  assert.deepEqual(codesAt(screenTree([win("Y", 20)]), 1920, 1080), []);
  assert.deepEqual(codesAt(screenTree([win("Y", 1)]), 1920, 1080), ["near_edge G.Screen.Win.Side"]);
  assert.deepEqual(codesAt(screenTree([win(undefined, 1)]), 1920, 1080), [], "unset, a ScrollingFrame scrolls on XY: every side is let off");
  assert.deepEqual(codesAt(screenTree([win("X", 20)]), 1920, 1080), ["near_edge G.Screen.Win.Cut", "near_edge G.Screen.Win.Top"]);
  const frame = { ...win("Y", 20), class: "Frame" };
  frame.props = { ...frame.props, ClipsDescendants: true };
  const edges = codesAt(screenTree([frame]), 1920, 1080).filter((c) => c.startsWith("near_edge"));
  assert.deepEqual(edges, ["near_edge G.Screen.Win.Cut", "near_edge G.Screen.Win.Top"], "a clipping Frame doesn't scroll");
});

test("the kit's bar shape passes: a filled back and a fill overlaid in a transparent holder", () => {
  const bar = { name: "Bar", class: "Frame", props: { Position: [0, 100, 0, 100], Size: [0, 300, 0, 24], BackgroundTransparency: 1 }, children: [
    { name: "Back", class: "Frame", props: { Size: [1, 0, 1, 0], BackgroundTransparency: 0 } },
    { name: "Fill", class: "Frame", props: { Size: [0.8, 0, 1, 0], BackgroundTransparency: 0 } }] };
  assert.deepEqual(codesAt(screenTree([bar]), 1920, 1080), []);
});

test("checkScreenRoot runs every screen and lists where each issue shows", () => {
  // 10 px apart: fine on phone_small (4 px), crowded where the minimum gap passes 10 px.
  const nodes = screenTree([button("A", 20, 20, 100, 50), button("B", 130, 20, 100, 50)]);
  const issues = checkScreenRoot(nodes);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].code, "crowded");
  assert.deepEqual(issues[0].screens, ["tablet_large", "desktop_hd"]);
});

// A1 §2.6: siblings of one UIListLayout or UIGridLayout that each draw their own fill or stroke may sit
// 6 px apart at 1920x1080 and 2 px at 640x360; everything else keeps 12 px and 4 px.
const listOf = (gap, rows) => ({ name: "List", class: "Frame", props: { Position: [0, 10, 0, 10], Size: [0, 320, 0, 200], BackgroundTransparency: 1 }, children: [
  { name: "Layout", class: "UIListLayout", props: { FillDirection: "Vertical", Padding: [0, gap], SortOrder: "LayoutOrder" } }, ...rows] });
const filledRow = (name) => ({ name, class: "Frame", props: { Size: [0, 300, 0, 50], BackgroundTransparency: 0 } });
const strokedRow = (name) => ({ name, class: "Frame", props: { Size: [0, 300, 0, 50], BackgroundTransparency: 1 }, children: [
  { name: "S", class: "UIStroke", props: { Thickness: 2, ApplyStrokeMode: "Border" } }] });
const holderRow = (name) => ({ name, class: "Frame", props: { Size: [0, 300, 0, 50], BackgroundTransparency: 1 }, children: [
  { name: "Fill", class: "Frame", props: { Size: [1, 0, 1, 0], BackgroundTransparency: 0 } }] });

test("a list's rows that draw their own fill may sit 6 px apart at 1080p and 2 px at 640x360", () => {
  assert.deepEqual(codesAt(screenTree([listOf(6, [filledRow("A"), filledRow("B")])]), 1920, 1080), []);
  assert.deepEqual(codesAt(screenTree([listOf(5, [filledRow("A"), filledRow("B")])]), 1920, 1080), ["crowded G.Screen.List.A"]);
  assert.deepEqual(codesAt(screenTree([listOf(2, [filledRow("A"), filledRow("B")])]), 640, 360), []);
  assert.deepEqual(codesAt(screenTree([listOf(1.5, [filledRow("A"), filledRow("B")])]), 640, 360), ["crowded G.Screen.List.A"]);
});

test("a row outlined by its own stroke counts too, measured on the stroke's outer edge", () => {
  assert.deepEqual(codesAt(screenTree([listOf(10, [strokedRow("A"), strokedRow("B")])]), 1920, 1080), []);
  assert.deepEqual(codesAt(screenTree([listOf(9, [strokedRow("A"), strokedRow("B")])]), 1920, 1080), ["crowded G.Screen.List.A"]);
});

test("rows whose fill is on a child keep 12 px; so do siblings outside a list", () => {
  assert.deepEqual(codesAt(screenTree([listOf(6, [holderRow("A"), holderRow("B")])]), 1920, 1080), ["crowded G.Screen.List.A"]);
  const free = { name: "Free", class: "Frame", props: { Position: [0, 100, 0, 100], Size: [0, 400, 0, 400], BackgroundTransparency: 1 }, children: [
    { name: "A", class: "Frame", props: { Size: [0, 300, 0, 50], BackgroundTransparency: 0 } },
    { name: "B", class: "Frame", props: { Position: [0, 0, 0, 56], Size: [0, 300, 0, 50], BackgroundTransparency: 0 } }] };
  assert.deepEqual(codesAt(screenTree([free]), 1920, 1080), ["crowded G.Screen.Free.A"]);
});

test("every UIStroke counts: a button with a text outline and a box stroke draws past its box by the box stroke", () => {
  const outlined = (name, x) => button(name, x, 100, 100, 50, { Text: "Go", Font: "FredokaOne", TextScaled: true });
  const strokes = [
    { name: "Glyphs", class: "UIStroke", props: { Thickness: 2, ApplyStrokeMode: "Contextual" } },
    { name: "Box", class: "UIStroke", props: { Thickness: 6, ApplyStrokeMode: "Border" } }];
  const a = { ...outlined("A", 100), children: strokes }, b = { ...outlined("B", 218), children: strokes };
  const nodes = screenTree([a, b]);
  assert.deepEqual(codesAt(nodes, 1920, 1080), ["crowded G.Screen.A"]);
  const out = layout(nodes, { w: 1920, h: 1080 });
  assert.deepEqual(out.drawn.get("G.Screen.A"), R(94, 94, 206, 156));
  assert.equal(out.text.get("G.Screen.A").stroke, 2);
});

test("stacked strokes: the widest Outer one sets the drawn edge, an Inner one adds nothing outside", () => {
  const framed = (name, x) => ({ name, class: "Frame", props: { Position: [0, x, 0, 100], Size: [0, 100, 0, 50], BackgroundTransparency: 0 }, children: [
    { name: "Inside", class: "UIStroke", props: { Thickness: 2, ApplyStrokeMode: "Border", BorderStrokePosition: "Inner" } },
    { name: "Rim", class: "UIStroke", props: { Thickness: 3, ApplyStrokeMode: "Border", BorderStrokePosition: "Outer" } },
    { name: "Ink", class: "UIStroke", props: { Thickness: 5, ApplyStrokeMode: "Border", BorderStrokePosition: "Outer" } }] });
  assert.deepEqual(codesAt(screenTree([framed("A", 100), framed("B", 222)]), 1920, 1080), []);
  assert.deepEqual(codesAt(screenTree([framed("A", 100), framed("B", 221)]), 1920, 1080), ["crowded G.Screen.A"]);
  const out = layout(screenTree([framed("A", 100)]), { w: 1920, h: 1080 });
  assert.deepEqual(out.drawn.get("G.Screen.A"), R(95, 95, 205, 155));
});

test("rows need the list gap only when both draw their own box; a grid's cells get it too", () => {
  assert.deepEqual(codesAt(screenTree([listOf(6, [filledRow("A"), holderRow("B")])]), 1920, 1080), ["crowded G.Screen.List.A"]);
  const gridOf = (gap, rows) => ({ ...listOf(0, rows), children: [
    { name: "Grid", class: "UIGridLayout", props: { CellSize: [0, 300, 0, 50], CellPadding: [0, 0, 0, gap], SortOrder: "LayoutOrder" } }, ...rows] });
  assert.deepEqual(codesAt(screenTree([gridOf(6, [filledRow("A"), filledRow("B")])]), 1920, 1080), []);
  assert.deepEqual(codesAt(screenTree([gridOf(5, [filledRow("A"), filledRow("B")])]), 1920, 1080), ["crowded G.Screen.List.A"]);
});

test("a Center stroke draws half outside, an Inner one nothing, and stacked Outer strokes take the widest in any order", () => {
  const box = (name, x, strokes) => ({ name, class: "Frame", props: { Position: [0, x, 0, 100], Size: [0, 100, 0, 50], BackgroundTransparency: 0 },
    children: strokes.map(([th, where], i) => ({ name: `S${i}`, class: "UIStroke", props: { Thickness: th, ApplyStrokeMode: "Border", BorderStrokePosition: where } })) });
  const drawn = (strokes) => layout(screenTree([box("A", 100, strokes)]), { w: 1920, h: 1080 }).drawn.get("G.Screen.A");
  const centre = [[4, "Center"]];
  assert.deepEqual(codesAt(screenTree([box("A", 100, centre), box("B", 216, centre)]), 1920, 1080), []);
  assert.deepEqual(codesAt(screenTree([box("A", 100, centre), box("B", 215, centre)]), 1920, 1080), ["crowded G.Screen.A"]);
  assert.deepEqual(drawn(centre), R(98, 98, 202, 152));
  assert.deepEqual(drawn([[4, "Inner"]]), R(100, 100, 200, 150));
  const wideFirst = [[5, "Outer"], [3, "Outer"]];
  assert.deepEqual(codesAt(screenTree([box("A", 100, wideFirst), box("B", 221, wideFirst)]), 1920, 1080), ["crowded G.Screen.A"]);
  assert.deepEqual(drawn(wideFirst), R(95, 95, 205, 155));
});
