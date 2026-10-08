// Round 2: the After Hours preset's own layouts (gaxia-ui .../after-hours/DESIGN.md, Layout and Components):
// a left-anchored modal, the title / unit id / tube header, tapes in a footer at the bottom right.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compilePanel } from "../lib/uikit/components/panel.mjs";
import { makeKit } from "../lib/uikit/components/kit.mjs";
import { loadTheme } from "../lib/uikit/theme.mjs";
import { validate } from "../lib/uikit/validate.mjs";
import { checkScreenRoot, SCREENS } from "../lib/uikit/verify.mjs";
import { layout } from "../lib/uikit/layout.mjs";

function build(spec, th = "after-hours") {
  const theme = loadTheme(th);
  const v = validate(spec, theme);
  assert.deepEqual(v.errors, [], JSON.stringify(v.errors));
  const kit = makeKit(theme);
  const out = compilePanel(v.nodes[0], kit);
  assert.deepEqual(kit.errors, [], `${th}: ${JSON.stringify(kit.errors)}`);
  return { ...out, kit, theme };
}
const tagged = (nodes, tag) => nodes.filter((n) => n.attrs?.GaxiaKit === tag);
const near = (a, b, e = 0.01) => Math.abs(a - b) <= e;
const REF = SCREENS[0];
const HD = SCREENS.find((s) => s.w === 1920 && s.h === 1080);

test("an After Hours panel is anchored left at 5% of the screen on every screen; Candy and gacha panels stay centred", () => {
  const spec = { use: "Panel", name: "Pause", title: "Paused", content: [{ use: "Text", text: "Game paused" }] };
  for (const th of ["after-hours", "candy-night", "gacha-gold"]) {
    const { nodes } = build(spec, th);
    for (const s of SCREENS) {
      const r = layout(nodes, s).rects.get("Pause.Screen.Panel");
      if (th === "after-hours") assert.ok(near(r.l, 0.05 * s.w), `${th} ${s.name}: left edge at ${r.l}`);
      else assert.ok(near((r.l + r.r) / 2, s.w / 2), `${th} ${s.name}: centre at ${(r.l + r.r) / 2}`);
      assert.ok(near((r.t + r.b) / 2, s.h / 2), `${th} ${s.name}: middle at ${(r.t + r.b) / 2}`);
    }
    assert.deepEqual(checkScreenRoot(nodes).map((i) => `${i.code} ${i.id}`), [], th);
  }
  // A shop panel (one that holds an ItemGrid) takes the shop width.
  const shop = build({ use: "Panel", name: "Shop", title: "Supply", content: [{ use: "ItemGrid", items: [{ name: "Lantern", price: 40, currency: "Coins" }] }] });
  const r = layout(shop.nodes, REF).rects.get("Shop.Screen.Panel");
  assert.ok(near(r.l, 0.05 * REF.w) && near(r.r - r.l, 0.9 * REF.w), `shop: ${r.l}, ${r.r - r.l}`);
});

test("an After Hours medium window is 60% (+-2%) of a 1920x1080 screen's width", () => {
  const { nodes } = build({ use: "Panel", name: "Pause", title: "Paused", size: "medium", content: [{ use: "Text", text: "Game paused" }] });
  const r = layout(nodes, HD).rects.get("Pause.Screen.Panel");
  assert.ok(Math.abs((r.r - r.l) / HD.w - 0.6) <= 0.02, `${(r.r - r.l) / HD.w}`);
});

test("an After Hours header is the title, the subtitle in the mono dim font, then a 2 px paper tube, top to bottom, and the title is left-aligned with or without a close", () => {
  for (const close of [true, false]) {
    const { nodes, theme } = build({ use: "Panel", name: "Log", title: "Night Log", subtitle: "Unit 7 / Floor 13", close, content: [{ use: "Text", text: "All quiet" }] });
    const title = nodes.find((n) => n.id === "Log.Screen.Panel.Header.Title");
    const sub = tagged(nodes, "Panel/Subtitle")[0];
    const [tube] = tagged(nodes, "Panel/Rule");
    assert.equal(title.props.TextXAlignment, "Left", `close ${close}`);
    assert.equal(nodes.filter((n) => n.parent === "Log.Screen.Panel.Header" && n.class === "TextButton").length, 0, "no close in the header");
    assert.deepEqual([sub.props.Text, sub.props.Font, sub.props.TextColor3, sub.props.TextXAlignment], ["UNIT 7 / FLOOR 13", theme.font.number, theme.color.textDim, "Left"]);
    assert.deepEqual([tube.props.Size, tube.props.BackgroundColor3], [[1, 0, 0, 2], theme.colors.paper]);
    for (const s of SCREENS) {
      const rects = layout(nodes, s).rects;
      const [a, b, c] = [title.id, sub.id, tube.id].map((id) => rects.get(id));
      assert.ok(a.b <= b.t + 1e-6 && b.b <= c.t + 1e-6, `${s.name}: title, subtitle, tube in order`);
      assert.ok(near(c.b - c.t, 2, 1e-6), `${s.name}: the tube is ${c.b - c.t} px`);
    }
    assert.deepEqual(checkScreenRoot(nodes).map((i) => `${i.code} ${i.id}`), [], `close ${close}`);
  }
});

test("Candy and gacha draw a subtitle as a muted caption centred under the header; no subtitle, no line", () => {
  for (const th of ["candy-night", "gacha-gold"]) {
    const { nodes, theme } = build({ use: "Panel", name: "Log", title: "Night Log", subtitle: "Day 3 of 7", content: [{ use: "Text", text: "All quiet" }] }, th);
    const sub = tagged(nodes, "Panel/Subtitle")[0];
    assert.deepEqual([sub.props.Text, sub.props.Font, sub.props.TextColor3, sub.props.TextXAlignment], ["Day 3 of 7", theme.font.caption, theme.color.textDim, "Center"], th);
    const rects = layout(nodes, REF).rects;
    assert.ok(rects.get("Log.Screen.Panel.Header").b <= rects.get(sub.id).t + 1e-6, th);
    assert.deepEqual(checkScreenRoot(nodes).map((i) => `${i.code} ${i.id}`), [], th);
    const none = build({ use: "Panel", name: "Log", title: "Night Log", content: [{ use: "Text", text: "All quiet" }] }, th);
    assert.equal(tagged(none.nodes, "Panel/Subtitle").length, 0, th);
  }
});

test("an After Hours close is a [ BACK ] tape in a footer at the bottom right, and the primary Button is the last tape of the last footer row", () => {
  const { nodes, theme } = build({ use: "Panel", name: "Gate", title: "Gate", content: [
    { use: "Text", text: "The lift is here" }, { use: "Button", label: "Ready", style: "primary" }, { use: "Button", label: "Skip" }] });
  const rows = tagged(nodes, "Panel/Footer");
  assert.ok(rows.length >= 1, "a footer");
  const tapes = nodes.filter((n) => n.class === "TextButton");
  assert.ok(tapes.every((b) => rows.some((r) => r.id === b.parent)), "every tape sits in the footer");
  const close = tagged(nodes, "Panel/Close")[0];
  assert.equal(close.props.Text, "[ BACK ]");
  const ready = nodes.find((n) => n.name === "ReadyButton");
  assert.equal(ready.props.BackgroundColor3, theme.color.primary);
  const last = rows.at(-1);
  const inLast = nodes.filter((n) => n.parent === last.id && n.class === "TextButton").sort((a, b) => a.props.LayoutOrder - b.props.LayoutOrder);
  assert.equal(inLast.at(-1).id, ready.id, "the primary is the last tape of the last row");
  for (const s of SCREENS) {
    const rects = layout(nodes, s).rects;
    const r = rects.get(ready.id);
    for (const b of tapes) assert.ok(rects.get(b.id).r <= r.r + 1e-6 && rects.get(b.id).b <= r.b + 1e-6, `${s.name}: ${b.name} is right of or below the primary`);
    assert.ok(rects.get(rows[0].id).t >= rects.get("Gate.Screen.Panel.Body").b - 1e-6, `${s.name}: the footer is under the body`);
  }
  assert.deepEqual(checkScreenRoot(nodes).map((i) => `${i.code} ${i.id} ${i.detail}`), []);
});

test("two short tapes share a footer row, two long ones take a row each", () => {
  const rowsOf = (a, b) => {
    const { nodes } = build({ use: "Panel", name: "Menu", title: "Menu", size: "large", close: false, content: [
      { use: "Text", text: "Pick one" }, { use: "Button", label: a }, { use: "Button", label: b }] });
    assert.deepEqual(checkScreenRoot(nodes).map((i) => `${i.code} ${i.id} ${i.detail}`), [], `${a} ${b}`);
    return tagged(nodes, "Panel/Footer").length;
  };
  assert.equal(rowsOf("Leaderboards", "Inventory"), 1); // 21 characters
  assert.equal(rowsOf("Leaderboards", "Statistics"), 2); // 22 characters
});

test("a Panel without close or trailing Buttons has no footer", () => {
  const { nodes } = build({ use: "Panel", name: "Note", title: "Note", close: false, content: [{ use: "Button", label: "Go" }, { use: "Text", text: "Stay close" }] });
  assert.equal(tagged(nodes, "Panel/Footer").length, 0);
  assert.equal(nodes.find((n) => n.name === "GoButton").parent, "Note.Screen.Panel.Body");
});
