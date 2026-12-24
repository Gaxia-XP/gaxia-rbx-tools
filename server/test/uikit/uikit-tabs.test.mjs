import { test } from "node:test";
import assert from "node:assert/strict";
import { listThemes, loadTheme, PAIRS } from "../../lib/uikit/theme.mjs";
import { makeKit } from "../../lib/uikit/components/kit.mjs";
import { compilePanel } from "../../lib/uikit/components/panel.mjs";
import { validate } from "../../lib/uikit/validate.mjs";
import { checkScreenRoot, SCREENS } from "../../lib/uikit/verify.mjs";
import { layout, isGuiObject } from "../../lib/uikit/layout.mjs";
import { describeCatalog } from "../../lib/uikit/catalog.mjs";
import { lintNotes } from "./uikit-helpers.mjs";

// A1 §2.4: Tabs, a static tab bar first in a Panel's content; the selected tab (1 = the first) is drawn
// raised, the others are text on the panel. Each tab is as wide as its label (at least 44 px): a raised tab
// much wider than its text is lopsided by the kit's own rule.
const TABS = { use: "Tabs", tabs: ["Shop", "Inventory", "Quests"], selected: 2 };
const ROWS = [{ use: "ListRow", title: "Iron Sword", value: "120" }, { use: "ListRow", title: "Shield", value: "80" }];
const shop = (content, size) => ({ use: "Panel", name: "Shop", title: "Armory", ...(size ? { size } : {}), content });

function build(spec, theme = "after-hours") {
  const t = loadTheme(theme);
  const v = validate(spec, t);
  assert.deepEqual(v.errors, [], JSON.stringify(v.errors));
  const kit = makeKit(t);
  return { ...compilePanel(v.nodes[0], kit), kit, theme: t };
}
const errorsOf = (spec) => validate(spec, loadTheme("after-hours")).errors.map((e) => [e.at, e.problem, e.fix]);

test("Tabs take 2 to 5 labels and a selected tab counted from 1", () => {
  assert.deepEqual(validate(shop([{ use: "Tabs", tabs: ["A", "B"] }]), loadTheme("after-hours")).nodes[0].content[0].selected, 1);
  assert.deepEqual(errorsOf(shop([{ use: "Tabs", tabs: ["A"] }])), [["spec.content[0].tabs", "tabs has 1 entry; the least is 2", "give 2 to 5 tabs"]]);
  assert.deepEqual(errorsOf(shop([{ use: "Tabs", tabs: ["A", "B", "C", "D", "E", "F"] }])), [["spec.content[0].tabs", "tabs has 6 entries; the most is 5", "give 2 to 5 tabs"]]);
  for (const selected of [4, 1.5, 0]) {
    assert.deepEqual(errorsOf(shop([{ ...TABS, selected }])), [["spec.content[0].selected", `selected ${selected} is not one of the 3 tabs`, "use a whole number from 1 to 3 (1 is the first tab)"]]);
  }
});

test("Tabs go first in a Panel's content, and never in a Group", () => {
  assert.deepEqual(errorsOf(shop([ROWS[0], TABS])), [["spec.content[1]", "Tabs go first in a Panel's content", "move the Tabs to the start of content"]]);
  assert.deepEqual(errorsOf(shop([{ use: "Group", content: [TABS] }])).map((e) => e[1]), ["a Group holds Buttons, Bars and Texts only"]);
  assert.deepEqual(errorsOf(TABS).map((e) => e[1]), ["Tabs can't be at the top level"]);
});

test("the catalog lists Tabs and its slots", () => {
  const tabs = describeCatalog(loadTheme("after-hours")).components.find((c) => c.use === "Tabs");
  assert.equal(tabs.where, "inside");
  assert.equal(tabs.slots.tabs, "list of 2 to 5 labels, each at most 12 characters, required");
  assert.equal(tabs.slots.selected, "number 1 to 5, default 1");
});

test("the selected tab is raised with text; the others are dim text on the panel; each as wide as its label", () => {
  const { nodes, theme } = build(shop([TABS, ...ROWS]));
  const [bar] = nodes.filter((n) => n.attrs?.GaxiaKit === "Tabs/Tabs");
  const tabs = nodes.filter((n) => n.parent === bar.id && isGuiObject(n));
  assert.deepEqual(tabs.map((n) => [n.class, n.name, n.attrs.GaxiaKit, n.props.Text]), [
    ["TextButton", "ShopTab", "Tabs/Tab", "Shop"], ["TextButton", "InventoryTab", "Tabs/Tab", "Inventory"], ["TextButton", "QuestsTab", "Tabs/Tab", "Quests"],
  ]);
  assert.deepEqual(tabs.map((n) => [n.props.BackgroundTransparency, n.props.TextColor3]), [[1, theme.color.textDim], [0, theme.color.text], [1, theme.color.textDim]]);
  assert.equal(tabs[1].props.BackgroundColor3, theme.color.raised);
  for (const tab of tabs) assert.deepEqual(nodes.find((n) => n.parent === tab.id && n.class === "UISizeConstraint").props.MinSize, [44, 44]);
  for (const s of SCREENS) {
    const r = layout(nodes, s).rects;
    const [shopW, invW, questW] = tabs.map((n) => r.get(n.id).r - r.get(n.id).l);
    assert.ok(invW > questW && questW > shopW && shopW >= 44, `${s.name}: tab widths ${[shopW, invW, questW]}`);
  }
});

test("tabs wider than their bar are an error that names the longest label", () => {
  const t = loadTheme("after-hours");
  const v = validate(shop([{ use: "Tabs", tabs: ["Bows", "Armour", "Potions", "Pets", "Accessories"] }], "small"), t);
  assert.deepEqual(v.errors, []);
  const kit = makeKit(t);
  compilePanel(v.nodes[0], kit);
  assert.deepEqual(kit.errors.map((e) => e.at), ["spec.content[0].tabs"]);
  assert.match(kit.errors[0].problem, /^the tabs are \d+ px wide and their bar has \d+ px$/);
  assert.equal(kit.errors[0].fix, 'shorten the longest labels ("Accessories" first), or use fewer tabs');
});

test("dim text on the panel is checked for body text too (the unselected tabs)", () => {
  assert.deepEqual(PAIRS.find(([fg, bg]) => fg === "textDim" && bg === "surface")[3], ["body", "caption"]);
});

const SPECS = {
  tabs_rows: shop([TABS, ...ROWS]),
  two_tabs_rows: shop([{ use: "Tabs", tabs: ["Daily", "Weekly"] }, { use: "ListRow", title: "Win 3 rounds", value: "2/3" }, { use: "ListRow", title: "Play 5 rounds", value: "1/5" }], "small"),
  five_tabs: shop([{ use: "Tabs", tabs: ["Swords", "Bows", "Armour", "Pets", "Potions"], selected: 5 }, { use: "Text", text: "Pick a tab" }], "large"),
};
for (const th of listThemes()) {
  for (const [name, spec] of Object.entries(SPECS)) {
    test(`${th} ${name}: no errors, no lint issue on any screen, no lint note`, () => {
      const out = build(spec, th);
      assert.deepEqual(out.kit.errors, []);
      assert.deepEqual(checkScreenRoot(out.nodes).map((i) => `${i.code} ${i.id} [${i.screens}] ${i.detail}`), []);
      assert.deepEqual(lintNotes(out.nodes), []);
    });
  }
}
