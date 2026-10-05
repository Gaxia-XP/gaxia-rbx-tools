import { test } from "node:test";
import assert from "node:assert/strict";
import { SPACING, SCREENS, crowdedGap, nearEdge, paddingIssues, checkView, checkScreenRoot } from "../lib/uikit/verify.mjs";
import { layout } from "../lib/uikit/layout.mjs";
import { gap, contains } from "../lib/uikit/geometry.mjs";

// The pure helpers mirror the plugin's (draft PR Gaxia-XP/Roblox-MCP#40): same cases, same messages.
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
  assert.deepEqual(SPACING, { gap: 12, floor: 4, touch: 4, breakOut: 0.25 });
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
