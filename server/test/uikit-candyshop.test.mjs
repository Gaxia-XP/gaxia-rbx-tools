// Round 2, step 9 (dev-r1 cause 1c): the Candy Night shop is the preset's shop modal (candy-night DESIGN.md, Layout
// "Shop modal", "Content row", "Grid", Components "Shop anatomy"): a grid of cards (icon stage, name, gold price pill;
// no per-card Buy) beside a static detail pane that holds the screen's one lime Buy, carrying the selected item's price.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compilePanel } from "../lib/uikit/components/panel.mjs";
import { makeKit } from "../lib/uikit/components/kit.mjs";
import { loadTheme } from "../lib/uikit/theme.mjs";
import { validate } from "../lib/uikit/validate.mjs";
import { checkScreenRoot, SCREENS, SPACING } from "../lib/uikit/verify.mjs";
import { layout } from "../lib/uikit/layout.mjs";
import { lintNotes } from "./uikit-helpers.mjs";
import { H11_target1_b0 } from "./uikit-heldout-specs.mjs";

const CN = "candy-night";
function build(spec, th = CN) {
  const theme = loadTheme(th);
  const v = validate(spec, theme);
  assert.deepEqual(v.errors, [], JSON.stringify(v.errors));
  const kit = makeKit(theme);
  const out = compilePanel(v.nodes[0], kit);
  assert.deepEqual(kit.errors, [], JSON.stringify(kit.errors));
  return { ...out, kit, theme };
}
const tagged = (nodes, tag) => nodes.filter((n) => n.attrs?.GaxiaKit === tag);
const deepUnder = (nodes, parent) => nodes.filter((n) => n.id.startsWith(`${parent.id}.`));
const HD = SCREENS.find((s) => s.w === 1920 && s.h === 1080);
const minGapOf = (s) => Math.max(SPACING.floor, (SPACING.gap * s.h) / 1080);

const GOODS = [
  { name: "Lantern", price: 40, currency: "Coins" },
  { name: "Rope", price: 15, currency: "Coins", rarity: "rare" },
  { name: "Fire Torch", price: 120, currency: "Gems", rarity: "epic" },
  { name: "Med Kit", price: 60, currency: "Coins" },
  { name: "Compass", price: 75, currency: "Coins", rarity: "legendary" },
  { name: "Old Key", price: 10, currency: "Coins" },
];
const shopOf = (items, { grid = {}, ...extra } = {}) => ({ use: "Panel", name: "Shop", title: "Supply Shop", ...extra, content: [{ use: "ItemGrid", items, ...grid }] });

test("a Candy Night shop has exactly one Buy button, in the detail pane, primary, carrying the selected item's price", () => {
  const { nodes, theme } = build(shopOf(GOODS));
  const buttons = nodes.filter((n) => n.class === "TextButton" && n.attrs?.GaxiaKit !== "Panel/Close");
  assert.deepEqual(buttons.map((b) => b.attrs.GaxiaKit), ["Shop/Buy"]);
  const [pane] = tagged(nodes, "Shop/Pane");
  assert.ok(buttons[0].id.startsWith(`${pane.id}.`), "the Buy sits in the pane");
  assert.equal(buttons[0].props.BackgroundColor3, theme.color.primary);
  assert.equal(buttons[0].props.Text, "Buy 40 Coins");
});

test("no card holds a button; every item's name is a card text (so every item is on screen)", () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ ...GOODS[i % 6], name: `${GOODS[i % 6].name} ${i + 1}` }));
  const { nodes } = build(shopOf(items));
  const cards = tagged(nodes, "ItemGrid/Card");
  assert.equal(cards.length, 12);
  for (const c of cards) assert.deepEqual(deepUnder(nodes, c).filter((n) => n.class === "TextButton").map((n) => n.id), [], c.name);
  const names = cards.map((c) => deepUnder(nodes, c).find((n) => n.attrs?.GaxiaKit === "ItemGrid/Name").props.Text);
  assert.deepEqual(names, items.map((it) => it.name));
  for (const c of cards.filter((_, i) => items[i].price !== undefined)) {
    const price = deepUnder(nodes, c).find((n) => n.attrs?.GaxiaKit === "ItemGrid/Price");
    assert.ok(price, `${c.name}: a price pill`);
  }
});

test("the detail pane sits right of the grid with at least the minimum gap on every screen, and both lie inside the panel's padding", () => {
  const { nodes } = build(shopOf(GOODS));
  const [grid] = tagged(nodes, "ItemGrid/ItemGrid"), [pane] = tagged(nodes, "Shop/Pane");
  for (const s of SCREENS) {
    const out = layout(nodes, s);
    const g = out.rects.get(grid.id), p = out.rects.get(pane.id), body = out.rects.get("Shop.Screen.Panel.Body");
    assert.ok(p.l - g.r >= minGapOf(s) - 1e-6, `${s.name}: ${(p.l - g.r).toFixed(1)} px between the grid and the pane`);
    for (const [what, r] of [["grid", g], ["pane", p]]) {
      assert.ok(r.l >= body.l - 1e-6 && r.r <= body.r + 1e-6 && r.t >= body.t - 1e-6 && r.b <= body.b + 1e-6, `${s.name}: the ${what} leaves the panel's padding`);
    }
    assert.ok(Math.abs(p.r - body.r) < 0.05, `${s.name}: the pane is anchored right`);
  }
});

test("selected: 3 draws the third card with the white ring and fills the pane with the third item; default is the first", () => {
  for (const [sel, want] of [[undefined, 0], [3, 2]]) {
    const { nodes, theme } = build(shopOf(GOODS, sel ? { grid: { selected: sel } } : {}));
    const cards = tagged(nodes, "ItemGrid/Card");
    const ring = (c) => nodes.find((n) => n.parent === c.id && n.class === "UIStroke");
    cards.forEach((c, i) => {
      if (i === want) assert.deepEqual([ring(c)?.props.BorderStrokePosition, ring(c)?.props.Color], ["Inner", theme.color.text], c.name);
      else assert.notEqual(ring(c)?.props.Color, theme.color.text, c.name);
    });
    const [name] = tagged(nodes, "Shop/Name");
    assert.equal(name.props.Text, GOODS[want].name);
    assert.equal(tagged(nodes, "Shop/Buy")[0].props.Text, `Buy ${GOODS[want].price} ${GOODS[want].currency}`);
  }
  // selected must name one of the items.
  const t = loadTheme(CN);
  const errors = validate(shopOf(GOODS, { grid: { selected: 9 } }), t).errors.map((e) => [e.at, e.problem]);
  assert.deepEqual(errors, [["spec.content[0].selected", "selected 9 is not one of the 6 items"]]);
});

test("a selected item with a rarity shows a rarity caption in its colour; without one, no caption", () => {
  const epic = build(shopOf(GOODS, { grid: { selected: 3 } }));
  const [cap] = tagged(epic.nodes, "Shop/Rarity");
  assert.deepEqual([cap?.props.Text, cap?.props.TextColor3], ["Epic", epic.theme.color.rarityEpic]);
  const plain = build(shopOf(GOODS));
  assert.deepEqual(tagged(plain.nodes, "Shop/Rarity"), []);
});

test("a Buy label too long for the pane falls back to the plain label with a gold price pill above it", () => {
  const rich = [{ name: "Crown", price: 1250000, currency: "Diamonds" }, ...GOODS];
  const { nodes, theme } = build(shopOf(rich));
  const [buy] = tagged(nodes, "Shop/Buy"), [pill] = tagged(nodes, "Shop/Price");
  assert.equal(buy.props.Text, "Buy");
  assert.ok(pill, "a price pill");
  assert.deepEqual([pill.props.Text, pill.props.TextColor3, pill.props.BackgroundColor3], ["1,250,000 Diamonds", theme.color.chipText, theme.color.raised]);
  for (const s of SCREENS) {
    const out = layout(nodes, s);
    assert.ok(out.rects.get(pill.id).b <= out.rects.get(buy.id).t, `${s.name}: the pill sits above the Buy`);
  }
  assert.deepEqual(checkScreenRoot(nodes).map((i) => `${i.code} ${i.id} [${i.screens}] ${i.detail}`), []);
});

test("a primary Button elsewhere in a Candy shop turns secondary and is reported (the pane's Buy is the one primary)", () => {
  const { nodes, kit, theme } = build({ use: "Panel", name: "Shop", title: "Shop", size: "large", content: [
    { use: "ItemGrid", items: GOODS }, { use: "Button", label: "Restock", style: "primary" }] });
  const restock = nodes.find((n) => n.name === "RestockButton");
  assert.notEqual(restock.props.BackgroundColor3, theme.color.primary);
  assert.ok(kit.fixed.includes('Shop: "Restock" is secondary (one primary button per screen)'), JSON.stringify(kit.fixed));
  assert.equal(nodes.filter((n) => n.class === "TextButton" && n.props.BackgroundColor3 === theme.color.primary).length, 1);
});

test("Candy tabs are equal width; the selected tab is gold, the others grape", () => {
  const { nodes, theme } = build({ use: "Panel", name: "Shop", title: "Shop", content: [
    { use: "Tabs", tabs: ["Eggs", "Boosts", "Gamepasses"], selected: 2 }, { use: "ItemGrid", items: GOODS }] });
  const tabs = tagged(nodes, "Tabs/Tab");
  assert.deepEqual(tabs.map((t) => t.props.BackgroundColor3), [theme.color.plain, theme.color.secondary, theme.color.plain]);
  assert.deepEqual(tabs.map((t) => t.props.TextColor3), [theme.color.textDim, theme.color.onSecondary, theme.color.textDim]);
  for (const s of SCREENS) {
    const ws = tabs.map((t) => { const r = layout(nodes, s).rects.get(t.id); return r.r - r.l; });
    assert.ok(Math.max(...ws) - Math.min(...ws) < 0.05, `${s.name}: ${ws.map((w) => w.toFixed(1))}`);
  }
  assert.deepEqual(checkScreenRoot(nodes).map((i) => `${i.code} ${i.id} [${i.screens}] ${i.detail}`), []);
});

test("28 items: at 1920x1080 the grid shows at least 2 whole rows of at least 3 columns, and every check passes on all seven screens", () => {
  const names = ["Fire", "Ice", "Storm", "Leaf", "Gold", "Moon", "Sun", "Lava", "Frost", "Toxic", "Shadow", "Candy", "Pearl", "Ocean"];
  const items = Array.from({ length: 28 }, (_, i) => ({ name: `${names[i % 14]} ${i >= 14 ? "Gem" : "Orb"}`, price: 25 * (i + 1), currency: "Gems", ...(i % 5 ? {} : { rarity: "rare" }) }));
  const { nodes } = build(shopOf(items));
  const out = layout(nodes, HD);
  const [grid] = tagged(nodes, "ItemGrid/ItemGrid");
  const g = out.rects.get(grid.id);
  const whole = tagged(nodes, "ItemGrid/Card").map((c) => out.rects.get(c.id)).filter((r) => r.t >= g.t - 0.01 && r.b <= g.b + 0.01);
  const rows = new Set(whole.map((r) => r.t.toFixed(1))).size, cols = new Set(whole.map((r) => r.l.toFixed(1))).size;
  assert.ok(rows >= 2 && cols >= 3, `${rows} whole rows x ${cols} columns`);
  assert.deepEqual(checkScreenRoot(nodes).map((i) => `${i.code} ${i.id} [${i.screens}] ${i.detail}`), []);
  assert.deepEqual(lintNotes(nodes), []);
});

test("Gacha Gold keeps its cards with a Buy each (no detail pane)", () => {
  const { nodes } = build(shopOf(GOODS), "gacha-gold");
  assert.deepEqual(tagged(nodes, "Shop/Pane"), []);
  assert.equal(tagged(nodes, "ItemGrid/Buy").length, 6);
});

// Fix round 3, step 3 (H11; owner ruling 1): ItemGrid `each` puts a Button on every card (an inventory: Sell on each
// pet), and a card with a state keeps its price beside the state chip.
const PETS = H11_target1_b0.spec[0].content[1].items; // 8 pets, the first 3 equipped, Koala SHINY
const sellShop = (extra = {}) => shopOf(PETS, { grid: { buy: "Sell", each: true }, title: "My Pets", ...extra });

test("with each: true a Candy shop has no detail pane, the grid takes the content width, and every card holds a Button labelled with `buy` (Sell), an EQUIPPED card too", () => {
  const { nodes } = build(sellShop());
  assert.deepEqual(tagged(nodes, "Shop/Pane"), []);
  const grid = tagged(nodes, "ItemGrid/ItemGrid")[0], row = tagged(nodes, "Shop/Row")[0];
  assert.equal(grid.props.Size[0], 1);
  const cards = tagged(nodes, "ItemGrid/Card");
  assert.equal(cards.length, 8);
  for (const c of cards) {
    const sells = deepUnder(nodes, c).filter((n) => n.class === "TextButton");
    assert.deepEqual(sells.map((b) => [b.name, b.props.Text]), [["Sell", "Sell"]], c.name);
  }
  assert.equal(nodes.filter((n) => n.class === "TextButton" && n.props.Text === "Sell").length, 8);
  assert.deepEqual(tagged(nodes, "ItemGrid/Name").map((n) => n.props.Text), PETS.map((p) => p.name));
  assert.ok(row);
  const out = layout(nodes, HD);
  for (const b of nodes.filter((n) => n.class === "TextButton")) {
    const r = out.rects.get(b.id);
    assert.ok(r.r - r.l >= 44 && r.b - r.t >= 44, b.id);
  }
});

test("a card with a state shows its price chip beside the state chip, in pane mode and in each mode", () => {
  for (const each of [false, true]) {
    const { nodes } = build(shopOf(PETS, { grid: { buy: "Sell", each } }));
    const puppy = tagged(nodes, "ItemGrid/Card").find((c) => c.name === "Puppy");
    const tags = deepUnder(nodes, puppy).filter((n) => n.parent === `${puppy.id}.Tags` && n.class === "TextLabel");
    assert.deepEqual(tags.map((n) => n.props.Text), ["50 Coins", "EQUIPPED"], `each ${each}`);
    const koala = tagged(nodes, "ItemGrid/Card").find((c) => c.name === "Koala");
    assert.deepEqual(deepUnder(nodes, koala).filter((n) => n.parent === `${koala.id}.Tags` && n.class === "TextLabel").map((n) => n.props.Text), ["500 Coins", "SHINY"], `each ${each}`);
  }
});

test("with each: true no Button is primary on a card; a primary elsewhere in the Panel stays primary", () => {
  const theme = loadTheme(CN);
  const spec = { ...sellShop(), content: [...sellShop().content, { use: "Group", content: [{ use: "Button", label: "Equip Best", style: "primary" }] }] };
  const { nodes, kit } = build(spec);
  const primaries = nodes.filter((n) => n.class === "TextButton" && n.props.BackgroundColor3 === theme.color.primary);
  assert.deepEqual(primaries.map((n) => n.props.Text), ["Equip Best"]);
  assert.ok(!kit.fixed.some((f) => /Equip Best.*secondary/.test(f)), JSON.stringify(kit.fixed));
  assert.ok(!kit.fixed.some((f) => /detail pane/.test(f)), JSON.stringify(kit.fixed));
});

test("each is ignored by After Hours (its ledger has a tape per row) and Gacha Gold (a Buy per card already); the reply doesn't mention it", () => {
  for (const th of ["after-hours", "gacha-gold"]) {
    const theme = loadTheme(th);
    const plain = validate(shopOf(PETS, { grid: { buy: "Sell" }, title: "My Pets" }), theme), each = validate(sellShop(), theme);
    const a = makeKit(theme), b = makeKit(theme);
    const x = compilePanel(plain.nodes[0], a), y = compilePanel(each.nodes[0], b);
    const strip = (nodes) => nodes.slice(1).map((n) => [n.id, n.props]);
    assert.deepEqual(strip(y.nodes), strip(x.nodes), th);
    assert.deepEqual(b.fixed, a.fixed, th);
    assert.ok(!b.fixed.some((f) => /each/.test(f)), th);
  }
});
