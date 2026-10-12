import { test } from "node:test";
import assert from "node:assert/strict";
import { layout } from "../lib/uikit/layout.mjs";
import { textWidth, MARGIN } from "../lib/uikit/metrics.mjs";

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

test("P11: an explicit CanvasSize scales against the parent's content box; the canvas holds the children and their padding", () => {
  const scroller = (name, x, extra = {}, pad = null) => ({ name, class: "ScrollingFrame", props: { Size: [0, 300, 0, 200], Position: [0, x, 0, 0], CanvasSize: [0, 0, 2, 0], AutomaticCanvasSize: "None", ScrollBarThickness: 6, VerticalScrollBarInset: "Always", BorderSizePixel: 0, ...extra }, children: [
    ...(pad ? [{ name: "Pad", class: "UIPadding", props: pad }] : []),
    { name: "L", class: "UIListLayout", props: { Padding: [0.05, 0], SortOrder: "LayoutOrder" } },
    { name: "A", class: "Frame", props: { Size: [1, 0, 0.25, 0], LayoutOrder: 1 } },
    { name: "B", class: "Frame", props: { Size: [0.5, 0, 0.25, 0], LayoutOrder: 2 } }] });
  const nodes = screen([
    scroller("S1", 0),
    scroller("S2", 350, { VerticalScrollBarInset: "None" }),
    scroller("S3", 700, {}, { PaddingLeft: [0.1, 0], PaddingRight: [0.1, 0], PaddingTop: [0.05, 0], PaddingBottom: [0.05, 0] }),
    { name: "H2", class: "Frame", props: { Size: [0, 400, 0, 300], Position: [0, 0, 0, 300] }, children: [
      { name: "Pad", class: "UIPadding", props: { PaddingTop: [0, 50], PaddingBottom: [0, 50], PaddingLeft: [0, 20], PaddingRight: [0, 20] } },
      { name: "S", class: "ScrollingFrame", props: { Size: [1, 0, 0.5, 0], CanvasSize: [0, 0, 2, 0], ScrollBarThickness: 6, VerticalScrollBarInset: "Always", BorderSizePixel: 0 } }] },
  ]);
  const out = layout(nodes, { w: 1000, h: 600 });
  // Studio: canvas 294x1200 (2 x the Screen's 600), A 294x300 at 0,0, B 147x300 at 0,360
  assert.equal(out.canvas.get("G.Screen.S1"), 1200);
  assert.deepEqual(at(out, "G.Screen.S1.A"), [0, 0, 294, 300]);
  assert.deepEqual(at(out, "G.Screen.S1.B"), [0, 360, 147, 300]);
  // Inset None: the canvas keeps the frame's width (the bar draws over it)
  assert.deepEqual(at(out, "G.Screen.S2.A"), [350, 0, 300, 300]);
  // UIPadding scales against the canvas: 29.4 = 0.1 x 294, 60 = 0.05 x 1200
  assert.deepEqual(at(out, "G.Screen.S3.A"), [729, 60, 235.2, 270]);
  assert.deepEqual(at(out, "G.Screen.S3.B"), [729, 384, 117.6, 270]);
  // In a padded parent the canvas scales against the parent's content box: 2 x (300 - 100)
  assert.deepEqual(at(out, "G.Screen.H2.S"), [20, 350, 360, 100]);
  assert.equal(out.canvas.get("G.Screen.H2.S"), 400);
});

test("P11c: a ScrollingFrame's 1 px default border narrows its window; a canvas never runs shorter than the window", () => {
  const grid = (name, x, border) => ({ name, class: "ScrollingFrame", props: { Size: [0, 300, 0, 200], Position: [0, x, 0, 0], ScrollBarThickness: 6, VerticalScrollBarInset: "Always", AutomaticCanvasSize: "Y", CanvasSize: [0, 0, 0, 0], ...(border === undefined ? {} : { BorderSizePixel: border }) }, children: [
    { name: "L", class: "UIGridLayout", props: { CellSize: [0.5, -4, 0, 10000], CellPadding: [0, 8, 0, 8] }, children: [{ name: "A", class: "UIAspectRatioConstraint", props: { AspectRatio: 1 } }] },
    { name: "C1", class: "Frame", props: { LayoutOrder: 1 } }] });
  const nodes = screen([grid("B1", 0, 1), grid("B0", 400, 0), grid("BD", 800),
    { name: "Small", class: "ScrollingFrame", props: { Size: [0, 300, 0, 200], Position: [0, 0, 0, 300], CanvasSize: [0, 0, 0.1, 0], ScrollBarThickness: 6, VerticalScrollBarInset: "Always", BorderSizePixel: 0 } }]);
  const out = layout(nodes, { w: 1200, h: 600 });
  assert.equal(at(out, "G.Screen.B1.C1")[2], 142.5); // Studio: 142.5 (window 293)
  assert.equal(at(out, "G.Screen.B0.C1")[2], 143); // Studio: 143 (window 294)
  assert.equal(at(out, "G.Screen.BD.C1")[2], 142.5); // the default border is 1
  assert.equal(out.canvas.get("G.Screen.Small"), 200); // Studio: 0.1 x 600 = 60 asked, 200 (the window) given
});

test("P12: grid cells and their Scale padding count against a padded canvas; the canvas grows to the rows", () => {
  const grid = { name: "L", class: "UIGridLayout", props: { CellSize: [0.45, 0, 0, 10000], CellPadding: [0.1, 0, 0, 12], SortOrder: "LayoutOrder" }, children: [{ name: "A", class: "UIAspectRatioConstraint", props: { AspectRatio: 1 } }] };
  const pad = { name: "Pad", class: "UIPadding", props: { PaddingLeft: [0.1, 0], PaddingRight: [0.1, 0] } };
  const cells = (n) => Array.from({ length: n }, (_, i) => ({ name: `C${i + 1}`, class: "Frame", props: { LayoutOrder: i + 1 } }));
  const nodes = screen([{ name: "S", class: "ScrollingFrame", props: { Size: [0, 300, 0, 400], CanvasSize: [0, 0, 0, 0], AutomaticCanvasSize: "Y", ScrollBarThickness: 6, VerticalScrollBarInset: "None", BorderSizePixel: 0 }, children: [pad, grid, ...cells(7)] }]);
  const out = layout(nodes, { w: 1000, h: 600 });
  // Studio: cells 108x108 at x 30 and 162 (0.45 and 0.1 of the 240 px content box), rows 120 apart, canvas 468 tall
  assert.deepEqual(at(out, "G.Screen.S.C1"), [30, 0, 108, 108]);
  assert.deepEqual(at(out, "G.Screen.S.C2"), [162, 0, 108, 108]);
  assert.deepEqual(at(out, "G.Screen.S.C3"), [30, 120, 108, 108]);
  assert.deepEqual(at(out, "G.Screen.S.C7"), [30, 360, 108, 108]);
  assert.equal(out.canvas.get("G.Screen.S"), 468);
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

// A2 probes (docs/notes/2026-10-04-studio-layout-probes.md, "Probes for amendment A2").
test("P13: a UIFlexItem Fill child takes the height its list siblings and the padding leave", () => {
  const nodes = screen([{ name: "F", class: "Frame", props: { Size: [0, 1000, 0, 600], BackgroundTransparency: 1 }, children: [
    { name: "L", class: "UIListLayout", props: { Padding: [0, 10], SortOrder: "LayoutOrder", HorizontalAlignment: "Center" } },
    { name: "A", class: "Frame", props: { Size: [0.5, 0, 0.2, 0], LayoutOrder: 1 }, children: [
      { name: "Max", class: "UISizeConstraint", props: { MaxSize: [300, 60] } }] },
    { name: "G", class: "Frame", props: { Size: [1, 0, 0.5, 0], LayoutOrder: 2 }, children: [
      { name: "Flex", class: "UIFlexItem", props: { FlexMode: "Fill" } }] },
  ] }]);
  const out = layout(nodes, { w: 1920, h: 1080 });
  assert.deepEqual([at(out, "G.Screen.F.A"), at(out, "G.Screen.F.G")], [[350, 0, 300, 60], [0, 70, 1000, 530]]);
});

test("P14: a grid centred across its frame centres the block of capped cells, every row at the same columns", () => {
  const nodes = screen([{ name: "F", class: "Frame", props: { Size: [0, 1000, 0, 600], BackgroundTransparency: 1 }, children: [
    { name: "L", class: "UIGridLayout", props: { CellSize: [0.3, 0, 0, 10000], CellPadding: [0.02, 0, 0, 6], HorizontalAlignment: "Center", SortOrder: "LayoutOrder" }, children: [
      { name: "A", class: "UIAspectRatioConstraint", props: { AspectRatio: 0.75 } },
      { name: "Max", class: "UISizeConstraint", props: { MaxSize: [140, 1000] } }] },
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({ name: `C${i}`, class: "Frame", props: { LayoutOrder: i } })),
  ] }]);
  const out = layout(nodes, { w: 1920, h: 1080 });
  assert.deepEqual([1, 2, 6, 7, 8].map((i) => at(out, `G.Screen.F.C${i}`)), [
    [30, 0, 140, 186.67], [190, 0, 140, 186.67], [830, 0, 140, 186.67], [30, 193, 140, 186.67], [190, 193, 140, 186.67]]);
  // Fewer cells than columns: the cells there are centred.
  const three = layout(nodes.filter((n) => !/\.C[4-8]$/.test(n.id)), { w: 1920, h: 1080 });
  assert.deepEqual([1, 2, 3].map((i) => at(three, `G.Screen.F.C${i}`)), [[270, 0, 140, 186.67], [430, 0, 140, 186.67], [590, 0, 140, 186.67]]);
});

test("P16: two UIFlexItem Fill children of a row share what is left equally", () => {
  const kid = (name, w, order, fill) => ({ name, class: "Frame", props: { Size: [0, w, 0, 50], LayoutOrder: order },
    children: fill ? [{ name: "Flex", class: "UIFlexItem", props: { FlexMode: "Fill" } }] : [] });
  const nodes = screen([{ name: "F", class: "Frame", props: { Size: [0, 1000, 0, 200], BackgroundTransparency: 1 }, children: [
    { name: "L", class: "UIListLayout", props: { FillDirection: "Horizontal", Padding: [0, 10], SortOrder: "LayoutOrder" } },
    kid("A", 300, 1, false), kid("B", 100, 2, true), kid("C", 200, 3, true)] }]);
  const out = layout(nodes, { w: 1920, h: 1080 });
  assert.deepEqual(["A", "B", "C"].map((k) => at(out, `G.Screen.F.${k}`)), [[0, 0, 300, 50], [310, 0, 290, 50], [610, 0, 390, 50]]);
});

test("P17: a grid aligned right puts its block of capped cells, or its few cells, against the right", () => {
  const grid = (n) => screen([{ name: "F", class: "Frame", props: { Size: [0, 1000, 0, 600], BackgroundTransparency: 1 }, children: [
    { name: "L", class: "UIGridLayout", props: { CellSize: [0.3, 0, 0, 10000], CellPadding: [0.02, 0, 0, 6], HorizontalAlignment: "Right", SortOrder: "LayoutOrder" }, children: [
      { name: "A", class: "UIAspectRatioConstraint", props: { AspectRatio: 0.75 } },
      { name: "Max", class: "UISizeConstraint", props: { MaxSize: [140, 1000] } }] },
    ...Array.from({ length: n }, (_, i) => ({ name: `C${i + 1}`, class: "Frame", props: { LayoutOrder: i + 1 } })),
  ] }]);
  const xs = (n, ids) => { const out = layout(grid(n), { w: 1920, h: 1080 }); return ids.map((i) => at(out, `G.Screen.F.C${i}`).slice(0, 2)); };
  assert.deepEqual(xs(8, [1, 6, 7, 8]), [[60, 0], [860, 0], [60, 193], [220, 193]]);
  assert.deepEqual(xs(3, [1, 2, 3]), [[540, 0], [700, 0], [860, 0]]);
});

// P15 pins what layout.mjs already does: the full page relies on it (A2 §2).
test("P15: a MaxSize under a grid caps every cell, so a wider frame fits more columns", () => {
  const grid = (w) => screen([{ name: "F", class: "Frame", props: { Size: [0, w, 0, 400], BackgroundTransparency: 1 }, children: [
    { name: "L", class: "UIGridLayout", props: { CellSize: [0.3, 0, 0, 10000], CellPadding: [0.02, 0, 0, 6] }, children: [
      { name: "A", class: "UIAspectRatioConstraint", props: { AspectRatio: 0.75 } },
      { name: "Max", class: "UISizeConstraint", props: { MaxSize: [240, 320] } }] },
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({ name: `C${i}`, class: "Frame", props: { LayoutOrder: i } })),
  ] }]);
  const cells = (w) => { const out = layout(grid(w), { w: 1920, h: 1080 }); return [1, 2, 7].map((i) => at(out, `G.Screen.F.C${i}`)); };
  assert.deepEqual(cells(600), [[0, 0, 180, 240], [192, 0, 180, 240], [0, 492, 180, 240]]);
  assert.deepEqual(cells(1800), [[0, 0, 240, 320], [276, 0, 240, 320], [0, 326, 240, 320]]);
});

// Fix round 3, step 8: a card name that doesn't fit one line wraps to two (TextWrapped). Studio scales wrapped text to
// the largest size whose lines, broken between words, fit the box; the predictor follows a greedy word wrap.
test("a TextWrapped, TextScaled label takes the largest size whose greedy word wrap fits its box", () => {
  const font = "FredokaOne", text = "Gummy Bear King";
  const label = (name, extra) => ({ name, class: "TextLabel", props: { Size: [0, 85, 0, 40], Text: text, TextScaled: true, Font: font, ...extra }, children: [{ name: "C", class: "UITextSizeConstraint", props: { MinTextSize: 14, MaxTextSize: 40 } }] });
  const nodes = screen([label("Wrap", { TextWrapped: true }), label("One", { Position: [0, 0, 0, 60] })]);
  const out = layout(nodes, { w: 1000, h: 600 });
  // The same rule, written out: lines broken between words, each within the box with the 5% margin, stacked within its height.
  const lines = (s) => {
    let n = 1, cur = "";
    for (const w of text.split(" ")) {
      const next = cur ? `${cur} ${w}` : w;
      if (textWidth(next, font, s) * MARGIN <= 85) cur = next;
      else if (textWidth(w, font, s) * MARGIN <= 85) [n, cur] = [n + 1, w];
      else return Infinity;
    }
    return n;
  };
  let want = 40;
  while (want >= 14 && lines(want) * want > 40) want--;
  const wrap = out.text.get("G.Screen.Wrap");
  assert.ok(want >= 14 && lines(want) === 2, `${want} px on ${lines(want)} lines`);
  assert.equal(wrap.size, want);
  assert.ok(Math.abs(wrap.ink.b - wrap.ink.t - 2 * want) < 1e-6, "two lines tall");
  assert.ok(wrap.ink.r - wrap.ink.l <= 85 + 1e-6);
  // On one line the same text doesn't reach the smallest size.
  assert.equal(out.text.get("G.Screen.One").size, null);
});
