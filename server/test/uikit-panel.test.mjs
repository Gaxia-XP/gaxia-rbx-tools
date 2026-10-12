import { test } from "node:test";
import assert from "node:assert/strict";
import { compilePanel } from "../lib/uikit/components/panel.mjs";
import { makeKit } from "../lib/uikit/components/kit.mjs";
import { loadTheme, listThemes } from "../lib/uikit/theme.mjs";
import { validate } from "../lib/uikit/validate.mjs";
import { checkScreenRoot, checkScreenRoots, SCREENS } from "../lib/uikit/verify.mjs";
import { compile } from "../lib/uikit/compile.mjs";
import { runUikit } from "../lib/uikit/index.mjs";
import { FakeStudio } from "./uikit-fake-studio.mjs";
import { H01_target1_b0, H09_target1_b0, H11_target1_b0, H11_target1_b2 } from "./uikit-heldout-specs.mjs";
import { layout, isGuiObject } from "../lib/uikit/layout.mjs";
import { COMPONENTS } from "../lib/uikit/catalog.mjs";
import { KIT_VERSION } from "../lib/uikit/nodes.mjs";
import { sMin, WINDOW_GROW as GROW } from "../lib/uikit/scale.mjs";
import { lintNotes } from "./uikit-helpers.mjs";

const THEMES = listThemes();

function build(spec, themeName) {
  const theme = loadTheme(themeName);
  const v = validate(spec, theme);
  assert.deepEqual(v.errors, [], JSON.stringify(v.errors));
  const kit = makeKit(theme);
  return { ...compilePanel(v.nodes[0], kit), kit, theme, node: v.nodes[0] };
}

const items = (n, f = (i) => ({ name: `Item ${i + 1}`, price: (i + 1) * 10, currency: "Coins" })) => Array.from({ length: n }, (_, i) => f(i));

// Specs that push each guarantee: every size, both close states, every content kind, text at its limits.
const SPECS = {
  catalog_panel: COMPONENTS.Panel.example,
  catalog_grid: COMPONENTS.ItemGrid.example,
  catalog_group: COMPONENTS.Group.example,
  empty: { use: "Panel", name: "Note", title: "Note" },
  no_close: { use: "Panel", name: "Pause", title: "Paused", close: false, size: "small", content: [{ use: "Text", text: "Game paused" }] },
  small_mix: { use: "Panel", name: "Stats", title: "Stats", size: "small", content: [
    { use: "Text", text: "Level 12 Ranger", role: "title" },
    { use: "Bar", label: "HP", kind: "health", value: 0.8 },
    { use: "Group", content: [{ use: "Button", label: "Heal", style: "primary" }, { use: "Button", label: "Rest" }] },
    { use: "Button", label: "Leave", style: "danger" },
  ] },
  large_mix: { use: "Panel", name: "Quest", title: "Quests", size: "large", content: [
    { use: "Text", text: "Collect every coin before dusk!!", role: "body" },
    { use: "Text", text: "Reward", role: "caption" },
    { use: "Text", text: "1,250", role: "number" },
    { use: "Group", direction: "row", content: [{ use: "Bar", label: "Progress", kind: "xp", value: 0.35 }, { use: "Button", label: "Track", style: "primary" }] },
  ] },
  bars_column: { use: "Panel", name: "Vitals", title: "Vitals", content: [
    { use: "Group", direction: "column", gap: "s", content: ["health", "energy", "xp", "custom"].map((kind, i) => ({ use: "Bar", label: ["HP", "Stamina", "XP", "Hunger"][i], kind, value: (i + 1) / 5 })) },
  ] },
  aligned: { use: "Panel", name: "Menu", title: "Menu", content: [
    { use: "Group", direction: "column", align: "start", content: [{ use: "Button", label: "Play" }, { use: "Button", label: "Settings" }] },
    { use: "Group", direction: "row", align: "end", gap: "l", content: [{ use: "Text", text: "Sound" }, { use: "Button", label: "On" }] },
  ] },
  scroll: { use: "Panel", name: "Settings", title: "Settings", size: "small", content: ["Graphics", "Audio", "Controls", "Language", "Account", "Credits", "Quit"].map((label) => ({ use: "Button", label })) },
  grid_full: { use: "Panel", name: "Shop", title: "Weapon Shop", size: "large", content: [
    { use: "Text", text: "Spend your coins", role: "caption" },
    { use: "ItemGrid", items: items(24, (i) => ({ name: i % 3 ? `Blade ${i}` : "Mythic Shadow Blade", price: 1250 * (i + 1), currency: "Diamonds", badge: i % 4 ? undefined : "NEW", icon: i % 2 ? "!" : "rbxassetid://123" })) },
  ] },
  grid_over: { use: "Panel", name: "Armory", title: "Armory", content: [{ use: "ItemGrid", items: items(30) }] },
  grid_one: { use: "Panel", name: "Deal", title: "Deal", size: "large", content: [{ use: "ItemGrid", items: items(1), buy: "Get" }] },
  grid_small: { use: "Panel", name: "Pets", title: "Pets", size: "small", content: [{ use: "ItemGrid", items: items(5, (i) => ({ name: `Pet ${i}`, badge: "RARE" })) }] },
  icon_button: { use: "Panel", name: "Daily", title: "Daily", content: [{ use: "Button", label: "Claim", style: "primary", icon: "rbxassetid://456" }, { use: "Button", label: "Later", icon: "*" }] },
  // Round 2, step 3: a title, a subtitle and three Buttons, one primary (After Hours puts them in a footer).
  ah_menu: { use: "Panel", name: "Menu", title: "Night Shift", subtitle: "Unit 7 / Floor 13", content: [
    { use: "Button", label: "Resume", style: "primary" }, { use: "Button", label: "Settings" }, { use: "Button", label: "Quit" }] },
  // Round 2, step 4: shops of 5 and 12 items (an After Hours ledger in two columns; 12 scroll). No Button: in the card
  // themes a medium shop with a subtitle and a Button has no room for a row of cards (one shop window is step 6).
  ah_shop5: { use: "Panel", name: "Supply", title: "Supply", content: [{ use: "ItemGrid", items: items(5, (i) => ({ name: ["Lantern", "Rope", "Fuse", "Battery", "Med Kit"][i], price: (i + 1) * 10, currency: "Coins" })) }] },
  ah_shop12: { use: "Panel", name: "Supply", title: "Supply", subtitle: "CR 0240 / Departs 00:30", content: [
    { use: "ItemGrid", items: items(12, (i) => ({ name: `Flare ${i + 1}`, price: 5 * (i + 1), currency: "Coins", ...(i % 4 ? {} : { badge: "NEW" }), ...(i === 3 ? { state: "owned" } : {}) })) }] },
  // Round 2, step 9: the Candy Night shop modal (cards beside a detail pane), with rarity, states, tabs and a long catalogue.
  cn_shop6: { use: "Panel", name: "Eggs", title: "Egg Shop", content: [{ use: "ItemGrid", selected: 2, items: items(6, (i) => ({ name: ["Lantern", "Rope", "Fuse", "Battery", "Med Kit", "Compass"][i], price: (i + 1) * 15, currency: "Gems" })) }] },
  cn_shop30_rarity: { use: "Panel", name: "Eggs", title: "Egg Shop", size: "large", content: [{ use: "ItemGrid", selected: 4, items: items(30, (i) => ({
    name: `Orb ${i + 1}`, price: 250 * (i + 1), currency: "Gems", rarity: ["common", "uncommon", "rare", "epic", "legendary", "mythic"][i % 6], ...(i === 3 ? { state: "locked" } : i === 5 ? { state: "owned" } : {}) })) }] },
  cn_shop_tabs: { use: "Panel", name: "Eggs", title: "Egg Shop", size: "full", content: [{ use: "Tabs", tabs: ["Eggs", "Boosts", "Passes"] }, { use: "ItemGrid", items: items(9) }] },
  // Fix round 3, step 3: H11's 8 pets (3 equipped, Koala SHINY) as an inventory with a Sell on each card.
  cn_inventory_each: { use: "Panel", name: "Inventory", title: "My Pets", content: [{ use: "ItemGrid", buy: "Sell", each: true, items: H11_target1_b0.spec[0].content[1].items }] },
  // Fix round 3, step 7: H01's 8 supplies, two with badges, a close and a dim backdrop (After Hours folds [ BACK ] into the header).
  ah_shop8_badges: H01_target1_b0.spec[0],
  // Fix round 3, step 10: H09's YOU DIED (three ListRows, then a column Group of three Buttons), and seven ListRows that
  // scroll followed by a row Group of two Buttons.
  ah_gameover_column: H09_target1_b0.spec[0],
  cn_rows_then_buttons: { use: "Panel", name: "Results", title: "Results", content: [
    ...Array.from({ length: 7 }, (_, i) => ({ use: "ListRow", title: `Round ${i + 1}`, value: `${(i + 1) * 10} pts` })),
    { use: "Group", direction: "row", content: [{ use: "Button", label: "Play Again", style: "primary" }, { use: "Button", label: "Lobby" }] }] },
};

for (const th of THEMES) {
  for (const [name, spec] of Object.entries(SPECS)) {
    test(`${th} ${name}: no errors, no lint issue on any screen, no lint note`, () => {
      const out = build(spec, th);
      assert.deepEqual(out.kit.errors, []);
      const issues = checkScreenRoot(out.nodes);
      assert.deepEqual(issues.map((i) => `${i.code} ${i.id} [${i.screens}] ${i.detail}`), []);
      assert.deepEqual(lintNotes(out.nodes), []);
    });
  }
}

test("the ScreenGui carries the screen-safety props, the spec, the kit version and the theme", () => {
  const out = build(SPECS.small_mix, "after-hours");
  const root = out.nodes[0];
  assert.equal(root.class, "ScreenGui");
  assert.equal(root.name, "Stats");
  assert.deepEqual([root.props.ResetOnSpawn, root.props.ZIndexBehavior, root.props.ScreenInsets], [false, "Sibling", "CoreUISafeInsets"]);
  assert.deepEqual(JSON.parse(root.attrs.GaxiaKit_Spec), JSON.parse(JSON.stringify(out.node, (k, v) => (k === "at" ? undefined : v))));
  assert.equal(root.attrs.GaxiaKit_Version, KIT_VERSION);
  assert.equal(root.attrs.GaxiaKit_Theme, "after-hours");
  assert.equal(root.attrs.GaxiaKit, "Panel/ScreenGui");
});

test("every kit GuiObject is tagged, sibling names are unique, every button has a 44x44 floor", () => {
  for (const th of THEMES) {
    for (const spec of Object.values(SPECS)) {
      const { nodes } = build(spec, th);
      const seen = new Set();
      for (const n of nodes) {
        const key = `${n.parent}|${n.name}`;
        assert.ok(!seen.has(key), `duplicate ${key}`);
        seen.add(key);
        if (n.parent && isGuiObject(n)) assert.match(n.attrs.GaxiaKit ?? "", /^[A-Z][A-Za-z]+\/[A-Z][A-Za-z]+$/, n.id);
        if (n.class === "TextButton") {
          const limit = nodes.find((m) => m.parent === n.id && m.class === "UISizeConstraint");
          assert.deepEqual(limit?.props.MinSize, [44, 44], n.id);
        }
      }
    }
  }
});

test("the panel grows like a picture: at least min(W/640, H/360) on every screen, at most its theme's windowGrow (on screens 1024 px and wider a window with a scrolling grid may grow past it, within 90% of the screen's height: 12c)", () => {
  for (const th of THEMES) {
    const { nodes, theme } = build(SPECS.grid_full, th);
    const GROW = theme.layout.windowGrow;
    const ref = layout(nodes, SCREENS[0]).rects.get("Shop.Screen.Panel");
    const w0 = ref.r - ref.l, h0 = ref.b - ref.t;
    for (const s of SCREENS) {
      const r = layout(nodes, s).rects.get("Shop.Screen.Panel");
      const k = (r.r - r.l) / w0;
      assert.ok(Math.abs((r.b - r.t) / h0 - k) < 1e-3, `${s.name}: the shape changed`);
      const most = s.w >= 1024 ? Math.max(GROW, (0.9 * s.h) / h0) : GROW;
      assert.ok(k >= sMin(s, GROW) - 1e-5 && k <= most + 1e-5, `${s.name}: grew ${k}`);
    }
    // A shop takes its theme's shop width (Candy Night's shop modal is 82% since round 2, step 9), else large is 90%.
    assert.ok(Math.abs(w0 - (theme.layout.panel?.shop ?? 0.9) * 640) < 0.01, `${th}: ${w0} px wide`);
  }
});

test("a body taller than the window scrolls on a canvas; an ItemGrid scrolls its own cards", () => {
  const { nodes } = build(SPECS.scroll, "after-hours");
  const body = nodes.find((n) => n.id === "Settings.Screen.Panel.Body");
  assert.equal(body.class, "ScrollingFrame");
  const out = layout(nodes, SCREENS[0]);
  const r = out.rects.get(body.id);
  assert.ok(out.canvas.get(body.id) > r.b - r.t + 44, "the canvas holds more than the window");
  const grid = build(SPECS.grid_full, "candy-night").nodes.find((n) => n.name === "ItemGrid");
  assert.equal(grid.class, "ScrollingFrame");
  assert.equal(grid.props.AutomaticCanvasSize, "Y");
});

test("items past 48 are left out and named; Track, Fill and Label are always made; a Fill shows the value", () => {
  // Round 2, step 6: one shop window holds up to 48 items (was 24).
  for (const th of THEMES) {
    const out = build({ ...SPECS.grid_over, content: [{ use: "ItemGrid", items: items(52) }] }, th);
    assert.deepEqual(out.kit.leftOut, [{ what: "items 49-52 (Item 49, Item 50, Item 51, +1 more)", why: "an ItemGrid holds at most 48 items" }], th);
    assert.equal(out.nodes.filter((n) => ["ItemGrid/Card", "ItemGrid/Row"].includes(n.attrs?.GaxiaKit)).length, 48, th); // After Hours: ledger rows (round 2)
  }
  const bars = build(SPECS.bars_column, "candy-night").nodes;
  for (const part of ["Label", "Track", "Fill"]) assert.equal(bars.filter((n) => n.attrs?.GaxiaKit === `Bar/${part}`).length, 4, part);
  assert.deepEqual(bars.find((n) => n.id.endsWith("HPBar.Meter.Fill")).props.Size, [0.2, 0, 1, 0]);
});

test("a 30-item grid builds every card", () => {
  for (const th of THEMES) {
    const out = build(SPECS.grid_over, th);
    assert.deepEqual(out.kit.leftOut, [], th);
    const names = out.nodes.filter((n) => n.attrs?.GaxiaKit === "ItemGrid/Name").map((n) => n.props.Text.toLowerCase());
    assert.deepEqual(names, items(30).map((it) => it.name.toLowerCase()), th);
  }
});

test("one primary button per screen: later primaries turn secondary and are reported", () => {
  const out = build({ use: "Panel", name: "Pick", title: "Pick", content: [{ use: "Button", label: "Yes", style: "primary" }, { use: "Button", label: "Also", style: "primary" }] }, "after-hours");
  const yes = out.nodes.find((n) => n.name === "YesButton"), also = out.nodes.find((n) => n.name === "AlsoButton");
  assert.equal(yes.props.BackgroundColor3, out.theme.color.primary);
  assert.equal(also.props.BackgroundColor3, out.theme.color.secondary);
  assert.deepEqual(out.kit.fixed, ['Pick: "Also" is secondary (one primary button per screen)']);
});

test("an ItemGrid drops columns until every name fits, and says so", () => {
  // Gacha Gold: Candy Night's detail pane can't hold a 20-W name (round 2, step 9; its columns are in uikit-candyshop).
  const out = build({ use: "Panel", name: "Shop", title: "Shop", content: [{ use: "ItemGrid", items: items(6, () => ({ name: "WWWWWWWWWWWWWWWWWWWW" })) }] }, "gacha-gold");
  assert.deepEqual(out.kit.errors, []);
  assert.match(out.kit.fixed[0] ?? "", /^ItemGrid: \d columns? instead of 3, so every name fits$/);
  assert.deepEqual(checkScreenRoot(out.nodes).map((i) => i.code), []);
});

test("errors name the spec path, the problem and the fix", () => {
  const theme = loadTheme("after-hours");
  // A Text after the row keeps it in the body (After Hours moves a last row of Buttons to its footer).
  const row = { use: "Panel", name: "Bar", title: "Toolbar", size: "small", content: [{ use: "Group", content: ["Inventory", "Crafting", "Settings"].map((label) => ({ use: "Button", label })) }, { use: "Text", text: "Pick one" }] };
  let kit = makeKit(theme);
  compilePanel(validate(row, theme).nodes[0], kit);
  assert.equal(kit.errors.length, 1);
  assert.equal(kit.errors[0].at, "spec.content[0].content");
  assert.match(kit.errors[0].problem, /^the row is \d+ px wide and its place has \d+ px$/);
  assert.match(kit.errors[0].fix, /direction.*column/);
  const squeezed = { use: "Panel", name: "Stats", title: "Stats", size: "small", content: [{ use: "Group", direction: "row", content: [
    { use: "Button", label: "Inventory" }, { use: "Button", label: "Settings" }, { use: "Bar", label: "Energy", kind: "energy", value: 0.5 }] }] };
  kit = makeKit(theme);
  compilePanel(validate(squeezed, theme).nodes[0], kit);
  assert.equal(kit.errors[0]?.at, "spec.content[0].content[2]");
  assert.match(kit.errors[0].problem, /^the "Energy" bar needs \d+ px and its place has \d+ px$/);
  const crowded = { use: "Panel", name: "Shop", title: "Shop", size: "small", content: [
    { use: "Text", text: "Welcome" }, { use: "Text", text: "Pick one" }, { use: "Button", label: "Refresh" }, { use: "Button", label: "Sell" },
    { use: "ItemGrid", items: items(4) }] };
  kit = makeKit(theme);
  compilePanel(validate(crowded, theme).nodes[0], kit);
  assert.equal(kit.errors[0]?.at, "spec.content");
  assert.match(kit.errors[0].problem, /leaves the ItemGrid/);
  assert.match(kit.errors[0].fix, /^move spec\.content\[[0-3]\] \((Text|Button)\)( and spec\.content\[[0-3]\] \((Text|Button)\))* to a second Panel; the kit puts it beside this one$/);
});

test("an ItemGrid squeezed below one row of cards: the fix names the fewest items to move (size doesn't help)", () => {
  // A ledger (After Hours since round 2, step 4) needs one row, not a card, so this shop fits it; its own case follows.
  // Candy Night's shop cards have no Buy since round 2, step 9, so a row of them fits too.
  for (const th of THEMES.filter((x) => (loadTheme(x).layout.shop ?? "grid") === "grid")) {
    const theme = loadTheme(th);
    const shop = { use: "Panel", name: "Shop", title: "Shop", content: [
      { use: "Text", text: "Pick your gear" }, { use: "ItemGrid", items: items(4) },
      { use: "Group", content: [{ use: "Button", label: "Buy all", style: "primary" }] }] };
    for (const size of ["medium", "large"]) {
      const kit = makeKit(theme);
      compilePanel(validate({ ...shop, size }, theme).nodes[0], kit);
      assert.deepEqual(kit.errors.map((e) => [e.at, e.fix]), [["spec.content", "move spec.content[2] (Group) to a second Panel; the kit puts it beside this one"]], `${th} ${size}`);
    }
  }
});

// Found in round 2, step 1: an ItemGrid alone in its Panel, with no room, read "move  to another Panel".
test("an ItemGrid alone and without room gets a fix that names a change, never an empty move", async () => {
  const { themeOf } = await import("../lib/uikit/theme.mjs");
  const raw = structuredClone(loadTheme("gacha-gold").raw);
  const fixes = [60, 80].map((design) => {
    raw.text.display = { ...raw.text.display, max: 96, design }; // a tall header leaves the grid less than a row
    const theme = themeOf(raw), kit = makeKit(theme);
    compilePanel(validate({ use: "Panel", name: "Shop", title: "Shop", subtitle: "Coins reset at dawn", content: [{ use: "ItemGrid", items: items(1) }] }, theme).nodes[0], kit);
    return kit.errors.map((e) => e.fix);
  });
  assert.deepEqual(fixes, [['use "size": "full"'], ["remove the subtitle"]]);
});

test("an After Hours ledger squeezed below one row names the fewest items to move", () => {
  const theme = loadTheme("after-hours");
  // Fix round 3, step 7: a shop window may take 0.96 of the screen and fold [ BACK ] into its header, so four texts leave
  // room for a row; six don't.
  const texts = ["Pick your gear", "Coins reset at dawn", "Lift leaves at 00:30", "Keep the lights on", "Mind the gap", "Stay in the light"].map((text) => ({ use: "Text", text }));
  const kit = makeKit(theme);
  compilePanel(validate({ use: "Panel", name: "Shop", title: "Shop", content: [...texts, { use: "ItemGrid", items: items(4) }] }, theme).nodes[0], kit);
  assert.equal(kit.errors.length, 1, JSON.stringify(kit.errors));
  assert.equal(kit.errors[0].at, "spec.content");
  assert.match(kit.errors[0].problem, /^the other content leaves the ItemGrid \d+ px and a row needs \d+ px$/);
  assert.match(kit.errors[0].fix, /move spec\.content\[0\] \(Text\) and spec\.content\[1\] \(Text\) to a second Panel; the kit puts it beside this one$/);
});

test("in a row, a Bar takes what the other items and the gaps leave", () => {
  for (const th of THEMES) {
    const { nodes } = build({ use: "Panel", name: "Stats", title: "Stats", size: "small", content: [{ use: "Group", direction: "row", content: [
      { use: "Button", label: "Buy" }, { use: "Button", label: "Sell" }, { use: "Bar", label: "Energy", kind: "energy", value: 0.5 }] }] }, th);
    const out = layout(nodes, SCREENS[0]);
    const group = nodes.find((n) => n.attrs.GaxiaKit === "Group/Group"), bar = nodes.find((n) => n.attrs.GaxiaKit === "Bar/Bar");
    assert.ok(Math.abs(out.rects.get(bar.id).r - out.rects.get(group.id).r) < 0.01, th);
  }
});

test("a scrolling body's window ends halfway down the last row whose middle fits", () => {
  for (const th of THEMES) {
    for (const row of [(i) => ({ use: "Text", text: `Line ${i}` }), (i) => ({ use: "Button", label: `Go ${i}` })]) {
      const { nodes } = build({ use: "Panel", name: "List", title: "List", content: Array.from({ length: 8 }, (_, i) => row(i + 1)) }, th);
      const out = layout(nodes, SCREENS[0]);
      const body = nodes.find((n) => n.name === "Body");
      const w = out.rects.get(body.id), panel = out.rects.get("List.Screen.Panel");
      const rows = nodes.filter((n) => n.parent === body.id && isGuiObject(n)).map((n) => out.rects.get(n.id));
      const cut = rows.find((r) => r.t < w.b && r.b > w.b);
      assert.ok(cut && Math.abs((cut.t + cut.b) / 2 - w.b) < 0.01, `${th}: the window ends mid-row`);
      // Panels stop at 90% of the screen's height: the room left there can't hold the next row's top half.
      const room = 0.9 * 360 - (panel.b - panel.t);
      const next = rows[rows.indexOf(cut) + 1];
      assert.ok(!next || (next.t + next.b) / 2 - w.b > room, `${th}: the next row's middle would fit`);
    }
  }
});

test("the guards a theme with longer limits would reach: a title too wide for its bar, a button too wide for its place", () => {
  const AH = loadTheme("after-hours");
  const loose = { ...AH, text: { ...AH.text, display: { ...AH.text.display, limit: 60 }, button: { ...AH.text.button, limit: 60 } } };
  const kit = makeKit(loose);
  const spec = { use: "Panel", name: "P", title: "W".repeat(40), size: "small", content: [{ use: "Button", label: "W".repeat(44) }] };
  compilePanel(validate(spec, loose).nodes[0], kit);
  assert.deepEqual(kit.errors.map((e) => e.at), ["spec.content[0].label", "spec.title"]);
  assert.match(kit.errors[0].problem, /is too wide for its place/);
  assert.match(kit.errors[1].problem, /is too wide for the title bar/);
});

test("text reaches its design size on the reference screen (boxes leave room for Studio's whole sizes)", () => {
  for (const th of THEMES) {
    const out = build(SPECS.small_mix, th);
    const d = (role) => Math.floor(out.theme.text[role].design);
    const text = layout(out.nodes, SCREENS[0]).text;
    const size = (suffix) => text.get(out.nodes.find((n) => n.id.endsWith(suffix)).id).size;
    assert.equal(size("HPBar.Label"), d("caption"), th);
    assert.equal(size("Level12RangerLabel"), d("title"), th);
    assert.equal(size("HealButton"), d("button"), th);
    assert.equal(text.get(out.nodes.find((n) => n.attrs?.GaxiaKit === "Panel/Title").id).size, d("display"), th); // in a title bar since round 2, step 8
  }
  const grid = build(SPECS.grid_small, "gacha-gold");
  const text = layout(grid.nodes, SCREENS[0]).text;
  assert.equal(text.get(grid.nodes.find((n) => n.id.endsWith("Pet0.Title")).id).size, 14);
  assert.equal(text.get(grid.nodes.find((n) => n.id.endsWith("Pet0.Tags.Badge")).id).size, 12);
});

test("a medium window takes about half of a 1920x1080 screen's width (round 0: 37% looked lost)", () => {
  const hd = SCREENS.find((s) => s.w === 1920 && s.h === 1080);
  for (const th of THEMES) {
    const { nodes } = build({ use: "Panel", name: "Shop", title: "Shop", size: "medium", content: [{ use: "ItemGrid", items: items(6) }] }, th);
    const r = layout(nodes, hd).rects.get("Shop.Screen.Panel");
    assert.ok((r.r - r.l) / hd.w >= 0.5, `${th}: the window is ${Math.round(r.r - r.l)} px wide`);
  }
});

// Round 2, step 1: text and windows follow each preset's DESIGN.md sizes.
test("an After Hours title is designed at its DESIGN.md size: its box is >= 28 ref px and reaches >= 80 px at 1920x1080", () => {
  const { nodes } = build({ use: "Panel", name: "Shop", title: "Supply", content: [{ use: "Text", text: "Night 3" }] }, "after-hours");
  const id = "Shop.Screen.Panel.Header.Title";
  const h = (s) => { const r = layout(nodes, s).rects.get(id); return r.b - r.t; };
  assert.ok(h(SCREENS[0]) >= 28, `reference: ${h(SCREENS[0])}`);
  const hd = SCREENS.find((s) => s.w === 1920 && s.h === 1080);
  assert.ok(h(hd) >= 80, `1920x1080: ${h(hd)}`);
});

test("an After Hours medium window grows to 3x at 1920x1080 (the same share of the screen as on the phone)", () => {
  const hd = SCREENS.find((s) => s.w === 1920 && s.h === 1080);
  const { nodes } = build({ use: "Panel", name: "Shop", title: "Shop", size: "medium", content: [{ use: "ItemGrid", items: items(6) }] }, "after-hours");
  const w = (s) => { const r = layout(nodes, s).rects.get("Shop.Screen.Panel"); return r.r - r.l; };
  assert.ok(Math.abs(w(hd) / w(SCREENS[0]) - 3) < 1e-3, `${w(hd) / w(SCREENS[0])}x`);
});

// Round 2, step 8 (dev-r1 cause 7): Candy Night menu buttons of uneven widths in three colours, and a title pill
// that left most of its header band empty.
const MENU = { use: "Panel", name: "Pause", title: "Paused", content: [{ use: "Group", direction: "column", content: [
  { use: "Button", label: "Resume", style: "primary" }, { use: "Button", label: "Settings" }, { use: "Button", label: "Quit", style: "danger" }] }] };

test("a column of three Buttons in a Candy Night panel: all three are the same width, equal to the body's width", () => {
  for (const th of ["candy-night", "gacha-gold"]) {
    const { nodes, kit } = build(MENU, th);
    assert.deepEqual(kit.errors, [], th);
    for (const s of SCREENS) {
      const out = layout(nodes, s);
      const body = out.rects.get("Pause.Screen.Panel.Body");
      const ws = ["ResumeButton", "SettingsButton", "QuitButton"].map((name) => { const r = out.rects.get(nodes.find((n) => n.name === name).id); return r.r - r.l; });
      for (const w of ws) assert.ok(Math.abs(w - (body.r - body.l)) < 0.05, `${th} ${s.name}: ${ws.map((x) => x.toFixed(1))} in a ${(body.r - body.l).toFixed(1)} px body`);
    }
    // A Button straight in a Panel's content takes the body's width too.
    const lone = build({ use: "Panel", name: "Daily", title: "Daily", content: [{ use: "Text", text: "Come back tomorrow" }, { use: "Button", label: "OK" }] }, th);
    const out = layout(lone.nodes, SCREENS[0]);
    const ok = out.rects.get(lone.nodes.find((n) => n.name === "OKButton").id), body = out.rects.get("Daily.Screen.Panel.Body");
    assert.ok(Math.abs(ok.r - ok.l - (body.r - body.l)) < 0.05, `${th}: a lone Button is ${ok.r - ok.l} px in a ${body.r - body.l} px body`);
  }
});

test("in a Candy Night panel a secondary and a danger Button are grape with an ink outline; the close stays red; the kit says so in fixed", () => {
  const { nodes, kit, theme } = build(MENU, "candy-night");
  const btn = (name) => nodes.find((n) => n.name === name);
  const stroke = (b) => nodes.find((n) => n.parent === b.id && n.class === "UIStroke" && n.props.ApplyStrokeMode === "Border");
  for (const name of ["SettingsButton", "QuitButton"]) {
    assert.equal(btn(name).props.BackgroundColor3, theme.colors["surface-raised"], name);
    assert.equal(btn(name).props.TextColor3, theme.colors["on-surface"], name);
    assert.equal(stroke(btn(name)).props.Color, theme.colors.outline, name);
    assert.ok(nodes.some((n) => n.parent === btn(name).id && n.class === "UIGradient"), `${name}: the button face and lip`);
  }
  assert.equal(btn("ResumeButton").props.BackgroundColor3, theme.colors.primary);
  assert.equal(nodes.find((n) => n.attrs?.GaxiaKit === "Panel/Close").props.BackgroundColor3, theme.colors.error);
  assert.deepEqual(kit.fixed, ['Pause: "Settings" and "Quit" are plain (in a panel Candy Night draws secondary and danger buttons plain)']);
  // Gacha Gold keeps its colours.
  const gg = build(MENU, "gacha-gold");
  assert.equal(gg.nodes.find((n) => n.name === "QuitButton").props.BackgroundColor3, gg.theme.color.danger);
  assert.deepEqual(gg.kit.fixed, []);
});

test("a Candy Night header band spans the title room: its right edge is one gap from the close button, and the title text is centred on it", () => {
  const { nodes, kit } = build({ use: "Panel", name: "Pause", title: "Paused", content: [{ use: "Text", text: "Game paused" }] }, "candy-night");
  const G = kit.gap("m", kit.skin.strokePx("danger"));
  for (const s of SCREENS) {
    const out = layout(nodes, s);
    const band = out.rects.get("Pause.Screen.Panel.Header.TitleBar.Title"), close = out.rects.get(nodes.find((n) => n.attrs?.GaxiaKit === "Panel/Close").id);
    const header = out.rects.get("Pause.Screen.Panel.Header");
    const k = (header.r - header.l) / (layout(nodes, SCREENS[0]).rects.get("Pause.Screen.Panel.Header").r - layout(nodes, SCREENS[0]).rects.get("Pause.Screen.Panel.Header").l);
    assert.ok(Math.abs(band.l - header.l) < 0.05 && Math.abs(close.l - band.r - G * k) < 0.05, `${s.name}: band ${band.l.toFixed(1)}-${band.r.toFixed(1)}, close at ${close.l.toFixed(1)}`);
    const ink = out.text.get("Pause.Screen.Panel.Header.TitleBar.Title").ink;
    assert.ok(Math.abs((ink.l + ink.r) / 2 - (band.l + band.r) / 2) < 0.05, `${s.name}: the title is off the band's centre`);
  }
});

// Round 2, step 10: a meter shows its level.
test("a Bar in a Panel writes its value as a percent right of its meter", () => {
  for (const th of THEMES) {
    const { nodes } = build(SPECS.bars_column, th);
    const values = nodes.filter((n) => n.attrs?.GaxiaKit === "Bar/Value");
    assert.deepEqual(values.map((n) => n.props.Text), ["20%", "40%", "60%", "80%"], th);
    for (const s of SCREENS) {
      const out = layout(nodes, s);
      const meter = out.rects.get(nodes.find((n) => n.id.endsWith("HPBar.Meter")).id), value = out.rects.get(values[0].id);
      assert.ok(meter.r <= value.l, `${th} ${s.name}: the value sits right of the meter`);
    }
  }
});

// Fix round 3, step 2 (H11; owner ruling 2): a second Panel in one build is a side panel beside the first, never over it.
function buildAll(spec, themeName) {
  const theme = loadTheme(themeName);
  const v = validate(spec, theme);
  assert.deepEqual(v.errors, [], JSON.stringify(v.errors));
  const { roots, kit } = compile(v.nodes, theme);
  return { roots, kit };
}
const windowRect = (root, s) => {
  const w = root.nodes.find((n) => n.attrs.GaxiaKit === "Panel/Panel");
  const out = layout(root.nodes, s);
  return out.drawn.get(w.id) ?? out.rects.get(w.id);
};

// Property loop: two Panels of one build, in every theme (a medium Panel with a Text and a row Group, a small one with two Buttons).
const PAIRS = {
  two_panels: [
    { use: "Panel", name: "Quest", title: "Quests", content: [{ use: "Text", text: "Collect every coin" }, { use: "Group", content: [{ use: "Button", label: "Track", style: "primary" }, { use: "Button", label: "Skip" }] }] },
    { use: "Panel", name: "Tools", title: "Tools", size: "small", close: false, content: [{ use: "Button", label: "Map" }, { use: "Button", label: "Bag" }] },
  ],
  h11_inventory_actions: H11_target1_b2.spec,
};
// Gacha Gold's shop cards are taller: H11's inventory has no room for a row of cards even alone (its own room error).
const NOT_IN = { h11_inventory_actions: ["gacha-gold"] };
for (const th of THEMES) {
  for (const [name, spec] of Object.entries(PAIRS)) {
    if (NOT_IN[name]?.includes(th)) continue;
    test(`${th} ${name}: two Panels sit side by side, left then right, a gap apart, inside the screen, on every screen; no lint issue, no window_overlap`, () => {
      const { roots, kit } = buildAll(spec, th);
      assert.deepEqual(kit.errors, []);
      assert.equal(roots.length, 2);
      for (const r of roots) {
        assert.deepEqual(checkScreenRoot(r.nodes).map((i) => `${i.code} ${i.id} [${i.screens}] ${i.detail}`), [], r.name);
        assert.deepEqual(lintNotes(r.nodes), [], r.name);
      }
      assert.deepEqual(checkScreenRoots(roots), []);
      for (const s of SCREENS) {
        const [a, b] = roots.map((r) => windowRect(r, s));
        const minGap = Math.max(4, (12 * s.h) / 1080);
        assert.ok(b.l - a.r >= minGap, `${s.name}: ${b.l - a.r} px apart`);
        for (const w of [a, b]) assert.ok(w.l >= 0 && w.r <= s.w && w.t >= 0 && w.b <= s.h, `${s.name}: ${JSON.stringify(w)}`);
      }
    });
  }
}

test("a Panel's room error offers a second Panel beside it, never 'another Panel'", async () => {
  // H11 target-1's first build: Studio's live check took one spacing step (near_edge on the pane's glyph), and the
  // room error that followed said "move ... to another Panel"; the model's second window was then drawn over the first.
  const glyph = [{ code: "near_edge", path: "StarterGui.Inventory.Screen.Panel.Body.ItemGridRow.DetailPane.Stage.Glyph", screens: ["phone_small"], detail: "Stage: touches the top edge from inside (3 px)" }];
  const studio = new FakeStudio({ theme: "candy-night", inject: [glyph] });
  const r = await runUikit("build", { spec: H11_target1_b0.spec, theme: "candy-night" }, { send: studio.send, log: () => {} });
  const room = r.issues.filter((i) => /leaves the ItemGrid/.test(i.say));
  assert.equal(room.length, 1, JSON.stringify(r.issues));
  assert.doesNotMatch(room[0].next, /another Panel/);
  assert.equal(room[0].next, "move spec[0].content[2] (Group) to a second Panel; the kit puts it beside this one");
  // Done as told, the same content in two Panels of one build lays out cleanly.
  const [inv] = H11_target1_b0.spec;
  const split = [{ ...inv, content: inv.content.slice(0, 2) }, { use: "Panel", name: "Actions", title: "Actions", size: "small", close: false, content: [inv.content[2]] }];
  const { roots, kit } = buildAll(split, "candy-night");
  assert.deepEqual(kit.errors, []);
  assert.deepEqual(checkScreenRoots(roots), []);
});

// Fix round 3, step 4 (H11; owner ruling 3): a colour the user names wins over the plain-in-panel rule, drawn with a
// button colour already in the theme; when the theme has none for that word, the kit keeps the style and says so.
const sellAll = (color, style = "danger") => ({ use: "Panel", name: "Pets", title: "My Pets", content: [
  { use: "Text", text: "8/50 Pets" },
  { use: "Group", content: [{ use: "Button", label: "Equip Best", style: "primary" }, { use: "Button", label: "Sell All", style, ...(color ? { color } : {}) }] }] });

test("a Button with color red in a Candy panel draws the theme's red fill (#D42F48, the danger fill) and is not turned plain; fixed doesn't call it plain", () => {
  const { nodes, kit, theme } = build(sellAll("red"), "candy-night");
  const b = nodes.find((n) => n.name === "SellAllButton");
  assert.equal(b.props.BackgroundColor3, "#D42F48");
  assert.equal(b.props.BackgroundColor3, theme.colors.error);
  assert.equal(b.props.TextColor3, theme.colors["on-error"]);
  assert.equal(nodes.find((n) => n.name === "EquipBestButton").props.BackgroundColor3, theme.colors.primary);
  assert.ok(!kit.fixed.some((f) => /Sell All.*plain/.test(f)), JSON.stringify(kit.fixed));
  assert.deepEqual(checkScreenRoot(nodes), []);
  // A secondary named red is red too: the colour changes the fill, not the style.
  const sec = build(sellAll("red", "secondary"), "candy-night");
  assert.equal(sec.nodes.find((n) => n.name === "SellAllButton").props.BackgroundColor3, theme.colors.error);
});

test("color blue in Candy Night: drawn by its style, and fixed says the theme has no blue button", () => {
  const { nodes, kit, theme } = build(sellAll("blue"), "candy-night");
  assert.equal(nodes.find((n) => n.name === "SellAllButton").props.BackgroundColor3, theme.colors["surface-raised"]);
  assert.ok(kit.fixed.includes('Candy Night has no blue button; "Sell All" is drawn plain'), JSON.stringify(kit.fixed));
});

test("After Hours: color red on a secondary tape draws the hazard tape (the theme's one red); the style, and one primary per screen, stay", () => {
  const theme = loadTheme("after-hours");
  const { nodes, kit } = build({ use: "Panel", name: "Menu", title: "Menu", content: [
    { use: "Button", label: "Resume", style: "primary" }, { use: "Button", label: "Abort", color: "red" }, { use: "Button", label: "Quit", style: "primary" }] }, "after-hours");
  const fill = (label) => nodes.find((n) => n.class === "TextButton" && n.props.Text.includes(label.toUpperCase())).props.BackgroundColor3;
  assert.equal(fill("Abort"), theme.colors.hazard);
  assert.equal(fill("Resume"), theme.colors.hazard);
  assert.equal(fill("Quit"), theme.colors.paper); // the second primary still turns secondary
  assert.ok(kit.fixed.some((f) => /"Quit" is secondary/.test(f)), JSON.stringify(kit.fixed));
  assert.deepEqual(checkScreenRoot(nodes), []);
});

test("a HUD Button with a named colour is drawn in it too (Gacha Gold gold is its premium fill)", async () => {
  const { compile } = await import("../lib/uikit/compile.mjs");
  const theme = loadTheme("gacha-gold");
  const v = validate([{ use: "Button", label: "Shop", color: "gold", zone: "right" }], theme);
  assert.deepEqual(v.errors, []);
  const { roots } = compile(v.nodes, theme);
  assert.equal(roots[0].nodes.find((n) => n.class === "TextButton").props.BackgroundColor3, theme.colors.gold);
});

// Fix round 3, step 10 (H09 cause 1): YOU DIED ended with a column Group of three Buttons; only a row Group went to the
// footer, so the body scrolled and REVIVE (the primary) was hidden under it.
const clips = (n) => n.class === "ScrollingFrame" || n.props.ClipsDescendants === true;
/** Is node `id` wholly on the screen and inside every window that clips it? */
function wholeOnScreen(nodes, out, s, id) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const r = out.rects.get(id);
  const inside = (a, b) => a.l >= b.l - 0.01 && a.t >= b.t - 0.01 && a.r <= b.r + 0.01 && a.b <= b.b + 0.01;
  if (!inside(r, { l: 0, t: 0, r: s.w, b: s.h })) return false;
  for (let a = byId.get(id).parent; a; a = byId.get(a)?.parent) if (byId.get(a) && clips(byId.get(a)) && !inside(r, out.rects.get(a))) return false;
  return true;
}

test("H09 (after-hours, three ListRows then a column Group of three Buttons): every Button is whole on screen on every screen and the primary REVIVE is the last tape of the last footer row", () => {
  const { nodes, kit } = build(H09_target1_b0.spec[0], "after-hours");
  assert.deepEqual(kit.errors, []);
  const buttons = nodes.filter((n) => n.class === "TextButton");
  assert.equal(buttons.length, 3);
  for (const s of SCREENS) {
    const out = layout(nodes, s);
    for (const b of buttons) assert.ok(wholeOnScreen(nodes, out, s, b.id), `${s.name}: ${b.id} isn't whole on screen`);
  }
  const footers = nodes.filter((n) => n.attrs?.GaxiaKit === "Panel/Footer");
  const last = nodes.filter((n) => n.parent === footers.at(-1)?.id && n.class === "TextButton").sort((a, b) => a.props.LayoutOrder - b.props.LayoutOrder).at(-1);
  assert.match(last?.props.Text ?? "", /REVIVE/);
  assert.deepEqual(checkScreenRoot(nodes).map((i) => `${i.code} ${i.id} [${i.screens}] ${i.detail}`), []);
});

test("candy-night and gacha-gold: a scrolling body of 7 ListRows then a row Group of two Buttons: the Buttons sit under the scrolling body, whole, on every screen", () => {
  for (const th of ["candy-night", "gacha-gold"]) {
    const { nodes, kit } = build(SPECS.cn_rows_then_buttons, th);
    assert.deepEqual(kit.errors, [], th);
    const body = nodes.find((n) => n.attrs?.GaxiaKit === "Panel/Body");
    assert.equal(body.class, "ScrollingFrame", `${th}: the body scrolls`);
    const buttons = nodes.filter((n) => n.class === "TextButton" && n.attrs.GaxiaKit !== "Panel/Close");
    assert.deepEqual(buttons.map((b) => b.props.Text), ["Play Again", "Lobby"], th);
    for (const b of buttons) assert.ok(!b.id.startsWith(`${body.id}.`), `${th}: ${b.id} is in the scrolling body`);
    for (const s of SCREENS) {
      const out = layout(nodes, s);
      for (const b of buttons) {
        assert.ok(wholeOnScreen(nodes, out, s, b.id), `${th} ${s.name}: ${b.id} isn't whole on screen`);
        assert.ok(out.rects.get(b.id).t >= out.rects.get(body.id).b, `${th} ${s.name}: ${b.id} isn't under the body`);
      }
    }
  }
});

test("a Button in the middle of a scrolling body that falls under the window is a spec error naming it, with next 'move it to the end of the content'", () => {
  for (const th of THEMES) {
    const rows = (k, from) => Array.from({ length: k }, (_, i) => ({ use: "ListRow", title: `Quest ${from + i}`, value: "0/5" }));
    const { kit } = build({ use: "Panel", name: "Quests", title: "Quests", content: [...rows(6, 1), { use: "Button", label: "Claim all" }, ...rows(1, 7)] }, th);
    assert.deepEqual(kit.errors.map((e) => [e.at, e.fix]), [["spec.content[6]", "move it to the end of the content"]], th);
    assert.match(kit.errors[0].problem, /"Claim all"/, th);
  }
});
