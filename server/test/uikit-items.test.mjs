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
  assert.deepEqual(kinds("IronSword"), ["ItemGrid/Icon", "ItemGrid/Name", "ItemGrid/Tags", "ItemGrid/Buy"]);
  assert.deepEqual(kinds("Shield"), ["ItemGrid/Icon", "ItemGrid/Name", "ItemGrid/Tags", "ItemGrid/State"]);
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
  for (const name of ["IronSword", "Shield", "Bow", "DragonAxe"]) assert.deepEqual(kinds(name), ["ItemGrid/Icon", "ItemGrid/Name", "ItemGrid/Tags"], name);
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

test("an emoji icon fills more of its tile than a letter", () => {
  const t = loadTheme("candy-night"); // After Hours' ledger has no icons (round 2, step 4)
  const { nodes } = build(shop([{ name: "Torch", icon: "🔥" }, { name: "Zorb" }]), t);
  const glyph = (name) => deepUnder(nodes, cardOf(nodes, name)).find((n) => n.attrs?.GaxiaKit === "ItemGrid/Glyph");
  assert.equal(glyph("Torch").props.Text, "🔥");
  assert.ok(glyph("Torch").props.Size[2] > glyph("Zorb").props.Size[2], JSON.stringify([glyph("Torch").props.Size, glyph("Zorb").props.Size]));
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
/** Cards the grid window cuts on `s`: a card must be wholly inside the window or wholly below it. */
function cutCards(nodes, s) {
  const out = layout(nodes, s);
  const grid = out.rects.get(nodes.find((n) => n.attrs?.GaxiaKit === "ItemGrid/ItemGrid").id);
  const cards = nodes.filter((n) => n.attrs?.GaxiaKit === "ItemGrid/Card").map((n) => [n.name, out.rects.get(n.id)]);
  const inside = (r) => r.l >= grid.l - 0.01 && r.r <= grid.r + 0.01 && r.t >= grid.t - 0.01 && r.b <= grid.b + 0.01;
  return { cut: cards.filter(([, r]) => !inside(r) && r.t < grid.b - 0.01).map(([name, r]) => `${name} ${r.t.toFixed(1)}-${r.b.toFixed(1)} in ${grid.t.toFixed(1)}-${grid.b.toFixed(1)}`), shown: cards.filter(([, r]) => inside(r)).length, grid, out };
}

test("five items in a medium window: every card is whole on every screen; a large window picks columns so all five show", () => {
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

test("thirty items: the grid window ends exactly under a row of cards on every screen (no card is cut by the window)", () => {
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
