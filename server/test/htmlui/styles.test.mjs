import { test } from "node:test";
import assert from "node:assert/strict";
import { loadFamilies } from "../../lib/htmlui/fonts.mjs";
import { STYLE_PROPS } from "../../lib/htmlui/read.mjs";
import { styleAll, styleNode } from "../../lib/htmlui/styles.mjs";
import { fixture } from "./page.mjs";

const ctx = { families: loadFamilies(fixture("families")), kids: 0 };
const SIDES = ["top", "right", "bottom", "left"];
const rgb = (color) => {
  const n = (k) => Number.parseInt(color.slice(k, k + 2), 16);
  return `rgb(${n(1)}, ${n(3)}, ${n(5)})`;
};
const line = (value) => {
  const [width, style, color] = value.split(" ");
  return { width, style, color: rgb(color) };
};

/** A 100x40 element as the reader gives it, with Chrome's defaults; `border` and `outline` are "3px solid #RRGGBB". */
function el({ zoom = 1, tag = "div", radius = "0px", border = "0px none #000000", outline = "0px none #000000", padding = "0px", text = null, rows, box = [0, 0, 100, 40], pseudo = [], src = null, skewed = false, scales = [1, 1], lines = 1, fonts = [], ...style } = {}) {
  const b = line(border);
  const o = line(outline);
  const defaults = {
    ...Object.fromEntries(STYLE_PROPS.map((prop) => [prop, "none"])),
    display: "block", "overflow-x": "visible", "overflow-y": "visible", "z-index": "auto", opacity: "1", visibility: "visible",
    "background-color": "rgba(0, 0, 0, 0)", "background-size": "auto", "background-position": "0% 0%", "background-repeat": "repeat", "background-clip": "border-box", "background-origin": "padding-box",
    ...Object.fromEntries(SIDES.flatMap((side) => [[`border-${side}-width`, b.width], [`border-${side}-style`, b.style], [`border-${side}-color`, b.color], [`padding-${side}`, padding]])),
    ...Object.fromEntries(["top-left", "top-right", "bottom-right", "bottom-left"].map((corner) => [`border-${corner}-radius`, radius])),
    "outline-width": o.width, "outline-style": o.style, "outline-color": o.color, "outline-offset": "0px",
    color: "rgb(255, 255, 255)", "font-family": '"Fredoka One"', "font-weight": "400", "font-style": "normal", "font-size": "20px", "line-height": "normal", "letter-spacing": "normal",
    "text-align": "start", "text-overflow": "clip", "-webkit-text-stroke-width": "0px", "-webkit-text-stroke-color": "rgb(0, 0, 0)", "-webkit-text-fill-color": style.color ?? "rgb(255, 255, 255)",
    "paint-order": "normal", "mix-blend-mode": "normal", "background-blend-mode": "normal", "object-fit": "fill", "writing-mode": "horizontal-tb",
    "word-spacing": "0px", "font-variant-caps": "normal", "column-rule-width": "3px",
  };
  const drawn = rows ?? (text === null ? [] : [{ text, box: [10, 8, 50, 24] }]);
  return {
    i: 0, parent: -1, tag, id: null, classes: [], ui: "A", button: false, live: false, mock: false, src, text, rows: drawn,
    textBox: drawn[0]?.box ?? null, fonts, box, rotation: 0, zoom, scales, lines, shown: true, hidden: false, pseudo, skewed, mirror: [false, false], scroll: null, cut: false, animated: [], style: { ...defaults, ...style },
  };
}
const helpers = (s, name) => s.helpers.filter((h) => h.class === name).map((h) => h.props);
const helper = (s, name) => helpers(s, name)[0];

test("a fill, and one that is half see-through", () => {
  assert.deepEqual(styleNode(el({ "background-color": "rgb(214, 65, 70)" }), ctx).props, { BackgroundColor3: "#D64146", BackgroundTransparency: 0 });
  assert.deepEqual(styleNode(el({ "background-color": "rgba(214, 65, 70, 0.4)" }), ctx).props, { BackgroundColor3: "#D64146", BackgroundTransparency: 0.6 });
  assert.deepEqual(styleNode(el(), ctx).props, { BackgroundTransparency: 1 });
});

test("a tile over a layer that is only in the letters leaves that one there", () => {
  const s = styleNode(el({
    text: "HI", "-webkit-text-fill-color": "rgba(0, 0, 0, 0)", "background-size": "auto, auto", "background-origin": "padding-box, padding-box", "background-clip": "border-box, text",
    "background-image": "repeating-linear-gradient(90deg, rgb(255, 255, 255) 0px, rgb(255, 255, 255) 6px, rgb(68, 68, 68) 6px, rgb(68, 68, 68) 12px), linear-gradient(rgb(255, 0, 0), rgb(0, 0, 255))",
  }), ctx);
  assert.deepEqual([s.tile?.size, s.props, helper(s, "UIGradient"), s.text.gradient !== null], [[12, 40], { BackgroundTransparency: 1 }, undefined, true]);
});

test("every px grows with zoom", () => {
  const s = styleNode(el({ zoom: 1.5, radius: "8px" }), ctx);
  assert.deepEqual(helper(s, "UICorner").CornerRadius, { udim: [0.3, 0] }); // 12 of the shorter side, 40
});

test("a radius past half the shorter side is a pill; unequal corners are a picture", () => {
  assert.deepEqual(helper(styleNode(el({ radius: "999px" }), ctx), "UICorner").CornerRadius, { udim: [0.5, 0] });
  assert.equal(helper(styleNode(el(), ctx), "UICorner"), undefined);
  assert.equal(styleNode(el({ "background-color": "rgb(1, 2, 3)", "border-top-left-radius": "9px" }), ctx).art, "corners");
});

test("border and outline are two strokes, inner and outer", () => {
  const [rim, ink] = helpers(styleNode(el({ border: "3px solid #8CC4FF", outline: "4px solid #0A1030" }), ctx), "UIStroke");
  assert.deepEqual([rim.BorderStrokePosition, rim.Thickness, rim.Color], [{ enum: "Enum.BorderStrokePosition.Inner" }, 0.075, "#8CC4FF"]);
  assert.deepEqual([ink.BorderStrokePosition, ink.Thickness, ink.Color], [{ enum: "Enum.BorderStrokePosition.Outer" }, 0.1, "#0A1030"]);
  assert.deepEqual(rim.StrokeSizingMode, { enum: "Enum.StrokeSizingMode.ScaledSize" });
  assert.deepEqual(rim.LineJoinMode, { enum: "Enum.LineJoinMode.Miter" });
  const round = styleNode(el({ radius: "8px", outline: "4px solid #0A1030", "outline-offset": "2px" }), ctx);
  assert.deepEqual([helper(round, "UIStroke").LineJoinMode, helper(round, "UIStroke").BorderOffset], [{ enum: "Enum.LineJoinMode.Round" }, { udim: [0.05, 0] }]);
});

test("a border that differs by side is a colour a side; dashed, rounded, or of two colours that meet, it is a picture", () => {
  const { art, sides } = styleNode(el({ zoom: 2, "border-bottom-width": "3px", "border-bottom-style": "solid", "border-bottom-color": "rgb(140, 196, 255)" }), ctx);
  assert.deepEqual([art, sides], [null, [{ side: "Bottom", width: 6, color: "#8CC4FF", transparency: 0 }]]);
  assert.equal(styleNode(el({ border: "3px solid #8CC4FF", "border-top-width": "0px", radius: "4px" }), ctx).art, "border");
  assert.deepEqual(styleNode(el({ border: "3px solid #8CC4FF" }), ctx).sides, []);
  assert.equal(styleNode(el({ border: "3px solid #8CC4FF", "border-top-color": "rgb(1, 1, 1)" }), ctx).art, "border");
  assert.equal(styleNode(el({ border: "3px dashed #8CC4FF" }), ctx).art, "border");
});

test("each box-shadow is a UIShadow, the first one drawn on top", () => {
  const shadows = helpers(styleNode(el({ "box-shadow": "rgb(20, 82, 30) 0px 6px 0px 0px, rgba(255, 0, 0, 0.5) 0px 0px 16px 4px" }), ctx), "UIShadow");
  assert.deepEqual(shadows[0], { Color: "#14521E", Transparency: 0, Offset: { udim2: [0, 0, 0.15, 0] }, BlurRadius: { udim: [0, 0] }, Spread: { udim2: [0, 0, 0, 0] }, Inset: false, ShowBehindParent: false, ZIndex: 2 });
  // Spread is the growth of the whole size: 8 of 100 and 8 of 40.
  assert.deepEqual([shadows[1].Transparency, shadows[1].BlurRadius, shadows[1].Spread, shadows[1].ZIndex], [0.5, { udim: [0.4, 0] }, { udim2: [0.08, 0, 0.2, 0] }, 1]);
});

test("a hard shadow under round corners has half a px of blur, which Studio draws as smooth as the page", () => {
  const radius = (css) => helpers(styleNode(el({ "box-shadow": "rgb(20, 82, 30) 0px 6px 0px 0px", ...css }), ctx), "UIShadow").map(({ BlurRadius }) => BlurRadius.udim);
  assert.deepEqual(radius({ radius: "8px" }), [[0.0125, 0]]);
  // It is so at every size of the page's px.
  const large = styleNode({ ...el({ "box-shadow": "rgb(20, 82, 30) 0px 6px 0px 0px", radius: "8px" }), zoom: 2 }, ctx);
  assert.deepEqual(helper(large, "UIShadow").BlurRadius, { udim: [0.0125, 0] });
  // A square one is right as it is, an inner one too, and one with a blur has its own.
  assert.deepEqual(radius({}), [[0, 0]]);
  assert.deepEqual(radius({ radius: "8px", "box-shadow": "rgb(20, 82, 30) 0px 6px 0px 0px inset, rgb(20, 82, 30) 0px 6px 4px 0px" }), [[0, 0], [0.1, 0]]);
});

test("an x offset uses its own base, not the y one", () => {
  assert.deepEqual(helper(styleNode(el({ "box-shadow": "rgb(0, 0, 0) 10px 0px 0px 0px" }), ctx), "UIShadow").Offset, { udim2: [0.1, 0, 0, 0] });
});

test("an inset shadow starts inside the border", () => {
  const { Offset, Spread, Inset } = helper(styleNode(el({ border: "3px solid #20222E", "box-shadow": "rgb(201, 208, 220) 0px 2px 0px 0px inset" }), ctx), "UIShadow");
  assert.deepEqual([Offset, Spread, Inset], [{ udim2: [0, 0, 0.05, 0] }, { udim2: [0.06, 0, 0.15, 0] }, true]);
});

test("one linear gradient is a UIGradient with CSS's colours between its stops", () => {
  const s = styleNode(el({ "background-image": "linear-gradient(90deg, rgb(0, 0, 0), rgb(255, 255, 255))" }), ctx);
  const { Color, Rotation } = helper(s, "UIGradient");
  assert.equal(Rotation, 0);
  assert.deepEqual([Color.colorseq[0], Color.colorseq.at(-1)], [[0, "#000000"], [1, "#FFFFFF"]]);
  assert.deepEqual(Color.colorseq.find(([t]) => t === 0.5), [0.5, "#808080"]);
  assert.ok(Color.colorseq.length <= 20);
  assert.deepEqual(s.props, { BackgroundColor3: "#FFFFFF", BackgroundTransparency: 0 });
  const faded = helper(styleNode(el({ "background-image": "linear-gradient(rgb(0, 0, 0) 20%, rgba(0, 0, 0, 0) 50%)" }), ctx), "UIGradient");
  assert.deepEqual([faded.Rotation, faded.Transparency.numseq], [90, [[0, 0], [0.2, 0], [0.5, 1], [1, 1]]]);
});

test("a corner-to-corner gradient keeps its CSS angle in a box that isn't square", () => {
  assert.equal(helper(styleNode(el({ "background-image": "linear-gradient(45deg, rgb(0, 0, 0), rgb(0, 0, 0))" }), ctx), "UIGradient").Rotation, -45);
});

test("padding is never a UIPadding", () => assert.equal(helper(styleNode(el({ padding: "2px" }), { ...ctx, kids: 9 }), "UIPadding"), undefined));

test("overflow hidden clips what is inside", () => {
  const hidden = { "overflow-x": "hidden", "overflow-y": "hidden" };
  assert.equal(styleNode(el(hidden), { ...ctx, kids: 1 }).props.ClipsDescendants, true);
  assert.equal(styleNode(el(hidden), ctx).props.ClipsDescendants, undefined);
  assert.deepEqual(styleNode(el({ ...hidden, radius: "8px" }), { ...ctx, kids: 1 }).listed, []);
});

test("svg, clip-path, skew, mask, repeating and radial gradients, drop-shadow and img name their reason in art", () => {
  const cases = [
    [{ tag: "svg" }, "svg"],
    [{ tag: "canvas" }, "canvas"],
    [{ "clip-path": "polygon(0px 0px, 100% 0px, 50% 100%)" }, "clip-path"],
    [{ skewed: true }, "skew"],
    [{ "mask-image": "linear-gradient(rgb(0, 0, 0), rgba(0, 0, 0, 0))" }, "mask"],
    [{ "background-image": "repeating-radial-gradient(rgb(0, 0, 0) 0px, rgb(9, 9, 9) 4px)" }, "pattern"],
    [{ "background-image": "linear-gradient(rgb(0, 0, 0), rgb(9, 9, 9))", "background-size": "8px 8px", "background-repeat": "no-repeat" }, "pattern"],
    [{ "background-image": "radial-gradient(rgb(0, 0, 0), rgb(9, 9, 9))" }, "radial"],
    [{ "background-image": "conic-gradient(rgb(0, 0, 0), rgb(9, 9, 9))" }, "radial"],
    [{ "background-image": "linear-gradient(rgb(0, 0, 0), rgb(9, 9, 9)), linear-gradient(rgb(0, 0, 0), rgb(9, 9, 9))" }, "gradients"],
    [{ filter: "drop-shadow(rgba(0, 0, 0, 0.33) 0px 3px 0px)" }, "filter"],
    [{ tag: "img", src: "file:///a.png" }, "image"],
    [{ "background-image": 'url("file:///a.png")', src: "file:///a.png" }, "image"],
  ];
  for (const [look, reason] of cases) assert.equal(styleNode(el({ "background-color": "rgb(1, 2, 3)", ...look }), ctx).art, reason, JSON.stringify(look));
  assert.equal(styleNode(el({ "background-color": "rgb(1, 2, 3)", transform: "matrix(1.55, 0, 0, 1.55, 0, 0)" }), ctx).art, null);
});

test("an element that is a picture draws nothing of its own, and keeps its fade apart", () => {
  const s = styleNode(el({ tag: "svg", "background-color": "rgb(1, 2, 3)", border: "3px solid #8CC4FF", opacity: "0.7" }), ctx);
  assert.deepEqual([s.props, s.helpers, s.opacity], [{ BackgroundTransparency: 1 }, [], 0.7]);
});

test("backdrop-filter, blend modes, 3D transforms, a drawn ::before and other undrawn styles are listed", () => {
  const cases = [
    [{ "backdrop-filter": "blur(4px)" }, /backdrop-filter/],
    [{ "mix-blend-mode": "multiply" }, /mix-blend-mode/],
    [{ transform: "matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)" }, /3D/],
    [{ rotate: "y 180deg" }, /3D/],
    [{ pseudo: ["before"] }, /::before/],
    [{ text: "A", "letter-spacing": "2px" }, /letter-spacing/],
    [{ text: "A", "text-decoration-line": "underline" }, /underline/],
    [{ text: "A", "word-spacing": "4px" }, /word-spacing 4px/],
    [{ text: "A", "font-variant-caps": "small-caps" }, /small-caps/],
    [{ text: "A B", "text-align": "justify", rows: [{ text: "A", box: [0, 0, 99, 20] }, { text: "B", box: [0, 20, 9, 20] }] }, /justify/],
    [{ "column-rule-style": "solid" }, /column-rule/],
    [{ "animation-name": "pulse" }, /pulse/],
  ];
  for (const [look, what] of cases) {
    const { listed } = styleNode(el(look), ctx);
    assert.deepEqual([listed.length, what.test(listed[0]?.what)], [1, true], JSON.stringify([look, listed]));
    assert.ok(listed[0].todo.length > 0);
  }
  assert.deepEqual(styleNode(el({ text: "A" }), ctx).listed, []);
  assert.deepEqual(styleNode(el({ text: "A", "text-align": "justify" }), ctx).listed, []); // one line isn't spread
});

test("a fill that ends inside a see-through border or the padding is a picture, and a gradient that is blended with a colour", () => {
  const fill = (look) => styleNode(el({ "background-color": "rgb(255, 204, 51)", ...look }), ctx).art;
  const clear = Object.fromEntries(SIDES.map((side) => [`border-${side}-color`, "rgba(0, 0, 0, 0.3)"]));
  const [padding, content] = ["padding-box", "content-box"].map((clip) => ({ "background-clip": clip }));
  assert.deepEqual([fill({ ...padding, border: "6px solid #000000", ...clear }), fill({ ...content, padding: "10px" }), fill({ ...content, border: "6px solid #000000", ...clear })], ["background", "background", "background"]);
  // Under a solid border and with no padding there is nothing to see of it.
  assert.deepEqual([fill({ ...padding, border: "6px solid #000000" }), fill({ ...padding, padding: "10px" }), fill(content), fill({ ...padding, ...clear })], [null, null, null, null]);
  assert.equal(styleNode(el({ ...content, padding: "10px" }), ctx).art, null);
  const blend = { "background-image": "linear-gradient(rgb(255, 0, 0), rgb(0, 0, 255))", "background-blend-mode": "difference" };
  assert.deepEqual([fill(blend), fill({ ...blend, "background-color": "rgba(0, 0, 0, 0)" }), fill({ ...blend, "background-image": "none" })], ["gradients", null, null]);
});

test("a text's size, line, colour and face, in page px with the zoom", () => {
  const { text } = styleNode(el({ zoom: 1.5, text: "GO", color: "rgb(255, 246, 226)", "line-height": "24px", "text-align": "center" }), ctx);
  assert.deepEqual([text.text, text.size, text.lineHeight, text.lines, text.align], ["GO", 30, 36, 1, "Center"]);
  assert.deepEqual([text.color, text.stroke, text.face.family], [{ hex: "#FFF6E2", transparency: 0 }, null, "rbxasset://fonts/families/FredokaOne.json"]);
});

test("in a flex box the text is aligned where it was drawn", () => {
  const drawn = (x) => styleNode(el({ display: "flex", text: "GO", rows: [{ text: "GO", box: [x, 8, 20, 24] }] }), ctx).text.align;
  assert.deepEqual([drawn(0), drawn(40), drawn(80)], ["Left", "Center", "Right"]);
});

test("the text outline is half the CSS width", () => {
  const { stroke } = styleNode(el({ text: "GO", "-webkit-text-stroke-width": "4px", "-webkit-text-stroke-color": "rgb(32, 34, 46)", "paint-order": "stroke" }), ctx).text;
  assert.deepEqual(stroke, { color: "#20222E", transparency: 0, thickness: 2 });
});

test("a font Roblox lacks is an error, a missing weight and an unmeasured face are listed", () => {
  assert.match(styleNode(el({ text: "GO", "font-family": "Fredoka" }), ctx).errors[0], /Fredoka One/);
  assert.match(styleNode(el({ text: "GO", "font-weight": "700" }), ctx).listed[0].what, /weight 700/);
  assert.match(styleNode(el({ text: "GO", "font-family": "Montserrat", "font-weight": "100" }), ctx).listed[0].what, /not measured/);
});

test("styleAll styles every element with its number of children", () => {
  const hidden = { "overflow-x": "hidden" };
  const nodes = [{ ...el(hidden), i: 0 }, { ...el(hidden), i: 1, parent: 0 }];
  const all = styleAll({ nodes }, ctx.families);
  assert.deepEqual([all.get(0).props.ClipsDescendants, all.get(1).props.ClipsDescendants], [true, undefined]);
});

const gradientText = (image, more) => ({ text: "WIN", "-webkit-text-fill-color": "rgba(0, 0, 0, 0)", "background-clip": "text", "background-image": image, ...more });
const YELLOW = "linear-gradient(rgb(255, 255, 0), rgb(255, 136, 0))";

test("clear letters over a gradient have that gradient, in the element's box; letters with a fill have their fill", () => {
  const s = styleNode(el(gradientText(YELLOW)), ctx);
  assert.deepEqual([s.listed, s.text.gradient.angle, s.text.gradient.stops.map(([t, { hex }]) => [t, hex]), s.text.gradient.box], [[], 180, [[0, "#FFFF00"], [1, "#FF8800"]], [0, 0, 100, 40]]);
  const filled = styleNode(el(gradientText(YELLOW, { "-webkit-text-fill-color": "rgb(9, 9, 9)" })), ctx);
  assert.deepEqual([filled.listed, filled.text.gradient, filled.text.color.hex], [[], null, "#090909"]);
});

test("of more than one background in the letters the gradient at the bottom is kept, and the rest is listed", () => {
  const studs = styleNode(el(gradientText(`url("file:///a.png"), ${YELLOW}`, { "background-size": "6px 6px, auto" })), ctx);
  assert.deepEqual([studs.text.gradient.stops.length, studs.listed.map(({ what }) => what)], [2, ["the pattern on its letters"]]);
  // With no gradient that Roblox has, the letters get one of its colours.
  const round = styleNode(el(gradientText("radial-gradient(rgb(255, 255, 0), rgb(255, 136, 0))")), ctx);
  assert.deepEqual([round.text.gradient, round.text.color], [null, { hex: "#FFFF00", transparency: 0 }]);
  assert.match(round.listed[0].todo, /#FFFF00/);
  // One colour in the letters is just that.
  const plain = styleNode(el(gradientText("none", { "background-color": "rgb(1, 2, 3)" })), ctx);
  assert.deepEqual([plain.listed, plain.text.color.hex], [[], "#010203"]);
});

test("a text's shadows: text-shadow first, then drop-shadow, in page px, blur as the radius Roblox needs for it", () => {
  const shadows = (more, inside) => styleNode(el({ text: "GO", ...more }), { ...ctx, ...inside }).text.shadows;
  const black = { color: "#000000", transparency: 0, outlined: false };
  assert.deepEqual(shadows({}), []);
  assert.deepEqual(shadows({ "text-shadow": "rgb(0, 0, 0) 0px 3px 0px, rgba(255, 0, 0, 0.5) 1px 2px 4px", zoom: 2 }), [
    { x: 0, y: 6, blur: 0, ...black }, { x: 2, y: 4, blur: 3.7, color: "#FF0000", transparency: 0.5, outlined: false }]);
  assert.equal(shadows({ "text-shadow": "rgb(0, 0, 0) 0px 0px 10px", "font-size": "40px" })[0].blur, 3);
  // drop-shadow is twice as soft.
  assert.deepEqual(shadows({ filter: "drop-shadow(rgb(0, 0, 0) 0px 5px 6px)" }), [{ x: 0, y: 5, blur: 4.8, ...black }]);
  // What can't be seen is none.
  assert.deepEqual(shadows({ "text-shadow": "rgba(0, 0, 0, 0) 0px 3px 0px, rgb(0, 0, 0) 0px 0px 0px" }), []);
});

test("a drop-shadow fades with the letters that throw it, a text-shadow doesn't", () => {
  const shadows = (more) => styleNode(el({ text: "GO", ...more }), ctx).text.shadows.map((shadow) => shadow.transparency);
  const drop = { filter: "drop-shadow(rgba(0, 0, 0, 0.5) 0px 3px 0px)" };
  assert.deepEqual(shadows({ color: "rgba(255, 255, 255, 0.3)", ...drop }), [0.85]);
  assert.deepEqual(shadows({ color: "rgba(255, 255, 255, 0)", ...drop }), []);
  assert.deepEqual(shadows({ color: "rgba(255, 255, 255, 0.3)", "text-shadow": "rgba(0, 0, 0, 0.5) 0px 3px 0px" }), [0.5]);
  const faded = (from, to) => styleNode(el(gradientText(`linear-gradient(rgba(255, 0, 0, ${from}), rgba(255, 255, 0, ${to}))`, drop)), ctx);
  assert.deepEqual([faded(0.4, 0.4).text.shadows[0].transparency, faded(0.4, 0.4).listed], [0.8, []]);
  // A UIShadow doesn't follow the gradient.
  assert.deepEqual([faded(1, 0).text.shadows[0].transparency, faded(1, 0).listed], [0.75, [{ what: "its letters fade from one end to the other, and its shadow doesn't", todo: "make the letters' gradient solid, or take the shadow off" }]]);
});

test("a text-shadow of another colour than the outline is listed", () => {
  const what = (more) => styleNode(el({ text: "GO", "paint-order": "stroke", ...more }), ctx).listed.map((entry) => entry.what);
  const ink = { "-webkit-text-stroke-width": "4px", "-webkit-text-stroke-color": "rgb(0, 0, 0)" };
  assert.match(what({ ...ink, "text-shadow": "rgb(255, 0, 0) 0px 3px 0px" }).join(), /text-shadow .*behind its outline/);
  assert.deepEqual(what({ ...ink, "text-shadow": "rgb(0, 0, 0) 0px 3px 0px" }), []);
  assert.deepEqual(what({ "text-shadow": "rgb(255, 0, 0) 0px 3px 0px" }), []);
  // Weaker than on the page from a third of the letters' size on.
  assert.deepEqual(what({ "text-shadow": "rgb(0, 0, 0) 0px 3px 6px" }), []);
  assert.match(what({ "text-shadow": "rgb(0, 0, 0) 0px 3px 7px" }).join(), /blur/);
  assert.match(what({ filter: "drop-shadow(rgb(0, 0, 0) 0px 3px 4px)" }).join(), /blur/);
  // On the page it is drawn over the gradient too.
  assert.match(what(gradientText(YELLOW, { "text-shadow": "rgb(0, 0, 0) 0px 3px 0px" })).join(), /text-shadow/);
});

test("an outline without paint-order is listed", () => {
  const remarks = (more) => styleNode(el({ text: "GO", "-webkit-text-stroke-width": "4px", ...more }), ctx).listed;
  assert.deepEqual(remarks(), [{ what: "its outline covers half of each letter's edge", todo: "add paint-order: stroke fill" }]);
  assert.equal(remarks({ "paint-order": "fill" }).length, 1);
  assert.deepEqual([remarks({ "paint-order": "stroke" }), remarks({ "paint-order": "markers stroke" })], [[], []]);
  // In the letters' own colour it only makes them fatter, on both sides.
  assert.deepEqual(remarks({ "-webkit-text-fill-color": "rgb(0, 0, 0)" }), []);
  // A background is under the outline whatever the order.
  assert.match(remarks(gradientText(YELLOW, { "paint-order": "stroke" }))[0].todo, /copy of the text/);
});

test("a drop-shadow on what draws nothing isn't a picture, any other filter is", () => {
  const art = (more, inside) => styleNode(el(more), { ...ctx, ...inside }).art;
  const drop = "drop-shadow(rgb(0, 0, 0) 0px 5px 0px)";
  assert.deepEqual([art({ filter: drop }), art({ text: "GO", filter: `${drop} ${drop}` }), art({ filter: "blur(2px)" }), art({ filter: `${drop} blur(2px)` })], [null, null, "filter", "filter"]);
});

test("text that its own box cuts is cut in Roblox too, and a missing ... is listed", () => {
  const cut = { text: "Super long name", rows: [{ text: "Super long name", box: [0, 8, 180, 24] }], "overflow-x": "hidden", "overflow-y": "hidden" };
  assert.equal(styleNode(el(cut), ctx).props.ClipsDescendants, true);
  assert.equal(styleNode(el({ ...cut, rows: undefined }), ctx).props.ClipsDescendants, undefined);
  const dots = (more) => styleNode(el({ ...cut, ...more }), ctx).listed.some((entry) => /\.\.\./.test(entry.what));
  assert.deepEqual([dots({}), dots({ "text-overflow": "ellipsis" }), dots({ "-webkit-line-clamp": "2" }), dots({ rows: undefined, "text-overflow": "ellipsis" })], [false, true, true, false]);
});

test("slanted letters are listed, a slanted shape with no text isn't", () => {
  assert.match(styleNode(el({ text: "SALE", skewed: true }), ctx).listed.map((entry) => entry.what).join(), /slanted letters/);
  assert.deepEqual(styleNode(el({ skewed: true }), ctx).listed, []);
});

const drew = (family, letters, custom = false) => ({ family, custom, letters });
const THAI = "\u0e23\u0e49\u0e32\u0e19";

test("a stack \"Fredoka One, Kanit\" with Thai text uses Kanit: the family that drew most letters", () => {
  const stack = '"Fredoka One", Kanit, sans-serif';
  const face = (text, ...fonts) => styleNode(el({ text, "font-family": stack, fonts }), ctx).text.face.family;
  const kanit = "rbxassetid://12187373592";
  const fredoka = "rbxasset://fonts/families/FredokaOne.json";
  assert.equal(face(THAI, drew("Kanit", 4, true)), kanit);
  assert.equal(face(`${THAI} 9`, drew("Kanit Medium", 4, true), drew("Fredoka One", 2, true)), kanit);
  assert.equal(face(`BUY NOW ${THAI}`, drew("Fredoka One", 8, true), drew("Kanit", 4, true)), fredoka);
  // A stand-in from outside the stack decides nothing, and a text with no layout has no fonts.
  assert.equal(face("\u2605", drew("Segoe UI Symbol", 1)), fredoka);
  assert.equal(face("x"), fredoka);
  // A font file that has another name than the page gives it.
  assert.equal(styleNode(el({ text: "x", "font-family": '"Fredoka One", "M PLUS Rounded 1c"', fonts: [drew("Rounded Mplus 1c", 5, true), drew("Fredoka One", 2, true)] }), ctx).text.face.family, "rbxassetid://12188570269");
  // The longest name that fits: Rubik Iso is not Rubik.
  assert.equal(styleNode(el({ text: "x", "font-family": 'Rubik, "Rubik Iso"', fonts: [drew("Rubik Iso", 5, true)] }), ctx).text.face.family, "rbxassetid://12187362120");
});

test("letters the font lacks are drawn by another: Thai in Fredoka One is listed, in Kanit it isn't", () => {
  const remarks = (text, family) => styleNode(el({ text, "font-family": family }), ctx).listed;
  assert.deepEqual(remarks(THAI, '"Fredoka One"'), [{ what: "its Thai letters are not in Fredoka One: Roblox draws them in its own stand-in", todo: "use Kanit or Prompt" }]);
  assert.deepEqual([remarks(THAI, "Kanit"), remarks(THAI, "Prompt"), remarks("\u2605", '"Fredoka One"'), remarks("5 \u0e3f", '"Fredoka One"')], [[], [], [], []]);
});

const ABSENT = "the page asks for Lilita One and this PC doesn't have it, so the page isn't drawn as designed: add it with @font-face or a Google Fonts link";

test("a first font that isn't on this PC is an error, and the same one says that Roblox lacks it too", () => {
  const errors = (missing, more) => styleAll({ nodes: [el({ text: "GO", ...more })], missing }, ctx.families).get(0).errors;
  assert.deepEqual(errors(["Kanit"], { "font-family": "Kanit, sans-serif" }), [ABSENT.replace("Lilita One", "Kanit")]);
  assert.deepEqual(errors(["Lilita One"], { "font-family": '"Lilita One", Kanit', fonts: [drew("Kanit", 2, true)] }), [`${ABSENT}. Roblox has no font "Lilita One". Use "Builder Sans"`]);
  assert.deepEqual(errors([], { "font-family": '"Lilita One"' }), ['Roblox has no font "Lilita One". Use "Builder Sans"']);
  assert.deepEqual(errors(["Lilita One"], { "font-family": '"Fredoka One", "Lilita One"' }), []);
});

test("a font Roblox lacks has one message on a page, the one for Thai when some of its text is Thai", () => {
  const nodes = ["PLAY", THAI, "5"].map((text, i) => ({ ...el({ text, "font-family": '"Segoe UI"' }), i }));
  assert.deepEqual([...styleAll({ nodes, missing: [] }, ctx.families).values()].flatMap((s) => s.errors), Array(3).fill('Roblox has no font "Segoe UI". Use "Kanit"'));
  const backdrop = nodes.map((node, i) => ({ ...node, mock: i === 1 }));
  assert.match(styleAll({ nodes: backdrop, missing: [] }, ctx.families).get(0).errors[0], /Builder Sans/);
});

test("a file of an @font-face stands only for a family the page has an @font-face for; two it could be are listed", () => {
  const styled = (stack, web, ...fonts) => styleAll({ nodes: [el({ text: "x", "font-family": stack, fonts })], web }, ctx.families).get(0);
  const file = drew("Rounded Mplus 1c", 5, true);
  const kanit = "rbxassetid://12187373592";
  // Fredoka One comes first, and is a font of this PC that has no such letters.
  const one = styled('"Fredoka One", Kanit', ["Kanit"], file);
  assert.deepEqual([one.text.face.family, one.listed], [kanit, []]);
  const two = styled('"Fredoka One", Kanit', ["Fredoka One", "Kanit"], file);
  assert.deepEqual(two.listed, [{ what: "its letters are in Fredoka One or in Kanit: the font's file has another name, Rounded Mplus 1c", todo: "built in Fredoka One: name only its own font in its font-family" }]);
});

test("a text in two families of its stack is listed", () => {
  const listed = (...fonts) => styleNode(el({ text: `BUY NOW ${THAI}`, "font-family": '"Fredoka One", Kanit', fonts }), ctx).listed;
  assert.deepEqual(listed(drew("Fredoka One", 8, true), drew("Kanit", 4, true)), [{ what: "part of its text is in Kanit", todo: "put it in an element of its own" }]);
  assert.deepEqual(listed(drew("Kanit", 9, true), drew("Kanit Medium", 4, true), drew("Segoe UI Symbol", 1)), []);
});

test("Thai letters whose font is named and isn't on this PC: the remark names that font", () => {
  const listed = (stack) => styleNode(el({ text: THAI, "font-family": stack, fonts: [drew("Leelawadee UI", 4)] }), ctx).listed;
  const what = "its Thai letters are not in Fredoka One: Roblox draws them in its own stand-in";
  assert.deepEqual(listed('"Fredoka One", Kanit'), [{ what, todo: "Kanit isn't on this PC: add it with @font-face or a Google Fonts link" }]);
  assert.deepEqual(listed('"Fredoka One", sans-serif'), [{ what, todo: "use Kanit or Prompt" }]);
});

test("a text of an icon font's letters says to use a picture, and names no font", () => {
  const errors = (text, family, missing = []) => styleAll({ nodes: [el({ text, "font-family": family })], missing }, ctx.families).get(0).errors;
  const icon = ["its text is a letter of an icon font: use an <svg> or <img> icon"];
  assert.deepEqual([errors("\uf005", "FontAwesome"), errors("\ue000 \uf8ff", "Icons", ["Icons"]), errors("\uf005", '"Fredoka One"')], [icon, icon, icon]);
  assert.match(errors("\uf005 5", "FontAwesome")[0], /no font "FontAwesome"/);
});

test("a mirrored picture gets its wrapper's shadow the other way round, along its own axes", () => {
  const drops = [{ x: 6, y: 2, blur: 0, ink: { rgb: [0, 0, 0], hex: "#000000", alpha: 1 } }];
  const { filter } = styleNode({ ...el({}), tag: "svg", mirror: [true, false] }, { ...ctx, drops });
  assert.equal(filter, "drop-shadow(-6px 2px 0px rgba(0, 0, 0, 1))");
});
