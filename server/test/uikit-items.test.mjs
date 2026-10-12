import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTheme, themeOf } from "../lib/uikit/theme.mjs";
import { makeKit } from "../lib/uikit/components/kit.mjs";
import { compilePanel } from "../lib/uikit/components/panel.mjs";
import { validate } from "../lib/uikit/validate.mjs";
import { checkScreenRoot } from "../lib/uikit/verify.mjs";
import { isGuiObject } from "../lib/uikit/layout.mjs";
import { lintNotes } from "./uikit-helpers.mjs";

// A1 §2.3: items gain rarity (the name and an inner card stroke take the tier's colour) and state
// (owned and equipped swap Buy for a chip; locked dims the name and shows a lock).
const RARE = { common: "#9AA3B8", uncommon: "#8BE22B", rare: "#4DA8FF", epic: "#BE93FF", legendary: "#FF9F1C", mythic: "#FF7AB6" };
function candyWithRarity() {
  const raw = structuredClone(loadTheme("candy-night").raw);
  for (const [tier, hex] of Object.entries(RARE)) {
    const role = `rarity${tier[0].toUpperCase()}${tier.slice(1)}`;
    raw.colors[`tier-${tier}`] = hex;
    raw.roles[role] = `tier-${tier}`;
  }
  return themeOf(raw);
}

const shop = (items) => ({ use: "Panel", name: "Shop", title: "Armory", content: [{ use: "ItemGrid", items }] });
function build(spec, theme) {
  const v = validate(spec, theme);
  assert.deepEqual(v.errors, [], JSON.stringify(v.errors));
  const kit = makeKit(theme);
  return { ...compilePanel(v.nodes[0], kit), kit };
}
const cardOf = (nodes, name) => nodes.find((n) => n.attrs?.GaxiaKit === "ItemGrid/Card" && n.name === name);
const under = (nodes, parent) => nodes.filter((n) => n.parent === parent.id);
const deepUnder = (nodes, parent) => nodes.filter((n) => n.id.startsWith(`${parent.id}.`));

const ITEMS = [
  { name: "Iron Sword", price: 120, currency: "Coins", rarity: "epic" },
  { name: "Shield", price: 80, currency: "Coins", state: "owned" },
  { name: "Bow", price: 95, currency: "Coins", rarity: "legendary", state: "equipped" },
  { name: "Dragon Axe", price: 900, currency: "Coins", rarity: "mythic", state: "locked" },
];

test("rarity and state are item keys with fixed values", () => {
  const t = loadTheme("after-hours");
  const v = validate(shop([{ name: "Sword", rarity: "Shiny", state: "sold" }, { name: "Bow", rarity: "RARE", state: "Owned" }]), t);
  assert.deepEqual(v.errors.map((e) => [e.at, e.problem, e.fix]), [
    ["spec.content[0].items[0].rarity", 'rarity "Shiny" is not one of common, uncommon, rare, epic, legendary, mythic', "use one of common, uncommon, rare, epic, legendary, mythic"],
    ["spec.content[0].items[0].state", 'state "sold" is not one of owned, equipped, locked', "use one of owned, equipped, locked"],
  ]);
  assert.deepEqual(v.nodes[0].content[0].items[1], { name: "Bow", rarity: "rare", state: "owned" });
});

test("a rarity card's inner stroke takes the tier's colour, and its name stays in the text colour (round 0: purple on purple)", () => {
  const t = candyWithRarity();
  // Candy Night's selected card wears a white ring instead (round 2, step 9): select the locked axe.
  const { nodes, kit } = build({ ...shop(ITEMS), content: [{ use: "ItemGrid", items: ITEMS, selected: 4 }] }, t);
  const card = cardOf(nodes, "IronSword");
  const stroke = under(nodes, card).filter((n) => n.class === "UIStroke");
  assert.deepEqual(stroke.map((s) => s.props), [{ ApplyStrokeMode: "Border", BorderStrokePosition: "Inner", Thickness: 2, Color: RARE.epic.toUpperCase() }]);
  assert.equal(under(nodes, card).find((n) => n.name === "Title").props.TextColor3, t.color.text);
  const plain = cardOf(nodes, "Shield");
  assert.deepEqual(under(nodes, plain).filter((n) => n.class === "UIStroke"), []);
  assert.equal(under(nodes, plain).find((n) => n.name === "Title").props.TextColor3, t.color.text);
  assert.deepEqual(kit.leftOut, []);
});

test("owned and equipped swap the Buy button for a chip; locked dims the name and shows a lock", () => {
  const t = loadTheme("gacha-gold"); // Candy Night's cards have no Buy since round 2, step 9 (its case follows)
  const { nodes } = build(shop(ITEMS), t);
  const kinds = (name) => under(nodes, cardOf(nodes, name)).filter(isGuiObject).map((n) => n.attrs.GaxiaKit);
  // An emoji sits over its tile in a clear holder since round 2, step 13.
  assert.deepEqual(kinds("IronSword"), ["ItemGrid/IconHolder", "ItemGrid/Name", "ItemGrid/Tags", "ItemGrid/Buy"]);
  assert.deepEqual(kinds("Shield"), ["ItemGrid/IconHolder", "ItemGrid/Name", "ItemGrid/Tags", "ItemGrid/State"]);
  const state = (name) => under(nodes, cardOf(nodes, name)).find((n) => n.name === "State");
  assert.equal(state("Shield").props.Text, "OWNED");
  assert.equal(state("Bow").props.Text, "EQUIPPED");
  assert.equal(state("Bow").props.BackgroundColor3, t.color.chip);
  assert.equal(state("Bow").props.TextColor3, t.color.chipText);
  const axe = cardOf(nodes, "DragonAxe");
  assert.equal(under(nodes, axe).find((n) => n.name === "Title").props.TextColor3, t.color.textDim);
  assert.equal(deepUnder(nodes, axe).find((n) => n.attrs?.GaxiaKit === "ItemGrid/Glyph").props.Text, "🔒");
  assert.ok(under(nodes, axe).some((n) => n.name === "Buy"));
});

test("a Candy Night card shows owned and equipped as a pill where its price was, and no Buy", () => {
  const t = candyWithRarity();
  const { nodes } = build(shop(ITEMS), t);
  const kinds = (name) => under(nodes, cardOf(nodes, name)).filter(isGuiObject).map((n) => n.attrs.GaxiaKit);
  for (const name of ["IronSword", "Shield", "Bow", "DragonAxe"]) {
    const icon = name === "DragonAxe" ? "ItemGrid/Icon" : "ItemGrid/IconHolder"; // the lock stays in its tile; an emoji sits over it
    assert.deepEqual(kinds(name), [icon, "ItemGrid/Name", "ItemGrid/Tags"], name);
  }
  const state = (name) => deepUnder(nodes, cardOf(nodes, name)).find((n) => n.attrs?.GaxiaKit === "ItemGrid/State");
  assert.deepEqual([state("Shield").props.Text, state("Bow").props.Text], ["OWNED", "EQUIPPED"]);
  assert.equal(state("Bow").props.TextColor3, t.color.chipText);
  assert.equal(deepUnder(nodes, cardOf(nodes, "DragonAxe")).find((n) => n.attrs?.GaxiaKit === "ItemGrid/Glyph").props.Text, "🔒");
});

test("a locked item with an image shows the lock instead", () => {
  const t = loadTheme("gacha-gold"); // After Hours draws a ledger since round 2 (step 4): no icons, a [ LOCKED ] tape
  const { nodes } = build(shop([{ name: "Crown", icon: "rbxassetid://77", state: "locked" }]), t);
  const crown = cardOf(nodes, "Crown");
  assert.deepEqual(deepUnder(nodes, crown).filter((n) => n.class === "ImageLabel"), []);
  assert.equal(deepUnder(nodes, crown).find((n) => n.attrs?.GaxiaKit === "ItemGrid/Glyph").props.Text, "🔒");
});

test("a theme without rarity colours leaves rarity out and says so", () => {
  const t = loadTheme("after-hours");
  const { nodes, kit } = build(shop(ITEMS), t);
  const row = nodes.find((n) => n.attrs?.GaxiaKit === "ItemGrid/Row" && n.name === "IronSword"); // After Hours' ledger row (round 2, step 4)
  assert.equal(deepUnder(nodes, row).find((n) => n.name === "Title").props.TextColor3, t.color.text);
  assert.deepEqual(kit.leftOut, [{ what: 'the rarity of "Iron Sword", "Bow", "Dragon Axe"', why: "After Hours has no rarity colours" }]);
});

for (const [label, theme] of [["after-hours", () => loadTheme("after-hours")], ["candy-night with rarity", candyWithRarity], ["gacha-gold", () => loadTheme("gacha-gold")]]) {
  test(`${label}: rarity and state cards pass every check on every screen`, () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ ...ITEMS[i % 4], name: `${ITEMS[i % 4].name} ${i + 1}` }));
    const out = build(shop(many), theme());
    assert.deepEqual(out.kit.errors, []);
    assert.deepEqual(checkScreenRoot(out.nodes).map((i) => `${i.code} ${i.id} [${i.screens}] ${i.detail}`), []);
    assert.deepEqual(lintNotes(out.nodes), []);
  });
}

test("a state chip too wide for a card takes the grid down a column, as a long name does", () => {
  const raw = structuredClone(loadTheme("gacha-gold").raw); // After Hours' shop is 0.9 wide since round 2 (step 3)
  raw.text.caption = { ...raw.text.caption, min: 26, max: 30, design: 26 }; // big captions: "EQUIPPED" outgrows a third of the window
  const t = themeOf(raw);
  const items = (state) => Array.from({ length: 6 }, (_, i) => ({ name: `Bow ${i}`, ...(i === 2 && state ? { state } : {}) }));
  const cols = (state) => [...build(shop(items(state)), t).kit.grids.values()][0].cols;
  assert.deepEqual([cols(undefined), cols("equipped")], [3, 2]);
});

// Tuning (P2 round 0): letter tiles read as placeholders to the judges. An item without an icon gets an
// emoji from its name (Roblox draws colour emoji in Edit mode and in game), and a letter only when no word matches.
test("an item without an icon gets an emoji from its name, a letter when none matches", () => {
  const t = loadTheme("candy-night"); // After Hours' ledger has no icons (round 2, step 4)
  const { nodes } = build(shop([{ name: "Flashlight" }, { name: "Dirt Egg" }, { name: "Night Vision" }, { name: "Med Kit" }, { name: "Zorb" }]), t);
  const glyph = (name) => deepUnder(nodes, cardOf(nodes, name)).find((n) => n.attrs?.GaxiaKit === "ItemGrid/Glyph").props.Text;
  assert.deepEqual(["Flashlight", "DirtEgg", "NightVision", "MedKit", "Zorb"].map(glyph), ["🔦", "🥚", "🥽", "🩹", "Z"]);
});

// Round 2, step 13 (dev-r1 cause 6): an emoji drew at about 0.4 of its tile. Its text box is 1.42 x the tile, drawn over
// the tile in a clear holder (Studio draws an emoji at about 0.6 of its font size, so it fills about 0.85 of the tile).
test("an emoji's text box is 1.42x its tile (less where its card leaves no room) and sits over it in a clear holder; the card passes every check on every screen", () => {
  for (const th of ["gacha-gold", "candy-night"]) {
    const t = loadTheme(th);
    const { nodes } = build(shop([{ name: "Torch", icon: "🔥", price: 5, currency: "Coins" }, { name: "Zorb", price: 5, currency: "Coins" }]), t);
    const holder = deepUnder(nodes, cardOf(nodes, "Torch")).find((n) => n.attrs?.GaxiaKit === "ItemGrid/IconHolder");
    assert.equal(holder?.props.BackgroundTransparency, 1, th);
    const kids = under(nodes, holder);
    const tile = kids.find((n) => n.attrs?.GaxiaKit === "ItemGrid/Icon"), glyph = kids.find((n) => n.attrs?.GaxiaKit === "ItemGrid/Glyph");
    assert.deepEqual([tile?.props.Size, glyph?.props.Text], [[1, 0, 1, 0], "🔥"], th);
    const b = glyph.props.Size[0];
    assert.deepEqual(glyph.props.Size, [b, 0, b, 0], th);
    // Gacha Gold's tile has room around it. Candy Night's stage fills its card, so the box is as big as the card's padding
    // lets the emoji's predicted ink (0.91 em wide) be.
    assert.ok(th === "gacha-gold" ? b === 1.42 : b > 1 && b < 1.42, `${th}: box ${b}`);
    assert.ok(kids.indexOf(glyph) > kids.indexOf(tile), `${th}: the emoji is drawn over its tile`);
    // A letter stays inside its tile.
    const letter = deepUnder(nodes, cardOf(nodes, "Zorb")).find((n) => n.attrs?.GaxiaKit === "ItemGrid/Glyph");
    assert.equal(nodes.find((n) => n.id === letter.parent).attrs.GaxiaKit, "ItemGrid/Icon", th);
    assert.deepEqual(checkScreenRoot(nodes).map((i) => `${i.code} ${i.id} [${i.screens}] ${i.detail}`), [], th);
    assert.deepEqual(lintNotes(nodes), [], th);
  }
});

// Round 2, step 13: four eggs drew four identical eggs. When three or more items of a grid would show the same emoji, each
// gets a drawn token in one of the theme's swatch colours (a colour word in its name picks the nearest one).
const EGGS = ["Fire Egg", "Ice Egg", "Leaf Egg", "Mystery Egg"].map((name) => ({ name, price: 100, currency: "Gems" }));
test("four items with the same emoji get tokens in four different swatch colours; a colour word picks its swatch (Fire Egg is the red one)", () => {
  const t = loadTheme("candy-night");
  const { nodes } = build(shop(EGGS), t);
  const parts = (name) => deepUnder(nodes, cardOf(nodes, name.replace(" ", "")));
  const tokens = EGGS.map((e) => parts(e.name).find((n) => n.attrs?.GaxiaKit === "ItemGrid/Token"));
  const colours = tokens.map((x) => x?.props.BackgroundColor3);
  assert.equal(new Set(colours).size, 4, JSON.stringify(colours));
  assert.equal(colours[0], t.colors.error.toUpperCase());
  const own = new Set(Object.values(t.colors).map((c) => c.toUpperCase()));
  assert.ok(colours.every((c) => own.has(c)), "theme colours only");
  for (const [i, x] of tokens.entries()) {
    const mods = nodes.filter((n) => n.parent === x.id);
    assert.deepEqual(mods.find((n) => n.class === "UICorner")?.props.CornerRadius, [0.5, 0]);
    assert.equal(mods.find((n) => n.class === "UIAspectRatioConstraint")?.props.AspectRatio, 0.78);
    assert.ok(mods.some((n) => n.class === "UIGradient"), "lit from above");
    assert.equal(mods.filter((n) => n.attrs?.GaxiaKit === "ItemGrid/Spot").length, 2);
    assert.ok(!parts(EGGS[i].name).some((n) => n.attrs?.GaxiaKit === "ItemGrid/Glyph"), "no emoji under a token");
  }
  assert.deepEqual(checkScreenRoot(nodes).map((i) => `${i.code} ${i.id} [${i.screens}] ${i.detail}`), []);
  assert.deepEqual(lintNotes(nodes), []);
});

test("two items with the same emoji keep the emoji", () => {
  const { nodes } = build(shop([...EGGS.slice(0, 2), { name: "Flashlight", price: 5, currency: "Coins" }]), loadTheme("candy-night"));
  assert.equal(nodes.filter((n) => n.attrs?.GaxiaKit === "ItemGrid/Token").length, 0);
  assert.deepEqual(nodes.filter((n) => n.attrs?.GaxiaKit === "ItemGrid/Glyph").map((n) => n.props.Text), ["🥚", "🥚", "🔦"]);
});

// Round 2, step 13 (D04): Roblox draws some emoji (play and arrow symbols, keycaps, enclosed letters) on their own coloured
// box, which clashes with a button's face: they are left out of Button labels and icons, and reported.
test("a boxed emoji (a play symbol) is left out of a Button's label and reported", () => {
  const { nodes, kit } = build({ use: "Panel", name: "Menu", title: "Menu", content: [
    { use: "Button", label: "▶️ Play", style: "primary" }, { use: "Button", label: "Skip", icon: "⏩", style: "secondary" }] }, loadTheme("gacha-gold"));
  assert.deepEqual(nodes.filter((n) => n.class === "TextButton" && n.attrs?.GaxiaKit === "Button/Button").map((n) => n.props.Text), ["Play", "Skip"]);
  assert.deepEqual(kit.fixed.filter((f) => /draws it on its own box/.test(f)), [
    'Button "▶️ Play": ▶️ left out (Roblox draws it on its own box)', 'Button "Skip": ⏩ left out (Roblox draws it on its own box)']);
});

test("the catalog offers an emoji as an item's icon, and its shop example gives each item one", async () => {
  const { describeCatalog, COMPONENTS } = await import("../lib/uikit/catalog.mjs");
  const text = JSON.stringify(describeCatalog(loadTheme("candy-night")));
  assert.match(text, /"icon":"emoji like/);
  const items = COMPONENTS.ItemGrid.example.content[0].items;
  assert.ok(items.every((it) => /\p{Extended_Pictographic}/u.test(it.icon ?? "")), JSON.stringify(items));
});

test("a card's name is in the theme's title font, the same weight as its price", () => {
  for (const th of ["candy-night", "gacha-gold"]) { // After Hours draws a ledger, its names in the body font (round 2, step 4)
    const t = loadTheme(th);
    const { nodes } = build(shop([{ name: "Flashlight", price: 40, currency: "Coins" }]), t);
    const name = under(nodes, cardOf(nodes, "Flashlight")).find((n) => n.name === "Title");
    assert.equal(name.props.Font, t.font.title, th);
  }
});

// Round 2, step 5 (dev-r1 cause 2): a grid's window shows whole rows of cards; its columns come from the item count.
const { SCREENS } = await import("../lib/uikit/verify.mjs");
const { layout } = await import("../lib/uikit/layout.mjs");
const CARD_THEMES = ["gacha-gold", "candy-night"];
const goods = (n) => Array.from({ length: n }, (_, i) => ({ name: `Lantern ${i + 1}`, price: 10 * (i + 1), currency: "Coins" }));
/**
 * Cards the grid window cuts on `s`: a card must be wholly inside the window or wholly below it, unless it is at its
 * cell's largest size (round 3, step 12b: cards that stopped growing so a big screen shows more, where a part row is
 * the scroll cue). `capped` says the cards are at that size on `s`.
 */
function cutCards(nodes, s) {
  const out = layout(nodes, s);
  const gridNode = nodes.find((n) => n.attrs?.GaxiaKit === "ItemGrid/ItemGrid");
  const grid = out.rects.get(gridNode.id);
  const layoutNode = nodes.find((n) => n.parent === gridNode.id && n.class === "UIGridLayout");
  const max = nodes.find((n) => n.parent === layoutNode?.id && n.class === "UISizeConstraint")?.props.MaxSize?.[0] ?? Infinity;
  const cards = nodes.filter((n) => n.attrs?.GaxiaKit === "ItemGrid/Card").map((n) => [n.name, out.rects.get(n.id)]);
  const capped = cards.length > 0 && cards[0][1].r - cards[0][1].l >= max - 0.5;
  const inside = (r) => r.l >= grid.l - 0.01 && r.r <= grid.r + 0.01 && r.t >= grid.t - 0.01 && r.b <= grid.b + 0.01;
  return { cut: capped ? [] : cards.filter(([, r]) => !inside(r) && r.t < grid.b - 0.01).map(([name, r]) => `${name} ${r.t.toFixed(1)}-${r.b.toFixed(1)} in ${grid.t.toFixed(1)}-${grid.b.toFixed(1)}`), shown: cards.filter(([, r]) => inside(r)).length, grid, out, capped };
}

test("five items in a medium window: every card is whole on every screen (cards that stopped growing aside); a large window picks columns so all five show", () => {
  // A medium window has room for one row of cards (190 ref px tall in a 324 px window), so its second row scrolls whole.
  for (const th of CARD_THEMES) {
    for (const size of ["medium", "large"]) {
      const five = ["Rope", "Fuse", "Lamp", "Flare", "Key"].map((name, i) => ({ name, price: 10 * (i + 1) })); // short chips: five cards fit a row
      const { nodes, kit } = build({ ...shop(five), size }, loadTheme(th));
      assert.deepEqual(kit.errors, [], th);
      for (const s of SCREENS) {
        const { cut, shown } = cutCards(nodes, s);
        assert.deepEqual(cut, [], `${th} ${size} ${s.name}`);
        if (size === "large") assert.equal(shown, 5, `${th} large ${s.name}: every item on screen`);
      }
    }
  }
});

test("thirty items: the grid window ends exactly under a row of cards on every screen where they grow with it (no card is cut by the window)", () => {
  for (const th of CARD_THEMES) {
    for (const size of ["small", "medium", "large"]) {
      const { nodes } = build({ ...shop(goods(30)), size }, loadTheme(th));
      for (const s of SCREENS) assert.deepEqual(cutCards(nodes, s).cut, [], `${th} ${size} ${s.name}`);
    }
  }
});

test("in a page that fills, the grid still ends under a whole row, centred in the well that takes the rest", () => {
  for (const th of ["gacha-gold"]) { // Candy Night's shop is its modal at any size (round 2, step 9)
    const { nodes } = build({ ...shop(goods(30)), size: "full" }, loadTheme(th));
    const [well] = nodes.filter((n) => n.attrs?.GaxiaKit === "ItemGrid/Well");
    assert.ok(well, `${th}: a well holds the grid`);
    for (const s of SCREENS) {
      const { cut, shown, grid, out } = cutCards(nodes, s);
      assert.deepEqual(cut, [], `${th} ${s.name}`);
      assert.ok(shown >= 1, `${th} ${s.name}: a whole row shows`);
      const w = out.rects.get(well.id), body = out.rects.get("Shop.Screen.Panel.Body");
      assert.ok(Math.abs(w.b - body.b) < 0.05, `${th} ${s.name}: the well ends at ${w.b}, the body at ${body.b}`);
      assert.ok(Math.abs((grid.t - w.t) - (w.b - grid.b)) < 0.05, `${th} ${s.name}: the grid sits ${grid.t - w.t} / ${w.b - grid.b} px from the well's top / bottom`);
    }
  }
});

// Live look, round 2: a card's UIShadow draws below its box, and a window that ended exactly under a row clipped the
// last row's shadow flat, so the row looked cut. Where cards cast a shadow, the window keeps room under its last whole
// row (growing with the panel, less than a row gap, so the next row still starts below the window) and the canvas
// ends with the same room.
test("cards with a shadow: the window keeps room under its last whole row, and the canvas ends with it", async () => {
  const { ROW_GAP } = await import("../lib/uikit/components/itemgrid.mjs");
  const th = "candy-night";
  assert.ok(loadTheme(th).depth.card?.shadow, "candy-night cards cast a shadow");
  for (const size of ["small", "medium", "large"]) {
    const { nodes } = build({ ...shop(goods(30)), size }, loadTheme(th));
    const grid = nodes.find((n) => n.attrs?.GaxiaKit === "ItemGrid/ItemGrid");
    const pad = nodes.find((n) => n.parent === grid.id && n.class === "UIPadding");
    for (const s of SCREENS) {
      const { cut, grid: g, out, capped } = cutCards(nodes, s);
      assert.deepEqual(cut, [], `${th} ${size} ${s.name}`);
      const whole = nodes.filter((n) => n.attrs?.GaxiaKit === "ItemGrid/Card").map((n) => out.rects.get(n.id)).filter((r) => r.b <= g.b + 0.01);
      const room = g.b - Math.max(...whole.map((r) => r.b));
      // A part row of cards that stopped growing is the scroll cue (round 3, step 12b), so the room is only where they grow.
      if (!capped) assert.ok(room >= 4 && room < ROW_GAP, `${size} ${s.name}: ${room.toFixed(2)} px under the last whole row`);
      const end = pad.props.PaddingBottom[0] * (g.b - g.t) + pad.props.PaddingBottom[1];
      assert.ok(end >= 4 && end < ROW_GAP, `${size} ${s.name}: the canvas ends with ${end.toFixed(2)} px`);
    }
  }
});

// Fix round 3, step 16 (H03 cause 7, held-out): card glyphs were capped by the title role's max text size.
test("a card glyph is not capped by the title role's max", () => {
  for (const th of ["candy-night", "gacha-gold"]) {
    const theme = loadTheme(th);
    const { nodes } = build(shop([{ name: "Iron Sword", price: 120, currency: "Coins", icon: "🗡️" }, { name: "Qzx", price: 5, currency: "Coins" }, { name: "Dragon Axe", price: 900, currency: "Coins", state: "locked" }]), theme);
    const glyphs = nodes.filter((n) => n.attrs?.GaxiaKit === "ItemGrid/Glyph");
    assert.equal(glyphs.length, 3, th);
    for (const g of glyphs) {
      const cap = nodes.find((n) => n.parent === g.id && n.class === "UITextSizeConstraint");
      assert.ok(!cap || cap.props.MaxTextSize >= 100, `${th} ${g.props.Text}: MaxTextSize ${cap?.props.MaxTextSize} (title max ${theme.text.title.max})`);
    }
  }
});
