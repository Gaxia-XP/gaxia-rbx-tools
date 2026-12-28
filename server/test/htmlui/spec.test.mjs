import { test } from "node:test";
import assert from "node:assert/strict";
import { checkTree } from "../../lib/htmlui/spec.mjs";

const label = (Text) => ({ key: "T", name: "Text", class: "TextLabel", children: [], props: {
  Text, Size: { udim2: [1, 0, 1, 0] }, TextXAlignment: { enum: "Enum.TextXAlignment.Center" },
  FontFace: { font: { family: "rbxasset://fonts/families/FredokaOne.json", weight: "Regular", style: "Normal" } },
} });
const screen = (...children) => ({ key: "Shop", name: "Shop", class: "ScreenGui", props: {}, children });
const picture = { key: "A", name: "Art", class: "ImageLabel", props: { Image: "art:Badge" }, children: [
  { key: "A/Corner", name: "UICorner", class: "UICorner", props: { CornerRadius: { udim: [0.5, 0] } }, children: [] },
] };

test("checkTree returns every problem at once", () => {
  assert.deepEqual(checkTree(screen(label("GO"), picture)), []);
  const bad = screen(
    { key: "X", name: "X", class: "TextBoxx", props: {}, children: [] },
    { key: "X", name: "", class: "Frame", props: { Size: { udim2: [1, 0, 1] }, Rotation: Number.NaN, Fill: { colorseq: [[0, "#FFF"], [1, "#000000"]] } }, children: [] },
    { key: "C", name: "C", class: "UICorner", props: { CornerRadius: { what: 1 } }, children: [label("GO")] },
  );
  const problems = checkTree(bad);
  for (const part of [/X: unknown class TextBoxx/, /X: the key is used twice/, /X: no name/, /X\.Size/, /X\.Rotation/, /X\.Fill/, /C: a UICorner holds nothing/, /C\.CornerRadius/]) {
    assert.equal(problems.filter((problem) => part.test(problem)).length, 1, `${part} in ${problems.join(" | ")}`);
  }
});

test("checkTree: a stroke may hold a gradient of its own, and a shadow's copy says whose it is", () => {
  const gradient = { key: "T/S/G", name: "UIGradient", class: "UIGradient", props: { Color: { colorseq: [[0, "#FFFFFF"], [1, "#FFFFFF"]] } }, children: [] };
  const stroke = (children) => ({ key: "T/S", name: "UIStroke", class: "UIStroke", props: { Color: "#111111" }, children });
  const shadow = { key: "T/Shadow", name: "UIShadow", class: "UIShadow", props: { Mode: { enum: "Enum.ApplyShadowMode.Text" }, Offset: { udim2: [0, 0, 0.1, 0] } }, children: [] };
  const text = { ...label("GO"), children: [stroke([gradient]), shadow] };
  const copy = { ...label("GO"), key: "T_Shadow", name: "Text_Shadow", shadowOf: "T" };
  assert.deepEqual(checkTree(screen(text, copy)), []);
  assert.equal(checkTree(screen({ ...text, children: [stroke([{ ...shadow, key: "T/S/U" }])] })).length, 1);
});

test("checkTree: two parts of one name in the same part, but not in two parts", () => {
  const frame = (name, ...children) => ({ key: name, name, class: "Frame", props: {}, children });
  assert.deepEqual(checkTree(screen(frame("A", label("GO")), frame("B", { ...label("GO"), key: "B/T" }))), []);
  assert.deepEqual(checkTree(screen(frame("A", label("GO"), frame("Text")))), ['A: two parts in it are named Text, and one is the converter\'s own: give data-ui "Text" another name']);
});
