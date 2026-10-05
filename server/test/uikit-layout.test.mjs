import { test } from "node:test";
import assert from "node:assert/strict";
import { layout } from "../lib/uikit/layout.mjs";

// Tiny node builders. Ids are dotted paths, the root is a ScreenGui whose
// Screen frame is sized to the screen (as lint's virtual screens do).
let seq = 0;
function tree(spec) {
  const nodes = [];
  const walk = (s, parent) => {
    const id = parent ? `${parent}.${s.name ?? `n${++seq}`}` : s.name;
    nodes.push({ id, parent, class: s.class, name: id.split(".").pop(), props: s.props ?? {} });
    for (const c of s.children ?? []) walk(c, id);
  };
  walk(spec, null);
  return nodes;
}
const screen = (children) => tree({ name: "G", class: "ScreenGui", children: [{ name: "Screen", class: "Frame", props: { Size: [1, 0, 1, 0] }, children }] });
const box = (r) => [Math.round(r.l), Math.round(r.t), Math.round((r.r - r.l) * 100) / 100, Math.round((r.b - r.t) * 100) / 100];
const at = (out, id) => box(out.rects.get(id));

test("P1: an aspect constraint under a grid shapes every cell, and wrapping uses the shaped size", () => {
  const nodes = screen([{ name: "G", class: "Frame", props: { Size: [0, 400, 0, 600] }, children: [
    { name: "L", class: "UIGridLayout", props: { CellSize: [1 / 3, -8, 0, 50], CellPadding: [0, 8, 0, 8] }, children: [
      { name: "A", class: "UIAspectRatioConstraint", props: { AspectRatio: 0.8 } }] },
    ...[1, 2, 3, 4, 5].map((i) => ({ name: `C${i}`, class: "Frame", props: { LayoutOrder: i } })),
  ] }]);
  const out = layout(nodes, { w: 1000, h: 600 });
  assert.deepEqual([1, 2, 3, 4, 5].map((i) => at(out, `G.Screen.G.C${i}`)), [[0, 0, 40, 50], [48, 0, 40, 50], [96, 0, 40, 50], [144, 0, 40, 50], [192, 0, 40, 50]]);
});

test("P2: a MinSize under a grid lowers the column count", () => {
  const nodes = screen([{ name: "G2", class: "Frame", props: { Size: [0, 300, 0, 600], Position: [0, 450, 0, 0] }, children: [
    { name: "L", class: "UIGridLayout", props: { CellSize: [0.25, -6, 0, 60], CellPadding: [0, 6, 0, 6] }, children: [
      { name: "S", class: "UISizeConstraint", props: { MinSize: [90, 60] } }] },
    ...[1, 2, 3, 4, 5].map((i) => ({ name: `D${i}`, class: "Frame", props: { LayoutOrder: i } })),
  ] }]);
  const out = layout(nodes, { w: 1000, h: 600 });
  assert.deepEqual([1, 2, 3, 4, 5].map((i) => at(out, `G.Screen.G2.D${i}`)), [[450, 0, 90, 60], [546, 0, 90, 60], [642, 0, 90, 60], [450, 66, 90, 60], [546, 66, 90, 60]]);
});

test("P4-P6: padding scales against the element; list padding and child scale against the padded box", () => {
  const nodes = screen([{ name: "P", class: "Frame", props: { Size: [0, 200, 0, 400], Position: [0, 780, 0, 0] }, children: [
    { name: "Pad", class: "UIPadding", props: { PaddingLeft: [0.1, 0], PaddingRight: [0.1, 0], PaddingTop: [0.05, 0], PaddingBottom: [0.05, 0] } },
    { name: "L", class: "UIListLayout", props: { Padding: [0.05, 0], SortOrder: "LayoutOrder" } },
    { name: "A", class: "Frame", props: { Size: [1, 0, 0.2, 0], LayoutOrder: 1 } },
    { name: "B", class: "Frame", props: { Size: [0.5, 0, 0.2, 0], LayoutOrder: 2 } },
  ] }]);
  const out = layout(nodes, { w: 1000, h: 600 });
  assert.deepEqual(at(out, "G.Screen.P.A"), [800, 20, 160, 72]);
  assert.deepEqual(at(out, "G.Screen.P.B"), [800, 110, 80, 72]);
});

test("P7: the aspect ratio fits inside the scale box, after Min/Max clamps it", () => {
  const nodes = screen([
    { name: "Q", class: "Frame", props: { AnchorPoint: [0.5, 0.5], Position: [0.5, 0, 0.5, 0], Size: [0.6, 0, 0.7, 0] }, children: [
      { name: "A", class: "UIAspectRatioConstraint", props: { AspectRatio: 1.5 } }] },
    { name: "Q2", class: "Frame", props: { AnchorPoint: [0.5, 0.5], Position: [0.5, 0, 0.5, 0], Size: [0.9, 0, 0.9, 0] }, children: [
      { name: "A", class: "UIAspectRatioConstraint", props: { AspectRatio: 1.5 } },
      { name: "S", class: "UISizeConstraint", props: { MaxSize: [600, 350] } }] },
  ]);
  const out = layout(nodes, { w: 1000, h: 600 });
  assert.deepEqual(at(out, "G.Screen.Q"), [200, 100, 600, 400]);
  assert.deepEqual(at(out, "G.Screen.Q2"), [238, 125, 525, 350]);
});

test("P3: grid cells in a scrolling frame scale against the canvas (window less the scroll bar)", () => {
  const nodes = screen([{ name: "SF", class: "ScrollingFrame", props: { Size: [0, 300, 0, 200], ScrollBarThickness: 6, VerticalScrollBarInset: "Always", AutomaticCanvasSize: "Y", CanvasSize: [0, 0, 0, 0] }, children: [
    { name: "L", class: "UIGridLayout", props: { CellSize: [0.5, -4, 0, 10000], CellPadding: [0, 8, 0, 8] }, children: [
      { name: "A", class: "UIAspectRatioConstraint", props: { AspectRatio: 1 } }] },
    ...[1, 2, 3, 4, 5, 6].map((i) => ({ name: `S${i}`, class: "Frame", props: { LayoutOrder: i } })),
  ] }]);
  const out = layout(nodes, { w: 1000, h: 600 });
  assert.deepEqual(at(out, "G.Screen.SF.S1"), [0, 0, 142.5, 142.5]);
  assert.deepEqual(at(out, "G.Screen.SF.S2"), [151, 0, 142.5, 142.5]);
  assert.deepEqual(at(out, "G.Screen.SF.S5").slice(0, 2), [0, 301]);
  assert.equal(Math.round(out.canvas.get("G.Screen.SF")), 444);
});

test("P9/P10: list alignment on both axes", () => {
  const nodes = screen([
    { name: "L", class: "Frame", props: { Size: [0, 200, 0, 300], Position: [0, 400, 0, 0] }, children: [
      { name: "Lay", class: "UIListLayout", props: { Padding: [0, 10], HorizontalAlignment: "Center", VerticalAlignment: "Center", SortOrder: "LayoutOrder" } },
      { name: "L1", class: "Frame", props: { Size: [0, 100, 0, 50], LayoutOrder: 1 } },
      { name: "L2", class: "Frame", props: { Size: [0, 60, 0, 50], LayoutOrder: 2 } }] },
    { name: "H", class: "Frame", props: { Size: [0, 300, 0, 60], Position: [0, 650, 0, 0] }, children: [
      { name: "Lay", class: "UIListLayout", props: { FillDirection: "Horizontal", Padding: [0.05, 0], HorizontalAlignment: "Right", VerticalAlignment: "Center", SortOrder: "LayoutOrder" } },
      { name: "H1", class: "Frame", props: { Size: [0.2, 0, 0.5, 0], LayoutOrder: 1 } },
      { name: "H2", class: "Frame", props: { Size: [0.3, 0, 1, 0], LayoutOrder: 2 } }] },
  ]);
  const out = layout(nodes, { w: 1000, h: 600 });
  assert.deepEqual(at(out, "G.Screen.L.L1"), [450, 95, 100, 50]);
  assert.deepEqual(at(out, "G.Screen.L.L2"), [470, 155, 60, 50]);
  assert.deepEqual(at(out, "G.Screen.H.H1"), [785, 15, 60, 30]);
  assert.deepEqual(at(out, "G.Screen.H.H2"), [860, 0, 90, 60]);
});

test("T4/T5/T7: text size on one line, clamped, inside the label's padding", () => {
  const label = (name, size, extra = {}, children = []) => ({ name, class: "TextLabel", props: { Size: [0, size[0], 0, size[1]], Text: "Iron Sword", TextScaled: true, Font: "SourceSansBold", ...extra }, children });
  const nodes = screen([
    label("T4", [200, 40]),
    label("T5", [100, 40], { Position: [0, 0, 0, 60] }),
    label("T7", [200, 40], { Position: [0, 0, 0, 120] }, [{ name: "Pad", class: "UIPadding", props: { PaddingLeft: [0, 20], PaddingRight: [0, 20], PaddingTop: [0, 8], PaddingBottom: [0, 8] } }]),
    label("T8", [60, 20], { Position: [0, 0, 0, 180], Text: "Legendary Blade of Night" }, [{ name: "C", class: "UITextSizeConstraint", props: { MinTextSize: 14, MaxTextSize: 24 } }]),
  ]);
  const out = layout(nodes, { w: 1000, h: 600 });
  assert.equal(out.text.get("G.Screen.T4").size, 40);
  assert.equal(Math.floor(out.text.get("G.Screen.T5").size), 24); // Studio: 25 (the 5% margin keeps us under)
  assert.equal(out.text.get("G.Screen.T7").size, 24);
  assert.equal(out.text.get("G.Screen.T8").size, null);
  // ink: centred in the box by default (Roblox's TextXAlignment and TextYAlignment default to Center)
  const ink = out.text.get("G.Screen.T4").ink;
  assert.equal(Math.round(ink.t), 0);
  assert.ok(ink.r - ink.l > 150 && ink.r - ink.l < 160);
});

test("hidden nodes and their children are left out", () => {
  const nodes = screen([{ name: "X", class: "Frame", props: { Size: [0, 10, 0, 10], Visible: false }, children: [{ name: "Y", class: "Frame", props: { Size: [1, 0, 1, 0] } }] }]);
  const out = layout(nodes, { w: 100, h: 100 });
  assert.equal(out.rects.has("G.Screen.X"), false);
  assert.equal(out.rects.has("G.Screen.X.Y"), false);
});

test("drawn rects add a Border stroke outside the box; transparent boxes draw nothing", () => {
  const nodes = screen([
    { name: "F", class: "Frame", props: { Size: [0, 100, 0, 40], BackgroundTransparency: 0 }, children: [{ name: "S", class: "UIStroke", props: { Thickness: 3, ApplyStrokeMode: "Border" } }] },
    { name: "T", class: "Frame", props: { Size: [0, 100, 0, 40], Position: [0, 0, 0, 100], BackgroundTransparency: 1 } },
  ]);
  const out = layout(nodes, { w: 500, h: 500 });
  assert.deepEqual(out.drawn.get("G.Screen.F"), { l: -3, t: -3, r: 103, b: 43 });
  assert.equal(out.drawn.get("G.Screen.T"), null);
});

test("a text's Contextual stroke outlines its glyphs, not its box", () => {
  const nodes = screen([{ name: "T", class: "TextLabel", props: { Size: [0, 200, 0, 40], Text: "Hi", TextScaled: true, BackgroundTransparency: 1 }, children: [
    { name: "S", class: "UIStroke", props: { Thickness: 2 } }] }]);
  const out = layout(nodes, { w: 500, h: 500 });
  assert.equal(out.drawn.get("G.Screen.T"), null);
  assert.equal(out.text.get("G.Screen.T").stroke, 2);
});

test("a list places its children by LayoutOrder, not by the order they were made", () => {
  const nodes = screen([{ name: "L", class: "Frame", props: { Size: [0, 100, 0, 200] }, children: [
    { name: "Lay", class: "UIListLayout", props: { SortOrder: "LayoutOrder" } },
    { name: "B", class: "Frame", props: { Size: [0, 100, 0, 50], LayoutOrder: 2 } },
    { name: "A", class: "Frame", props: { Size: [0, 100, 0, 50], LayoutOrder: 1 } }] }]);
  const out = layout(nodes, { w: 500, h: 500 });
  assert.deepEqual([at(out, "G.Screen.L.A"), at(out, "G.Screen.L.B")], [[0, 0, 100, 50], [0, 50, 100, 50]]);
});

test("a BillboardGui root is its pixel size; a SurfaceGui root is the canvas it is given", () => {
  const bb = tree({ name: "BB", class: "BillboardGui", props: { Size: [0, 160, 0, 40] }, children: [{ name: "F", class: "Frame", props: { Size: [1, 0, 1, 0] } }] });
  assert.deepEqual(at(layout(bb, null), "BB.F"), [0, 0, 160, 40]);
  const sg = tree({ name: "SG", class: "SurfaceGui", props: {}, children: [{ name: "F", class: "Frame", props: { Size: [0.5, 0, 1, 0] } }] });
  assert.deepEqual(at(layout(sg, { w: 400, h: 200 }), "SG.F"), [0, 0, 200, 200]);
});
