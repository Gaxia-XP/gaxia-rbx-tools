import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTheme, themeOf, tint } from "../lib/uikit/theme.mjs";
import { makeSkin, faceStops } from "../lib/uikit/skin.mjs";
import { makeKit } from "../lib/uikit/components/kit.mjs";
import { compilePanel } from "../lib/uikit/components/panel.mjs";
import { validate } from "../lib/uikit/validate.mjs";

// A1 §2.2: depth without images. Rim, face and lip are hard stops of the fill's UIGradient (probe notes,
// A1 probes H), which multiplies: white keeps the fill's colour, grey darkens it.
const candy = () => structuredClone(loadTheme("candy-night").raw);
// Candy's white-on-red danger button can't darken further and stay 4.5:1, so faces with a rim get a deeper red.
const deep = () => {
  const raw = candy();
  raw.colors["deep-red"] = "#A01830";
  raw.roles.danger = "deep-red";
  return raw;
};
const modsOf = (piece, cls) => piece.mods.filter((m) => m.class === cls);

test("Candy Night's gloss alone gives the same two stops as before A1", () => {
  const raw = candy();
  delete raw.lip;
  assert.deepEqual(faceStops(themeOf(raw), 44), [[0, "#FFFFFF"], [1, "#D9D9D9"]]);
});

test("a flat face with no rim and no lip draws no gradient", () => {
  const t = loadTheme("after-hours");
  assert.equal(faceStops(t, 44), null);
  assert.deepEqual(modsOf(makeSkin(t).fill("primary", 44), "UIGradient"), []);
});

test("rim, split face and lip are hard stops at their px over the box's height", () => {
  const raw = deep();
  raw.face = { kind: "split", shade: 0.2 };
  raw.rim = { px: 2, shade: 0.1 };
  raw.lip = { px: 4, shade: 0.35 };
  const t = themeOf(raw);
  assert.deepEqual(faceStops(t, 44), [
    [0, "#FFFFFF"], [0.0455, "#FFFFFF"], [0.0465, "#E6E6E6"], [0.5, "#E6E6E6"], [0.501, "#B8B8B8"],
    [0.9091, "#B8B8B8"], [0.9101, "#A6A6A6"], [1, "#A6A6A6"],
  ]);
  const fill = makeSkin(t).fill("secondary", 44);
  assert.deepEqual(modsOf(fill, "UIGradient"), [{ class: "UIGradient", props: { Color: faceStops(t, 44), Rotation: 90 } }]);
});

test("a gloss face under a rim fades from the rim's shade to its own, then meets the lip", () => {
  const raw = deep();
  raw.rim = { px: 2, shade: 0.1 };
  raw.lip = { px: 4, shade: 0.35 };
  assert.deepEqual(faceStops(themeOf(raw), 40), [
    [0, "#FFFFFF"], [0.05, "#FFFFFF"], [0.051, "#E4E4E4"], [0.9, "#C7C7C7"], [0.901, "#A6A6A6"], [1, "#A6A6A6"],
  ]);
});

test("a card gets the lip only: its children aren't tinted, so a rim can't light above the face", () => {
  const raw = deep();
  delete raw.depth; // unlit: the lip alone
  raw.rim = { px: 2, shade: 0.1 };
  raw.lip = { px: 4, shade: 0.35 };
  const skin = makeSkin(themeOf(raw));
  assert.deepEqual(modsOf(skin.fill("card", 100), "UIGradient"), [{ class: "UIGradient", props: { Color: [[0, "#FFFFFF"], [0.96, "#FFFFFF"], [0.961, "#A6A6A6"], [1, "#A6A6A6"]], Rotation: 90 } }]);
  assert.deepEqual(modsOf(makeSkin(loadTheme("after-hours")).fill("card", 100), "UIGradient"), []);
});

test("a framed panel stacks three strokes: outline, the edge colour, outline inside", () => {
  const raw = candy();
  raw.frame = [2, 3, 1];
  const t = themeOf(raw);
  const skin = makeSkin(t);
  assert.deepEqual(modsOf(skin.fill("panel"), "UIStroke"), [
    { class: "UIStroke", props: { ApplyStrokeMode: "Border", BorderStrokePosition: "Outer", Thickness: 5, Color: t.color.outline } },
    { class: "UIStroke", props: { ApplyStrokeMode: "Border", BorderStrokePosition: "Outer", Thickness: 3, Color: t.color.panelEdge } },
    { class: "UIStroke", props: { ApplyStrokeMode: "Border", BorderStrokePosition: "Inner", Thickness: 1, Color: t.color.outline } },
  ]);
  assert.equal(skin.strokePx("panel"), 5);
  raw.frame = [3, 3, 0];
  assert.equal(modsOf(makeSkin(themeOf(raw)).fill("panel"), "UIStroke").length, 2);
});

const pausePanel = (style) => ({ use: "Panel", name: "Pass", title: "Season Pass", size: "small", content: [{ use: "Button", label: "Unlock", style }] });
function compile(spec, theme) {
  const v = validate(spec, theme);
  assert.deepEqual(v.errors, []);
  const kit = makeKit(theme);
  return { ...compilePanel(v.nodes[0], kit), kit };
}

test("a premium button takes the theme's premium colours", () => {
  const raw = candy();
  raw.colors.gold = "#FFCF00";
  raw.colors.cocoa = "#2B1B00"; // not the on-secondary colour, so the label shows which role it took
  Object.assign(raw.roles, { premium: "gold", onPremium: "cocoa", premiumEdge: "secondary-outline" });
  const t = themeOf(raw);
  const out = compile(pausePanel("premium"), t);
  const b = out.nodes.find((n) => n.name === "UnlockButton");
  assert.equal(b.props.BackgroundColor3, "#FFCF00");
  assert.equal(b.props.TextColor3, "#2B1B00");
  assert.deepEqual(out.kit.fixed, []);
});

test("a theme without premium colours draws a premium button as secondary and says so", () => {
  const t = loadTheme("after-hours");
  const out = compile(pausePanel("premium"), t);
  const b = out.nodes.find((n) => n.name === "UnlockButton");
  assert.equal(b.props.BackgroundColor3, t.color.secondary);
  assert.deepEqual(out.kit.fixed, ['Pass: "Unlock" is secondary (After Hours has no premium colour)']);
});

test("themeOf refuses a broken theme the way loadTheme does", () => {
  const raw = candy();
  raw.face = { kind: "shiny", shade: 0.1 };
  assert.throws(() => themeOf(raw), /theme candy-night: face: kind flat, split or gloss, shade 0 to 0\.5/);
});

test("a split face is its darker tone below the middle, wherever the lip begins", () => {
  const raw = deep();
  raw.face = { kind: "split", shade: 0.2 };
  raw.lip = { px: 7, shade: 0.35 };
  assert.deepEqual(faceStops(themeOf(raw), 16), [ // the lip starts 56% down
    [0, "#FFFFFF"], [0.5, "#FFFFFF"], [0.501, "#CCCCCC"], [0.5625, "#CCCCCC"], [0.5635, "#A6A6A6"], [1, "#A6A6A6"],
  ]);
});

test("a text stroke under 1.5 px is still drawn; it only doesn't count toward contrast", () => {
  const raw = candy();
  raw.textStroke.px.body = 1;
  const piece = makeSkin(themeOf(raw)).text("body", "text", "Hi");
  assert.deepEqual(modsOf(piece, "UIStroke").map((m) => m.props.Thickness), [1]);
});

// Round 0 (owner, 2026-10-07): Candy Night's windows and cards looked flat. A theme's `depth` lights a surface from
// above (its fill is the lit colour, darkened down the box by `shade`) and drops a UIShadow sized as a share of the box.
test("Candy Night's window is lit from above and drops a shadow", () => {
  const t = loadTheme("candy-night");
  const p = makeSkin(t).fill("panel");
  const d = t.raw.depth.panel;
  assert.equal(p.props.BackgroundColor3, t.color[d.top]);
  assert.deepEqual(modsOf(p, "UIGradient").map((m) => m.props), [{ Color: [[0, "#FFFFFF"], [1, tint("#FFFFFF", 1 - d.shade)]], Rotation: 90 }]);
  assert.deepEqual(modsOf(p, "UIShadow").map((m) => m.props), [{ Color: t.color.outline, Transparency: d.shadow.transparency, Offset: [0, 0, d.shadow.offset, 0], BlurRadius: [d.shadow.blur, 0] }]);
});

test("a Candy Night card is lit from above down to its lip, and drops a shadow", () => {
  const t = loadTheme("candy-night");
  const c = makeSkin(t).fill("card", 100);
  const d = t.raw.depth.card;
  assert.equal(c.props.BackgroundColor3, t.color[d.top]);
  const stops = modsOf(c, "UIGradient")[0].props.Color;
  assert.deepEqual(stops[0], [0, "#FFFFFF"]);
  assert.deepEqual(stops.at(-1), [1, tint("#FFFFFF", 1 - t.lip.shade)]);
  assert.ok(stops.some(([, hex]) => hex === tint("#FFFFFF", 1 - d.shade * (1 - t.lip.px / 100))), JSON.stringify(stops));
  assert.equal(modsOf(c, "UIShadow").length, 1);
});

test("a theme without depth keeps flat windows with no shadow", () => {
  const t = loadTheme("after-hours");
  const p = makeSkin(t).fill("panel");
  assert.equal(p.props.BackgroundColor3, t.color.surface);
  assert.deepEqual(modsOf(p, "UIShadow"), []);
  assert.deepEqual(modsOf(p, "UIGradient"), []);
});

test("depth's lit colour must keep the surface's text pairs: a lit top too light for white text is refused", () => {
  const raw = candy();
  raw.colors["too-light"] = "#B0A8F0";
  raw.roles.surfaceLit = "too-light";
  assert.throws(() => themeOf(raw), /text on surfaceLit/);
});
