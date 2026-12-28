import { test } from "node:test";
import assert from "node:assert/strict";
import { toNodes } from "../../lib/htmlui/nodes.mjs";

const part = (name, className, props = {}, children = [], marks = {}) => ({ key: name, name, class: className, props, children, ...marks });
const face = { family: "rbxasset://fonts/families/FredokaOne.json", weight: "Regular", style: "Normal" };
const label = (name, Text, more = {}, children = [], marks = {}) => part(name, "TextLabel", { Text, TextColor3: "#FF0000", FontFace: { font: face }, ...more }, children, marks);
const screen = (...children) => part("Shop", "ScreenGui", { DisplayOrder: 0, ScreenInsets: { enum: "Enum.ScreenInsets.DeviceSafeInsets" } }, [part("Root", "Frame", { Size: { udim2: [1, 0, 1, 0] } }, children)]);
const by = (nodes, id) => nodes.find((node) => node.id === id);

test("ids are dotted names, parents first, and no two siblings have one name", () => {
  const nodes = toNodes(screen(part("Card", "Frame", {}, [part("UIStroke", "UIStroke", { Color: "#111111" }), part("UIStroke", "UIStroke", { Color: "#222222" }), label("Text", "GO")])), {});
  assert.deepEqual(nodes.map(({ id, parent, name }) => [id, parent, name]), [
    ["Shop", null, "Shop"], ["Shop.Root", "Shop", "Root"], ["Shop.Root.Card", "Shop.Root", "Card"],
    ["Shop.Root.Card.UIStroke", "Shop.Root.Card", "UIStroke"], ["Shop.Root.Card.UIStroke2", "Shop.Root.Card", "UIStroke2"], ["Shop.Root.Card.Text", "Shop.Root.Card", "Text"],
  ]);
  // The page's own names stay as written: scripts find the parts by them.
  const taken = toNodes(screen(part("Card", "Frame", {}, [part("UICorner", "UICorner"), part("UICorner", "Frame")])), {});
  assert.deepEqual(taken.slice(3).map((node) => [node.name, node.class]), [["UICorner2", "UICorner"], ["UICorner", "Frame"]]);
});

test("the root lists every part's path under it, as the plugin writes paths", () => {
  const nodes = toNodes(screen(part("Card", "Frame", {}, [part("UIStroke", "UIStroke"), part("UIStroke", "UIStroke")])), {});
  assert.equal(nodes[0].attrs.GaxiaKit_Nodes, "Root\nRoot.Card\nRoot.Card.UIStroke\nRoot.Card.UIStroke2");
  assert.ok(nodes.slice(1).every((node) => !("GaxiaKit_Nodes" in node.attrs)));
});

test("every part says that ui convert made it; what only the plugin or the kit writes stays out", () => {
  const nodes = toNodes(screen(part("Card", "CanvasGroup", {}, [part("UICorner", "UICorner")])), {});
  assert.deepEqual(nodes.map((node) => node.attrs.GaxiaKit), ["html/ScreenGui", "html/Frame", "html/CanvasGroup", "html/UICorner"]);
  for (const { attrs } of nodes) for (const own of ["GaxiaKit_Spec", "GaxiaKit_Path", "GaxiaKit_Theme"]) assert.ok(!(own in attrs));
});

test("a GuiObject has no border and says what it is by default; a ScreenGui and a helper don't", () => {
  const nodes = toNodes(screen(part("Card", "ImageButton", { ZIndex: -2, Visible: false }, [part("UICorner", "UICorner")])), {});
  const defaults = ({ props: { BorderSizePixel, Visible, Rotation, ZIndex } }) => [BorderSizePixel, Visible, Rotation, ZIndex];
  assert.deepEqual(nodes.map(defaults), [[undefined, undefined, undefined, undefined], [0, true, 0, 1], [0, false, 0, -2], [undefined, undefined, undefined, undefined]]);
});

test("every prop is an attribute too, in its own type", () => {
  const nodes = toNodes(screen(label("Text", "GO", { Size: { udim2: [1, 0, 0.5, 2] }, AnchorPoint: { v2: [0.5, 0] }, TextXAlignment: { enum: "Enum.TextXAlignment.Left" }, TextScaled: true }, [
    part("UIGradient", "UIGradient", { Color: { colorseq: [[0, "#FFFFFF"], [1, "#000000"]] }, Transparency: { numseq: [[0, 0], [1, 0.5]] }, Rotation: 90 }),
    part("UICorner", "UICorner", { CornerRadius: { udim: [0.5, 0] } }),
    part("UIStroke", "UIStroke", { Color: "#0A1030", Thickness: 0.05 }),
  ]), part("Art", "ImageLabel", { Image: "art:Badge", ImageColor3: "#00FF00" })), { Badge: "rbxassetid://1" });
  for (const { id, props, attrs } of nodes) assert.deepEqual(Object.keys(attrs).filter((key) => !["GaxiaKit", "GaxiaKit_Nodes"].includes(key)).sort(), Object.keys(props).map((prop) => `GaxiaKit_${prop}`).sort(), id);
  const of = (id, prop) => [by(nodes, `Shop.Root.${id}`).props[prop], by(nodes, `Shop.Root.${id}`).attrs[`GaxiaKit_${prop}`]];
  assert.deepEqual(of("Text", "Size"), [[1, 0, 0.5, 2], { type: "UDim2", value: [1, 0, 0.5, 2] }]);
  assert.deepEqual(of("Text", "AnchorPoint"), [[0.5, 0], { type: "Vector2", value: [0.5, 0] }]);
  assert.deepEqual(of("Text", "TextXAlignment"), ["Left", "Left"]);
  assert.deepEqual(of("Text", "FontFace"), [face, { type: "Font", value: face }]);
  assert.deepEqual(of("Text", "TextColor3"), ["#FF0000", { type: "Color3", value: "#FF0000" }]);
  assert.deepEqual(of("Text", "TextScaled"), [true, true]);
  assert.deepEqual(of("Text.UIGradient", "Color"), [[[0, "#FFFFFF"], [1, "#000000"]], { type: "ColorSequence", value: [[0, "#FFFFFF"], [1, "#000000"]] }]);
  assert.deepEqual(of("Text.UIGradient", "Transparency"), [[[0, 0], [1, 0.5]], { type: "NumberSequence", value: [[0, 0], [1, 0.5]] }]);
  assert.deepEqual(of("Text.UICorner", "CornerRadius"), [[0.5, 0], { type: "UDim", value: [0.5, 0] }]);
  assert.deepEqual(of("Text.UIStroke", "Color"), ["#0A1030", { type: "Color3", value: "#0A1030" }]);
  assert.deepEqual(of("Text.UIStroke", "Thickness"), [0.05, 0.05]);
  assert.deepEqual(of("Art", "Image"), ["rbxassetid://1", "rbxassetid://1"]);
  assert.deepEqual(of("Art", "ImageColor3"), ["#00FF00", { type: "Color3", value: "#00FF00" }]);
});

test("a text that looks like a token or a colour stays that text", () => {
  for (const text of ["$500", "#FFF", "#FF0000", "500"]) {
    const { props, attrs } = by(toNodes(screen(label("Text", text)), {}), "Shop.Root.Text");
    assert.deepEqual([props.Text, attrs.GaxiaKit_Text], [text, text]);
  }
});

test("the converter's own marks don't reach the plugin", () => {
  const [, , node] = toNodes(screen(label("Text_Shadow", "GO", {}, [], { shadowOf: "Text", textSize: 20, letters: { live: true, width: 1, top: 0, height: 1 } })), {});
  assert.deepEqual(Object.keys(node), ["id", "parent", "class", "name", "props", "attrs"]);
  assert.ok(![...Object.keys(node.props), ...Object.keys(node.attrs)].some((name) => /shadowOf|textSize|letters|live|key/.test(name)));
});

test("a picture with no id is an error, never a part without its picture", () => {
  assert.throws(() => toNodes(screen(part("Art", "ImageLabel", { Image: "art:Badge" })), {}), /no image for Badge/);
});
