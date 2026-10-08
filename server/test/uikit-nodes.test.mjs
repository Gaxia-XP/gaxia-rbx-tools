import { test } from "node:test";
import assert from "node:assert/strict";
import { Tree, TRACKED, pascal } from "../lib/uikit/nodes.mjs";
import { makeSkin } from "../lib/uikit/skin.mjs";
import { loadTheme } from "../lib/uikit/theme.mjs";

test("a Tree gives siblings unique names and dotted ids under its root", () => {
  const t = new Tree("ScreenGui", "Shop", "Panel");
  const screen = t.add("Shop", "Frame", "Screen", {}, "Panel/Screen");
  const a = t.add(screen, "Frame", "Row", {}, "Panel/Row");
  const b = t.add(screen, "Frame", "Row", {}, "Panel/Row");
  assert.deepEqual([screen, a, b], ["Shop.Screen", "Shop.Screen.Row", "Shop.Screen.Row2"]);
  assert.equal(t.nodes[0].parent, null);
  assert.equal(t.get(b).name, "Row2");
  assert.equal(t.get(b).attrs.GaxiaKit, "Panel/Row");
});

test("tracked properties are baked into GaxiaKit_ attributes with their types", () => {
  const t = new Tree("ScreenGui", "G", "Panel");
  const id = t.add("G", "TextLabel", "Title", { Text: "ARMORY", TextColor3: "#E2EDEA", Size: [1, 0, 0.2, 0], Font: "SourceSansBold", TextScaled: true }, "Panel/Title");
  const corner = t.mod(id, "UICorner", { CornerRadius: [0, 12] });
  const n = t.get(id);
  assert.deepEqual(n.attrs.GaxiaKit_Text, "ARMORY");
  assert.deepEqual(n.attrs.GaxiaKit_TextColor3, { type: "Color3", value: "#E2EDEA" });
  assert.deepEqual(n.attrs.GaxiaKit_Size, { type: "UDim2", value: [1, 0, 0.2, 0] });
  assert.equal(n.attrs.GaxiaKit_Font, "SourceSansBold");
  assert.equal(n.attrs.GaxiaKit_TextScaled, undefined, "untracked props get no attribute");
  assert.deepEqual(t.get(corner).attrs.GaxiaKit_CornerRadius, { type: "UDim", value: [0, 12] });
  assert.equal(t.get(corner).name, "Corner");
  assert.ok(TRACKED.includes("BackgroundColor3") && TRACKED.includes("Position"));
});

test("the world GUI properties the kit sets are baked too, so an edit to one is a hand edit", () => {
  const t = new Tree("BillboardGui", "Nameplate", "Nameplate", { MaxDistance: 60, StudsOffsetWorldSpace: [0, 2, 0], SizeOffset: [0, 1.1] });
  const title = t.add("Nameplate", "TextLabel", "Title", { TextSize: 18, TextScaled: false }, "Nameplate/Title");
  const root = t.get("Nameplate").attrs;
  assert.equal(root.GaxiaKit_MaxDistance, 60);
  assert.deepEqual(root.GaxiaKit_StudsOffsetWorldSpace, { type: "Vector3", value: [0, 2, 0] });
  assert.deepEqual(root.GaxiaKit_SizeOffset, { type: "Vector2", value: [0, 1.1] });
  assert.equal(t.get(title).attrs.GaxiaKit_TextSize, 18);
});

test("pascal makes safe instance names", () => {
  assert.equal(pascal("Iron Sword"), "IronSword");
  assert.equal(pascal("x10 boost!"), "X10Boost");
  assert.equal(pascal("ร้าน", "Item"), "Item");
  assert.equal(pascal("9 lives"), "N9Lives");
});

test("skin: After Hours fills are flat; Candy Night adds corners, rims, gradients and title outlines", () => {
  const ah = makeSkin(loadTheme("after-hours"));
  const cn = makeSkin(loadTheme("candy-night"));
  const p = ah.fill("panel");
  assert.deepEqual(p.props, { BackgroundColor3: "#0C1412", BackgroundTransparency: 0, BorderSizePixel: 0 });
  assert.deepEqual(p.mods, []);
  const c = cn.fill("panel");
  assert.deepEqual(c.mods.map((m) => m.class), ["UICorner", "UIStroke", "UIGradient", "UIShadow"]);
  assert.deepEqual(c.mods[1].props, { ApplyStrokeMode: "Border", Thickness: 3, Color: "#7A68E0" });
  const b = cn.fill("primary", 44);
  assert.deepEqual(b.mods.map((m) => m.class), ["UICorner", "UIStroke", "UIGradient"]);
  assert.throws(() => cn.fill("primary"), /fill primary needs the button's height/);
  assert.equal(b.mods[1].props.Color, "#1D4508");
  assert.equal(cn.fill("chip").mods[0].props.CornerRadius[0], 0.5);
  assert.equal(cn.strokePx("primary"), 2);
  assert.equal(ah.strokePx("primary"), 0);
});

test("skin: text roles set font, colour, TextScaled and a size constraint; Candy titles get an outline", () => {
  const ah = makeSkin(loadTheme("after-hours"));
  const cn = makeSkin(loadTheme("candy-night"));
  const t = ah.text("title", "text", "Armory");
  assert.equal(t.props.Text, "ARMORY");
  assert.equal(t.props.Font, "SourceSansBold");
  assert.equal(t.props.TextColor3, "#E2EDEA");
  assert.equal(t.props.TextScaled, true);
  assert.deepEqual(t.mods[0], { class: "UITextSizeConstraint", props: { MinTextSize: 14, MaxTextSize: 72 } }); // round 2: After Hours text can follow a window grown 3x
  assert.equal(cn.text("title", "text", "Armory").mods[1].props.ApplyStrokeMode, "Contextual");
  assert.equal(cn.text("body", "text", "Hi").mods.length, 1);
  assert.equal(ah.label("button", "buy"), "[ BUY ]");
  assert.equal(cn.label("button", "Buy"), "Buy");
});

test("modifiers carry their component's tag; a UIGradient's Color is baked as a ColorSequence", () => {
  const t = new Tree("ScreenGui", "G", "Panel");
  const panel = t.add("G", "Frame", "Panel", {}, "Panel/Panel");
  const pad = t.mod(panel, "UIPadding", { PaddingLeft: [0.1, 0] });
  const grad = t.mod(panel, "UIGradient", { Color: [[0, "#FFFFFF"], [1, "#D9D9D9"]], Rotation: 90 });
  const stroke = t.mod(panel, "UIStroke", { Color: "#7A68E0", Thickness: 3 });
  assert.equal(t.get(pad).attrs.GaxiaKit, "Panel/Pad");
  assert.deepEqual(t.get(grad).attrs.GaxiaKit_Color, { type: "ColorSequence", value: [[0, "#FFFFFF"], [1, "#D9D9D9"]] });
  assert.deepEqual(t.get(stroke).attrs.GaxiaKit_Color, { type: "Color3", value: "#7A68E0" });
  assert.equal(t.get(stroke).attrs.GaxiaKit, "Panel/Stroke");
});
