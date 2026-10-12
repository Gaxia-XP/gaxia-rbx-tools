import { test } from "node:test";
import assert from "node:assert/strict";
import { COMPONENTS, ZONES, describeCatalog } from "../lib/uikit/catalog.mjs";
import { validate } from "../lib/uikit/validate.mjs";
import { loadTheme } from "../lib/uikit/theme.mjs";
import { H03_target2_b0 } from "./uikit-heldout-specs.mjs";

const AH = loadTheme("after-hours");
const CN = loadTheme("candy-night");
const errorsOf = (spec, theme = AH) => validate(spec, theme).errors;

test("every catalog example validates clean in both themes", () => {
  for (const [use, def] of Object.entries(COMPONENTS)) {
    for (const theme of [AH, CN]) {
      const { errors } = validate(def.example, theme);
      assert.deepEqual(errors, [], `${use} in ${theme.name}`);
    }
  }
});

test("a slot that fails holds nothing afterwards, never the error count", () => {
  const { nodes, errors } = validate({ use: "Text", text: "Welcome to the Pit!", role: "title", zone: "top-center" }, AH);
  assert.equal(errors.length, 1);
  assert.equal(nodes[0].text, undefined);
  const shop = validate({ use: "Panel", name: "Shop", title: "Shop", content: [{ use: "ItemGrid", items: [{ name: "x".repeat(30), price: "lots" }] }] }, AH);
  const item = shop.nodes[0].content[0].items[0];
  assert.deepEqual([item.name, item.price], [undefined, undefined]);
});

test("a shop panel normalises: defaults filled, enums lower-cased, numbers parsed", () => {
  const { nodes, errors } = validate({
    use: "Panel", name: "Shop", title: "Armory", size: "Medium",
    content: [{ use: "ItemGrid", items: [{ name: "Iron Sword", price: "120", currency: "Coins" }] }],
  }, AH);
  assert.deepEqual(errors, []);
  assert.equal(nodes.length, 1);
  const p = nodes[0];
  assert.equal(p.use, "Panel");
  assert.equal(p.size, "medium");
  assert.equal(p.close, true);
  assert.equal(p.content[0].items[0].price, 120);
  assert.equal(p.content[0].buy, "Buy");
  assert.equal(p.at, "spec");
  assert.equal(p.content[0].at, "spec.content[0]");
});

test("a list spec keeps each node's place in its error paths", () => {
  const errs = errorsOf([{ use: "Bar", label: "HP", kind: "health", zone: "top-left" }, { use: "Shop" }]);
  assert.equal(errs.length, 1);
  assert.equal(errs[0].at, "spec[1].use");
  assert.match(errs[0].problem, /unknown component "Shop"/);
  assert.match(errs[0].fix, /Panel, Button, Bar, ItemGrid, ListRow, Tabs, Group, Text, Nameplate, Marker, Sign/);
});

test("an unknown key names the keys the component takes and shows an example", () => {
  const [e] = errorsOf({ use: "Panel", name: "Shop", title: "Shop", colour: "#ff0000" });
  assert.equal(e.at, "spec.colour");
  assert.match(e.problem, /Panel has no key "colour"/);
  assert.match(e.fix, /name, title, subtitle, close, size, backdrop, content/);
  assert.equal(e.example.use, "Panel");
});

test("placement: ItemGrid only inside content; Panel never inside; zone only at the top", () => {
  assert.match(errorsOf({ use: "ItemGrid", items: [] })[0].problem, /ItemGrid can't be at the top level/);
  assert.match(errorsOf({ use: "Panel", name: "A", title: "A", content: [{ use: "Panel", name: "B", title: "B" }] })[0].problem, /Panel can't be inside content/);
  const [z] = errorsOf({ use: "Panel", name: "A", title: "A", content: [{ use: "Text", text: "Hi", zone: "top-left" }] });
  assert.equal(z.at, "spec.content[0].zone");
  assert.match(z.problem, /zone works only at the top level/);
  assert.match(errorsOf({ use: "Panel", name: "A", title: "A", content: [{ use: "Nameplate", adornee: "Workspace.G", title: "G" }] })[0].problem, /Nameplate can't be inside content/);
});

test("text over its role's limit is an error that states the limit (After Hours titles: 18)", () => {
  const [e] = errorsOf({ use: "Panel", name: "Shop", title: "The Very Best Armory" });
  assert.equal(e.at, "spec.title");
  assert.match(e.problem, /20 characters; the limit is 18/);
  assert.match(e.fix, /shorten/);
  assert.deepEqual(errorsOf({ use: "Panel", name: "Shop", title: "The Very Best Armory" }, CN), []);
  // A slot's own limit (a nameplate title: 20) never loosens its role's (After Hours titles: 18).
  assert.match(errorsOf({ use: "Nameplate", adornee: "Workspace.Guard", title: "W".repeat(19) })[0].problem, /19 characters; the limit is 18/);
});

test("enums list their values; numbers are range-checked", () => {
  const [e] = errorsOf({ use: "Panel", name: "A", title: "A", size: "huge" });
  assert.match(e.problem, /size "huge" is not one of small, medium, large/);
  assert.match(errorsOf({ use: "Bar", label: "HP", value: 1.5, zone: "top-left" })[0].problem, /value 1.5 is outside 0 to 1/);
  assert.match(errorsOf({ use: "Bar", label: "HP", value: -0.5, zone: "top-left" })[0].problem, /value -0.5 is outside 0 to 1/);
  assert.match(errorsOf({ use: "Panel", name: "A", title: "A", content: [{ use: "ItemGrid", items: [{ name: "X", price: "abc" }] }] })[0].problem, /price "abc" is not a number/);
});

test("required slots, the marker's label-or-icon rule, the sign's 12 lines (fix round 3, step 13: was 8)", () => {
  assert.match(errorsOf({ use: "Panel", name: "Shop" })[0].problem, /Panel needs title/);
  assert.match(errorsOf({ use: "Marker", adornee: "Workspace.Door" })[0].problem, /Marker needs label or icon/);
  assert.match(errorsOf({ use: "Sign", adornee: "Workspace.Board", title: "Rules", lines: Array.from("abcdefghijklm") })[0].problem, /lines has 13 entries; the most is 12/);
});

test("a marker's label is 8 characters at most, an icon 1 or 2, and a Group holds no Group", () => {
  assert.match(errorsOf({ use: "Marker", adornee: "Workspace.Door", label: "TREASURES" })[0].problem, /is 9 characters; the limit is 8/);
  assert.match(errorsOf({ use: "Marker", adornee: "Workspace.Door", icon: "!!!" })[0].problem, /icon "!!!" is neither a 1-2 character glyph nor an asset id/);
  const nested = { use: "Panel", name: "A", title: "A", content: [{ use: "Group", content: [{ use: "Group", content: [{ use: "Text", text: "x" }] }] }] };
  assert.match(errorsOf(nested)[0].problem, /a Group holds Buttons, Bars and Texts only/);
});

test("instance names: letters, digits and _ only, and not a name the kit uses", () => {
  assert.match(errorsOf({ use: "Panel", name: "Shop Menu", title: "Shop" })[0].problem, /name "Shop Menu"/);
  assert.match(errorsOf({ use: "Panel", name: "HUD", title: "Shop" })[0].problem, /"HUD" is kept for the kit's HUD/);
});

test("zones are the six HUD areas clear of the thumbstick and jump button", () => {
  assert.deepEqual(ZONES, ["top-left", "top-center", "top-right", "left", "right", "bottom-center"]);
  assert.match(errorsOf({ use: "Bar", label: "HP", zone: "bottom-left" })[0].fix, /top-left, top-center, top-right, left, right, bottom-center/);
});

test("describeCatalog: one entry per component with where it goes, its slots and its example", () => {
  const c = describeCatalog(AH);
  assert.deepEqual(c.components.map((x) => x.use), Object.keys(COMPONENTS));
  const panel = c.components.find((x) => x.use === "Panel");
  assert.equal(panel.where, "top");
  assert.match(panel.slots.title, /text, at most 18 characters, required/);
  assert.deepEqual(c.themes, ["after-hours", "candy-night", "gacha-gold"]);
  // Round 2 moved component guidance here from the skill; fix round 3 adds ItemGrid each and Button color (+500).
  assert.ok(JSON.stringify(c).length < 7000, "the catalog stays small enough to read");
});

test("an error's example matches where the node sits: inside content, a HUD example drops its zone", () => {
  const inside = errorsOf({ use: "Panel", name: "P", title: "T", content: [{ use: "Text", text: "x".repeat(40) }] });
  assert.equal(inside.length, 1);
  assert.equal(inside[0].at, "spec.content[0].text");
  assert.deepEqual(inside[0].example, { use: "Text", text: "Wave 3", role: "title" });
  const top = errorsOf({ use: "Text", text: "x".repeat(40) });
  assert.equal(top[0].example.zone, "top-center");
  const misplaced = errorsOf({ use: "Panel", name: "P", title: "T", content: [{ use: "Nameplate", adornee: "Workspace.A", title: "A" }] });
  assert.deepEqual(misplaced[0].example, COMPONENTS.Nameplate.example);
});

// Round 2, step 6 (dev-r1 cause 9): a catalogue split over stacked shop windows hid the lower one.
test("two Panels that both hold an ItemGrid are an error naming the second and the fix", () => {
  const shop = (name, item) => ({ use: "Panel", name, title: name, content: [{ use: "ItemGrid", items: [{ name: item, price: 10 }] }] });
  for (const theme of [AH, CN]) {
    const errors = errorsOf([shop("Eggs", "Fire Egg"), { use: "Text", text: "Hatch!", zone: "top-center" }, shop("RareEggs", "Moon Egg")], theme);
    assert.deepEqual(errors.map((e) => [e.at, e.problem, e.fix]), [[
      "spec[2]", "a second shop window: spec[0] already holds an ItemGrid",
      "one shop window per screen: put every item in the first Panel's ItemGrid (it scrolls, up to 48)",
    ]], theme.name);
  }
  // A shop and a dialog, or two windows without items, stay allowed.
  const dialog = { use: "Panel", name: "Leave", title: "Leave?", size: "small", content: [{ use: "Text", text: "Sure?" }] };
  assert.deepEqual(errorsOf([shop("Eggs", "Fire Egg"), dialog]), []);
  assert.deepEqual(errorsOf([dialog, { ...dialog, name: "Quit" }]), []);
});

// Fix round 3, step 2: two Panels sit side by side; a third has no room beside them.
test("a third top-level Panel is an error at the third: at most two windows side by side", () => {
  const panel = (name) => ({ use: "Panel", name, title: name, size: "small", content: [{ use: "Text", text: "Hi" }] });
  assert.deepEqual(errorsOf([panel("A"), panel("B")]), []);
  assert.deepEqual(errorsOf([panel("A"), { use: "Bar", label: "HP" }, panel("B"), panel("C")]).map((e) => [e.at, e.problem, e.fix]), [
    ["spec[3]", "a third Panel: at most two windows in one build (they sit side by side)", "put its content in one of the first two Panels"],
  ]);
});

// Fix round 3 (H03 target-2): "🐻‍❄️" (polar bear: a bear, a joiner, a snowflake and a selector) was refused as an icon,
// since it is 4 code points; it is one glyph on screen. An icon is 1 or 2 glyphs (grapheme clusters).
test("a joined emoji (🐻‍❄️) is accepted as an icon; three glyphs still aren't", () => {
  const CN = loadTheme("candy-night");
  assert.deepEqual(errorsOf(H03_target2_b0.spec, CN), []);
  assert.deepEqual(errorsOf({ use: "Marker", adornee: "Workspace.Door", icon: "🐻‍❄️" }, CN), []);
  assert.deepEqual(errorsOf({ use: "Marker", adornee: "Workspace.Door", icon: "🐻‍❄️🐻‍❄️" }, CN), []);
  assert.match(errorsOf({ use: "Marker", adornee: "Workspace.Door", icon: "🐻🐻🐻" }, CN)[0].problem, /is neither a 1-2 character glyph nor an asset id/);
});
