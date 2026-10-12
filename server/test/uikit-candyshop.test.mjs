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
import { textWidth } from "../lib/uikit/metrics.mjs";
import { lintNotes } from "./uikit-helpers.mjs";
import { H03_target1_b0, H11_target1_b0 } from "./uikit-heldout-specs.mjs";
import { Shop } from "../lib/uikit/components/shop.mjs";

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

// Fix round 3, step 8 (H03, held-out): 30 pets showed in 1 column, 2 cards at a time. At 3 columns three names didn't fit
// one line even at their smallest size; at 2 columns the price and LIMITED pills didn't share a line at their design
// size. Tags now try their smallest size, then two lines; names two lines; and the grid takes the column count that
// shows the most whole cards.
const cardsIn = (nodes, s) => {
  const out = layout(nodes, s);
  const [grid] = tagged(nodes, "ItemGrid/ItemGrid");
  const w = out.rects.get(grid.id);
  return { out, w, cards: tagged(nodes, "ItemGrid/Card").map((c) => ({ c, r: out.rects.get(c.id) })) };
};

test("H03 (30 pets, 4 LIMITED, candy-night): at least 2 columns (today 1), at least 4 whole cards at scroll 0, and every shown card whole on every screen", () => {
  const { nodes, kit } = build(H03_target1_b0.spec[0]);
  assert.ok([...kit.grids.values()][0].cols >= 2, JSON.stringify([...kit.grids.values()]));
  for (const s of SCREENS) {
    const { w, cards } = cardsIn(nodes, s);
    const whole = cards.filter(({ r }) => r.t >= w.t - 1e-6 && r.b <= w.b + 1e-6);
    assert.ok(whole.length >= 4, `${s.name}: ${whole.length} whole cards`);
    // A card at its grid's size cap may be cut: on a big screen the part row is the scroll cue (12b, 12c).
    const capped = (r) => r.r - r.l >= (cellCap(nodes)?.[0] ?? Infinity) - 0.5;
    for (const { c, r } of cards) assert.ok(r.b <= w.b + 1e-6 || r.t >= w.b - 1e-6 || capped(r), `${s.name}: ${c.name} is cut by the window`);
  }
  assert.deepEqual(checkScreenRoot(nodes).map((i) => `${i.code} ${i.id} [${i.screens}] ${i.detail}`), []);
  assert.deepEqual(lintNotes(nodes), []);
});

// Studio measures "LIMITED" in BuilderSansBold at 11 px as 37 px against the metric table's 33.9 (2026-10-12); with 6 px of
// padding a side the phone chip held 36 px, Studio called it text_overflow and the live repair dropped H03 to 1 column.
test("H03: every tag chip leaves its text the 4 px Studio adds to the metric table, on every screen", () => {
  const { nodes } = build(H03_target1_b0.spec[0]);
  const chips = nodes.filter((n) => ["ItemGrid/Price", "ItemGrid/Badge"].includes(n.attrs?.GaxiaKit));
  assert.ok(chips.length > 0);
  for (const s of SCREENS) {
    const out = layout(nodes, s);
    for (const c of chips) {
      const r = out.rects.get(c.id), t = out.text.get(c.id);
      const pad = nodes.find((m) => m.parent === c.id && m.class === "UIPadding").props;
      const inner = (r.r - r.l) * (1 - pad.PaddingLeft[0] - pad.PaddingRight[0]);
      const need = textWidth(c.props.Text, c.props.Font, t.size) + 4;
      assert.ok(inner >= need, `${s.name}: ${c.id} holds ${inner.toFixed(1)} px, "${c.props.Text}" needs ${need.toFixed(1)}`);
    }
  }
});

const LIMITED = { price: 1000, currency: "Gems", badge: "LIMITED" };
const chipsOf = (nodes, card) => deepUnder(nodes, card).filter((n) => ["ItemGrid/Price", "ItemGrid/Badge"].includes(n.attrs?.GaxiaKit));

test("a price and badge that don't share a line at the design size share it at the chips' min size before a column goes", () => {
  // An inventory (no pane) at 3 columns: "1,000 Gems" and LIMITED are 151 px wide at their design size, 132 at their smallest.
  const items = ["Lantern", "Rope", "Fuse", "Battery", "Med Kit", "Compass"].map((name) => ({ name, ...LIMITED }));
  const { nodes, kit, theme } = build(shopOf(items, { grid: { buy: "Sell", each: true } }));
  assert.equal([...kit.grids.values()][0].cols, 3);
  const out = layout(nodes, SCREENS[0]);
  for (const card of tagged(nodes, "ItemGrid/Card")) {
    const chips = chipsOf(nodes, card);
    assert.equal(chips.length, 2);
    for (const ch of chips) {
      const role = ch.attrs.GaxiaKit === "ItemGrid/Price" ? "number" : "caption";
      const min = theme.text[role].min;
      assert.equal(nodes.find((n) => n.parent === ch.id && n.class === "UITextSizeConstraint").props.MinTextSize, min);
      // The pill is sized for its text at the smallest size, and the text shows at that size on the reference screen.
      const r = out.rects.get(ch.id);
      assert.ok(Math.abs(r.r - r.l - (kit.width(role, ch.props.Text, min) + 12)) < 0.05, `${ch.id}: ${r.r - r.l} px`);
      assert.equal(out.text.get(ch.id).size, min, ch.id);
    }
    const [a, b] = chips.map((ch) => out.rects.get(ch.id));
    assert.ok(Math.abs(a.t - b.t) < 1e-6, `${card.name}: one line`);
  }
  assert.deepEqual(checkScreenRoot(nodes).map((i) => `${i.code} ${i.id} [${i.screens}] ${i.detail}`), []);
});

test("tags that don't share a line even at min go on two lines in every card of the grid (cards keep one height)", () => {
  // Three items: one row at 3 columns, two at 2, so both show all three and the tie takes 3 columns.
  const items = [{ name: "Lantern", ...LIMITED }, { name: "Rope", price: 5, currency: "Coins" }, { name: "Fuse", ...LIMITED }];
  const { nodes, kit } = build(shopOf(items));
  assert.equal([...kit.grids.values()][0].cols, 3);
  for (const s of SCREENS) {
    const out = layout(nodes, s);
    const cards = tagged(nodes, "ItemGrid/Card");
    const tags = cards.map((c) => out.rects.get(deepUnder(nodes, c).find((n) => n.attrs?.GaxiaKit === "ItemGrid/Tags").id));
    assert.ok(tags.every((t) => Math.abs(t.b - t.t - (tags[0].b - tags[0].t)) < 1e-6), `${s.name}: one tags height`);
    // The badge over the price, the chips at the bottom: the price pills line up across the row.
    for (const c of [cards[0], cards[2]]) {
      const [p, b] = chipsOf(nodes, c).map((ch) => out.rects.get(ch.id));
      assert.ok(p.t >= b.b - 1e-6, `${s.name}: ${c.name}: the price under the badge`);
    }
    const [p] = chipsOf(nodes, cards[1]).map((ch) => out.rects.get(ch.id));
    const [p0] = chipsOf(nodes, cards[0]).map((ch) => out.rects.get(ch.id));
    assert.ok(Math.abs(p.t - p0.t) < 1e-6, `${s.name}: the price pills line up across the row`);
  }
  assert.deepEqual(checkScreenRoot(nodes).map((i) => `${i.code} ${i.id} [${i.screens}] ${i.detail}`), []);
});

test("a name that doesn't fit one line at its min size wraps to two lines (TextWrapped), every card gets the two-line box, and the layout predicts no text_overflow", () => {
  const items = [{ name: "Gummy Bear King", price: 75, currency: "Gems" }, { name: "Puppy", price: 50, currency: "Coins" }, { name: "Kitty", price: 50, currency: "Coins" }];
  const { nodes, kit } = build(shopOf(items));
  assert.equal([...kit.grids.values()][0].cols, 3);
  const titles = tagged(nodes, "ItemGrid/Name");
  const gummy = titles.find((n) => n.props.Text === "Gummy Bear King");
  assert.equal(gummy.props.TextWrapped, true);
  for (const s of SCREENS) {
    const out = layout(nodes, s);
    const t = out.text.get(gummy.id);
    assert.ok(t.size !== null && t.ink.b - t.ink.t > 1.5 * t.size, `${s.name}: "Gummy Bear King" on two lines (${t.size} px)`);
    // Every card keeps the two-line name room: the tags start at one height in each.
    const tops = tagged(nodes, "ItemGrid/Tags").map((n) => out.rects.get(n.id).t);
    assert.ok(tops.every((x) => Math.abs(x - tops[0]) < 1e-6), `${s.name}: tags at ${tops}`);
  }
  assert.deepEqual(checkScreenRoot(nodes).map((i) => `${i.code} ${i.id} [${i.screens}] ${i.detail}`), []);
});

test("the grid takes the column count that shows the most whole cards in its room (a tie takes more columns)", () => {
  const theme = loadTheme(CN);
  const n = validate(H03_target1_b0.spec, theme).nodes[0].content[0];
  for (const room of [120, 160, 200, 240, 300]) {
    const at = (cap) => {
      const kit = makeKit(theme, cap ? { cols: { [n.at]: cap } } : {});
      const f = Shop.measure(n, kit, 440).fit(room);
      return { cols: f.cols, shown: Math.min(f.items.length, f.shown * f.cols) };
    };
    const best = at(null), all = [at(1), at(2), at(3)];
    assert.ok(all.every((x) => best.shown >= x.shown), `room ${room}: ${JSON.stringify([best, all])}`);
    assert.ok(all.every((x) => x.shown < best.shown || x.cols <= best.cols), `room ${room}: a tie takes more columns: ${JSON.stringify([best, all])}`);
  }
});

// Fix round 3, step 12b (owner ruling 2026-10-09, "big screens show more"): the kit designs at 640x360 and grew everything
// with the screen, so 1920x1080 showed the phone's few cards (H03 4 of 30, H11 3 of 8; the baseline shows ~12). Cards now
// stop growing before the window does (a UISizeConstraint on the grid's cells, which Roblox lays out natively), so big
// screens get more columns and rows; screens narrower than 1024 are drawn as before. A card never stops under GROW times
// its 640x360 size: the kit works its gaps and text minimums out at GROW, so a smaller card would break the 12 px gaps at
// 1080p. That floor leaves H03 at its 4: at 1.46x it got a third column (9 whole cards at 1920x1080), but its titles sat
// 10 px from their tags.
import { H03_target2_b1, H11_target2_b0 } from "./uikit-heldout-specs.mjs";
import { checkScrollWindows } from "../lib/uikit/verify.mjs";
import { GROW } from "../lib/uikit/scale.mjs";

const PHONE = SCREENS.find((s) => s.name === "phone_small");
const wholeIn = (nodes, s) => {
  const { w, cards } = cardsIn(nodes, s);
  return cards.filter(({ r }) => r.t >= w.t - 0.5 && r.b <= w.b + 0.5 && r.l >= w.l - 0.5 && r.r <= w.r + 0.5).length;
};
const cellCap = (nodes) => {
  const grid = nodes.find((n) => n.class === "UIGridLayout");
  return nodes.find((n) => n.parent === grid.id && n.class === "UISizeConstraint")?.props.MaxSize ?? null;
};
const rootsOf = (spec, th) => {
  const theme = loadTheme(th);
  const v = validate(spec, theme);
  assert.deepEqual(v.errors, []);
  const kit = makeKit(theme);
  const out = compilePanel(v.nodes[0], kit);
  assert.deepEqual(kit.errors, []);
  return [{ kind: "screen", container: "StarterGui", path: `StarterGui.${out.root}`, nodes: out.nodes }];
};
const thirty = Array.from({ length: 30 }, (_, i) => ({ name: `Item ${i + 1}`, price: (i + 1) * 10, currency: "Coins" }));

test("H03 (30 pets, candy-night): 640x360 keeps its 4 whole cards and no screen shows fewer (12c: the window grows for a third column at GROW, so the cards are capped)", () => {
  for (const spec of [H03_target1_b0.spec[0], H03_target2_b1.spec[0]]) {
    const { nodes } = build(spec);
    const n = Object.fromEntries(SCREENS.map((s) => [s.name, wholeIn(nodes, s)]));
    assert.equal(n.phone_small, 4, JSON.stringify(n));
    for (const s of SCREENS) assert.ok(n[s.name] >= n.phone_small, `${s.name}: ${JSON.stringify(n)}`);
    assert.ok(cellCap(nodes));
  }
});

test("H11 (8 pets with a Sell on each card): 640x360 keeps its 3; 1920x1080 shows 5 whole cards (12b's fourth column, 12c's fifth)", () => {
  for (const x of [H11_target1_b0, H11_target2_b0]) {
    const { nodes } = build(x.spec[0]);
    const n = Object.fromEntries(SCREENS.map((s) => [s.name, wholeIn(nodes, s)]));
    assert.deepEqual([n.phone_small, n.desktop_hd], [3, 5], JSON.stringify(n));
    for (const s of SCREENS) assert.ok(n[s.name] >= n.phone_small, `${s.name}: ${JSON.stringify(n)}`);
  }
});

test("cards stop growing before the window: an H11 card is drawn as before under 1024 px, at least GROW times its 640x360 size on bigger screens, and under the window's growth times it at 1920x1080", () => {
  const { nodes, theme } = build(H11_target1_b0.spec[0]);
  const [first] = tagged(nodes, "ItemGrid/Card");
  const size = (s) => { const r = layout(nodes, s).rects.get(first.id); return r.r - r.l; };
  const win = (s) => { const r = layout(nodes, s).rects.get("Inventory.Screen.Panel"); return r.r - r.l; };
  const w0 = size(PHONE), p0 = win(PHONE);
  for (const s of SCREENS) {
    const g = win(s) / p0; // the window's growth on this screen
    if (s.w < 1024) assert.ok(Math.abs(size(s) - w0 * g) < 0.05, `${s.name}: the card is ${size(s)} px, the picture ${w0 * g}`);
    else assert.ok(size(s) >= Math.min(w0 * g, w0 * GROW) - 0.05 && size(s) <= w0 * g + 0.05, `${s.name}: the card is ${size(s)} px; ${w0} at 640x360, the window grew ${g}x`);
  }
  const hd = SCREENS.find((s) => s.name === "desktop_hd");
  assert.ok(win(hd) / p0 > theme.layout.windowGrow - 0.01);
  assert.ok(size(hd) < (w0 * win(hd)) / p0 - 1);
});

test("a capped card is never under GROW times its 640x360 size (the kit's gaps and text minimums hold at 1080p)", () => {
  const cases = [[H11_target1_b0.spec[0], CN], [shopOf(thirty), CN], [shopOf(thirty), "gacha-gold"], [shopOf(thirty, { size: "large" }), "gacha-gold"]];
  for (const [spec, th] of cases) {
    const { nodes } = build(spec, th);
    const cap = cellCap(nodes);
    assert.ok(cap, `${th} ${spec.name}: capped`);
    const [first] = tagged(nodes, "ItemGrid/Card");
    const r = layout(nodes, PHONE).rects.get(first.id);
    assert.ok(cap[0] >= GROW * (r.r - r.l) - 0.01 && cap[1] >= GROW * (r.b - r.t) - 0.01, `${th}: ${cap} for a ${r.r - r.l}x${r.b - r.t} card`);
  }
});

test("a big screen's part row is the scroll cue of cards that stopped growing: no lint issue, no lint note, no scroll finding, on H03 and H11", () => {
  for (const spec of [H03_target1_b0.spec[0], H03_target2_b1.spec[0], H11_target1_b0.spec[0]]) {
    const roots = rootsOf(spec, CN);
    assert.deepEqual(checkScreenRoot(roots[0].nodes).map((i) => `${i.code} ${i.id} [${i.screens}] ${i.detail}`), []);
    assert.deepEqual(lintNotes(roots[0].nodes), []);
    assert.deepEqual(checkScrollWindows(roots).map((i) => `${i.code} ${i.path} [${i.screens}]`), []);
  }
});

test("a shop whose items all show at 1920x1080 is built as before: its cards have no size cap", () => {
  assert.equal(cellCap(build(shopOf(GOODS)).nodes), null);
  assert.equal(cellCap(build(shopOf(GOODS.slice(0, 3)), "gacha-gold").nodes), null);
});

test("a window whose items would all show above room to spare once capped keeps cards that grow (it would sit lopsided)", () => {
  // Gacha Gold, large, 4 items held to 3 columns (a text repair): capped cards would put all 4 in one row at 1920x1080
  // with about 160 px under it (the index test's build hit lopsided there).
  const theme = loadTheme("gacha-gold");
  const items = [{ name: "Iron Sword", price: 120, currency: "Coins" }, { name: "Shield", price: 80, currency: "Coins" }, { name: "Bow", price: 95, currency: "Coins" }, { name: "Potion", price: 15, currency: "Coins" }];
  const v = validate({ use: "Panel", name: "Shop", title: "Armory", size: "large", content: [{ use: "ItemGrid", items }] }, theme);
  const kit = makeKit(theme, { cols: { [v.nodes[0].content[0].at]: 3 } });
  const out = compilePanel(v.nodes[0], kit);
  assert.deepEqual(kit.errors, []);
  assert.equal(cellCap(out.nodes), null);
  assert.deepEqual(checkScreenRoot(out.nodes).filter((i) => i.code === "lopsided").map((i) => `${i.id} [${i.screens}] ${i.detail}`), []);
});

test("Gacha Gold: a 30-item shop window shows more whole cards at 1920x1080 than at 640x360, and as many as before at 640x360", () => {
  for (const size of ["medium", "large"]) {
    const roots = rootsOf({ use: "Panel", name: "Shop", title: "Armory", size, content: [{ use: "ItemGrid", items: thirty }] }, "gacha-gold");
    const nodes = roots[0].nodes;
    const n = Object.fromEntries(SCREENS.map((s) => [s.name, wholeIn(nodes, s)]));
    assert.equal(n.phone_small, size === "medium" ? 3 : 5, JSON.stringify(n));
    assert.ok(n.desktop_hd > n.phone_small, `${size}: ${JSON.stringify(n)}`);
    assert.deepEqual(checkScreenRoot(nodes).map((i) => `${i.code} ${i.id} [${i.screens}] ${i.detail}`), [], size);
    assert.deepEqual(checkScrollWindows(roots).map((i) => `${i.code} ${i.path} [${i.screens}]`), [], size);
  }
});

// Fix round 3, step 16 (H03 cause 7, held-out): the pane's glyph stopped at the display role's max (64 px) while the
// stage grew to about 315 px at 1080p. Glyphs now grow to Roblox's TextScaled cap (100 px); a UIScale is a later step.
// Its UITextSizeConstraint stays, at 100 (the plan said none: lint notes scaled text without one, scaled_text_unbounded).
test("the detail pane's glyph is capped only at Roblox's 100 px and is predicted at 100 px at 1920x1080 (today 64)", () => {
  const { nodes } = build(shopOf(GOODS.map((it, i) => ({ ...it, icon: ["🏮", "🪢", "🔥", "🩹", "🧭", "🗝️"][i] }))));
  const [glyph] = tagged(nodes, "Shop/Glyph");
  assert.deepEqual(nodes.filter((n) => n.parent === glyph.id && n.class === "UITextSizeConstraint").map((n) => n.props.MaxTextSize), [100]);
  assert.equal(layout(nodes, HD).text.get(glyph.id).size, 100);
});

// Fix round 3, step 12c (owner 2026-10-12, "let windows grow larger on big screens"): 12b's cards stop at GROW, but the
// window stopped at the theme's windowGrow (2.25x), so H03 still showed 4 whole cards at 1920x1080 and H11 4. A window
// that holds a scrolling grid now grows past windowGrow on screens 1024 px and wider (a larger UISizeConstraint cap on
// the window, laid out natively), as far as it takes to show the most whole cards it can within 90% of the screen
// height; screens narrower than 1024 never reach either cap, so they are drawn as before.
const perScreen = (nodes) => Object.fromEntries(SCREENS.map((s) => [s.name, wholeIn(nodes, s)]));

test("12c: at 1920x1080 H03 shows 9-12 whole cards (was 4) and H11 more than 4; 640x360, 749x368 and VR keep theirs", () => {
  for (const [x, phone, least] of [[H03_target1_b0, 4, 9], [H03_target2_b1, 4, 9], [H11_target1_b0, 3, 5], [H11_target2_b0, 3, 5]]) {
    const n = perScreen(build(x.spec[0]).nodes);
    for (const s of ["phone_small", "phone", "vr"]) assert.equal(n[s], phone, `${s}: ${JSON.stringify(n)}`);
    assert.ok(n.desktop_hd >= least && n.desktop_hd <= 12, JSON.stringify(n));
    for (const s of SCREENS) assert.ok(n[s.name] >= phone, `${s.name}: ${JSON.stringify(n)}`);
  }
});

test("12c: a window that grows past windowGrow stays within 90% of the 1920x1080 screen's height and its own Scale width", () => {
  for (const x of [H03_target1_b0, H03_target2_b1, H11_target1_b0]) {
    const { nodes, root } = build(x.spec[0]);
    const r = layout(nodes, HD).rects.get(`${root}.Screen.Panel`);
    const panel = nodes.find((n) => n.id === `${root}.Screen.Panel`);
    assert.ok(r.b - r.t <= 0.9 * HD.h + 0.5, `${root}: ${r.b - r.t} px tall`);
    assert.ok(r.r - r.l <= panel.props.Size[0] * HD.w + 0.5, `${root}: ${r.r - r.l} px wide`);
    const cap = nodes.find((n) => n.parent === panel.id && n.class === "UISizeConstraint").props.MaxSize;
    const p0 = layout(nodes, PHONE).rects.get(panel.id);
    assert.ok(cap[0] > (p0.r - p0.l) * loadTheme(CN).layout.windowGrow + 1, `${root}: the window cap ${cap} is past windowGrow`);
  }
});
