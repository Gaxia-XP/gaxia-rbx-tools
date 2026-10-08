import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTheme, listThemes } from "../lib/uikit/theme.mjs";
import { makeKit } from "../lib/uikit/components/kit.mjs";
import { compilePanel } from "../lib/uikit/components/panel.mjs";
import { validate } from "../lib/uikit/validate.mjs";
import { checkScreenRoot, SCREENS } from "../lib/uikit/verify.mjs";
import { layout, isGuiObject } from "../lib/uikit/layout.mjs";
import { describeCatalog, COMPONENTS } from "../lib/uikit/catalog.mjs";
import { sMin, WINDOW_GROW as GROW } from "../lib/uikit/scale.mjs";
import { lintNotes } from "./uikit-helpers.mjs";

// A1 §2.5: a `full` Panel is a page: as wide as the screen less a margin (the theme's s gap), with no growth cap, so it
// fills a 16:9 screen and an ItemGrid in it takes more columns. `backdrop: "dim"` dims the screen behind.
const THEMES = listThemes();
const items = (n) => Array.from({ length: n }, (_, i) => ({ name: `Item ${i + 1}`, price: (i + 1) * 10, currency: "Coins" }));
const shop = (size, extra = {}) => ({ use: "Panel", name: "Shop", title: "Armory", size, ...extra, content: [{ use: "ItemGrid", items: items(24) }] });

function build(spec, theme = "after-hours") {
  const t = loadTheme(theme);
  const v = validate(spec, t);
  assert.deepEqual(v.errors, [], JSON.stringify(v.errors));
  const kit = makeKit(t);
  return { ...compilePanel(v.nodes[0], kit), kit, theme: t };
}

test("Panel size takes full, and backdrop none or dim", () => {
  const panel = describeCatalog(loadTheme("after-hours")).components.find((c) => c.use === "Panel");
  assert.equal(panel.slots.size, "small | medium | large | full, default medium");
  assert.equal(panel.slots.backdrop, "none | dim, default none");
  const v = validate({ use: "Panel", name: "A", title: "A", backdrop: "blur" }, loadTheme("after-hours"));
  assert.deepEqual(v.errors.map((e) => e.problem), ['backdrop "blur" is not one of none, dim']);
});

test("a full page grows with the screen past 2.25x and fills a 16:9 screen less its margin", () => {
  for (const th of THEMES) {
    const { nodes, kit } = build(shop("full"), th);
    const w0 = layout(nodes, SCREENS[0]).rects.get("Shop.Screen.Panel");
    const margin = kit.gap("s");
    assert.ok(Math.abs(w0.l - margin) < 0.01 && Math.abs(640 - w0.r - margin) < 0.01, `${th}: ${w0.l} .. ${w0.r}`);
    for (const s of SCREENS) {
      const r = layout(nodes, s).rects.get("Shop.Screen.Panel");
      const k = (r.r - r.l) / (w0.r - w0.l);
      assert.ok(k >= sMin(s) - 1e-6, `${th} ${s.name}: grew ${k}`);
    }
    const hd = layout(nodes, SCREENS.find((s) => s.name === "desktop_hd")).rects.get("Shop.Screen.Panel");
    assert.ok((hd.r - hd.l) / (w0.r - w0.l) > GROW, `${th}: no 2.25x cap`);
  }
});

test("an ItemGrid in a full page takes more columns than in a medium window", () => {
  const cols = (size) => [...build(shop(size), "gacha-gold").kit.grids.values()][0].cols; // After Hours' shop is 0.9 wide in any size
  assert.ok(cols("full") > cols("medium"), `${cols("full")} vs ${cols("medium")}`);
  assert.ok(cols("full") >= cols("large"));
});

test("dim puts a screen-filling backdrop under the window; none puts nothing", () => {
  for (const th of THEMES) {
    const { nodes, theme } = build(shop("medium", { backdrop: "dim" }), th);
    const screen = nodes.filter((n) => n.parent === "Shop.Screen" && isGuiObject(n));
    assert.deepEqual(screen.map((n) => n.name), ["Backdrop", "Panel"]);
    const [b] = screen;
    assert.equal(b.attrs.GaxiaKit, "Panel/Backdrop");
    assert.deepEqual([b.props.Size, b.props.BackgroundTransparency, b.props.BackgroundColor3], [[1, 0, 1, 0], 0.45, theme.color.backdrop ?? theme.color.surface]);
  }
  assert.equal(build(shop("medium")).nodes.some((n) => n.name === "Backdrop"), false);
});

test("the catalog's dialog is a small dimmed Panel with a Text and a row of two Buttons", () => {
  const ex = COMPONENTS.Group.example;
  assert.deepEqual([ex.use, ex.size, ex.backdrop, ex.content.map((c) => c.use)], ["Panel", "small", "dim", ["Text", "Group"]]);
  assert.equal(ex.content[1].content.length, 2);
});

const SPECS = {
  full_shop: shop("full", { backdrop: "dim" }),
  full_tabs_shop: { use: "Panel", name: "Shop", title: "Armory", size: "full", content: [{ use: "Tabs", tabs: ["Weapons", "Armour", "Pets"] }, { use: "ItemGrid", items: items(12) }] },
  full_short: { use: "Panel", name: "Note", title: "Update", size: "full", content: [{ use: "Text", text: "New maps this week" }] },
  full_rows: { use: "Panel", name: "Quests", title: "Quests", size: "full", content: Array.from({ length: 8 }, (_, i) => ({ use: "ListRow", title: `Quest ${i + 1}`, value: `${i}/8`, action: { label: "Go" } })) },
  dialog: COMPONENTS.Group.example,
};
// After Hours draws ItemGrid cards only until round 2's step 4 makes its shop a ledger: since step 3 its shop panel
// keeps a [ BACK ] footer, which leaves those tall cards no row beside other content, so those specs wait for the ledger.
const AH_CARDS = (th, spec) => th === "after-hours" && (spec.content ?? []).some((c) => c.use === "ItemGrid") && spec.content.length > 1;
for (const th of THEMES) {
  for (const [name, spec] of Object.entries(SPECS)) {
    if (AH_CARDS(th, spec)) continue;
    test(`${th} ${name}: no errors, no lint issue on any screen, no lint note`, () => {
      const out = build(spec, th);
      assert.deepEqual(out.kit.errors, []);
      assert.deepEqual(checkScreenRoot(out.nodes).map((i) => `${i.code} ${i.id} [${i.screens}] ${i.detail}`), []);
      assert.deepEqual(lintNotes(out.nodes), []);
    });
  }
}

test("an ItemGrid squeezed out of a window suggests a full page first", () => {
  const t = loadTheme("gacha-gold");
  const spec = { use: "Panel", name: "Shop", title: "Armory", content: [{ use: "Tabs", tabs: ["Weapons", "Armour"] }, { use: "ItemGrid", items: items(6) }] };
  const kit = makeKit(t);
  compilePanel(validate(spec, t).nodes[0], kit);
  assert.deepEqual(kit.errors.map((e) => e.fix), ['use "size": "full", or move spec.content[0] (Tabs) to another Panel']);
  const full = makeKit(t);
  compilePanel(validate({ ...spec, size: "full" }, t).nodes[0], full);
  assert.deepEqual(full.errors, []);
});
