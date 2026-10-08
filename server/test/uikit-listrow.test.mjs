import { test } from "node:test";
import assert from "node:assert/strict";
import { listThemes, loadTheme } from "../lib/uikit/theme.mjs";
import { makeKit } from "../lib/uikit/components/kit.mjs";
import { compilePanel } from "../lib/uikit/components/panel.mjs";
import { validate } from "../lib/uikit/validate.mjs";
import { checkScreenRoot, SCREENS } from "../lib/uikit/verify.mjs";
import { layout, isGuiObject } from "../lib/uikit/layout.mjs";
import { describeCatalog } from "../lib/uikit/catalog.mjs";
import { lintNotes } from "./uikit-helpers.mjs";

// A1 §2.4: ListRow, an outlined row (icon, title over subtitle, value, action). A run of rows sits in
// one holder whose rows are the list gap apart (A1 §2.6), not the body's gap.
const ROW = { use: "ListRow", title: "Daily Quest", subtitle: "Win 3 rounds", icon: "!", value: "2/3", action: { label: "Claim", style: "primary" } };
const quests = (content, size) => ({ use: "Panel", name: "Quests", title: "Quests", ...(size ? { size } : {}), content });

function build(spec, theme = "after-hours") {
  const t = loadTheme(theme);
  const v = validate(spec, t);
  assert.deepEqual(v.errors, [], JSON.stringify(v.errors));
  const kit = makeKit(t);
  return { ...compilePanel(v.nodes[0], kit), kit, theme: t };
}
const byTag = (nodes, tag) => nodes.filter((n) => n.attrs?.GaxiaKit === tag);
const kids = (nodes, parent) => nodes.filter((n) => n.parent === parent.id && isGuiObject(n));

test("ListRow's slots: a title, and an action that is a label and a style", () => {
  const t = loadTheme("after-hours");
  const ok = validate(quests([ROW, { use: "ListRow", title: "Login", action: { label: "Go" } }]), t);
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.nodes[0].content[0].action, { label: "Claim", style: "primary" });
  assert.deepEqual(ok.nodes[0].content[1].action, { label: "Go", style: "secondary" });
  const bad = validate(quests([{ use: "ListRow", subtitle: "x", action: { style: "gold", color: "red" } }, { use: "ListRow", title: "A", action: "Go" }]), t);
  assert.deepEqual(bad.errors.map((e) => [e.at, e.problem]), [
    ["spec.content[0]", "ListRow needs title"],
    ["spec.content[0].action.color", 'an action has no key "color"'],
    ["spec.content[0].action", "an action needs label"],
    ["spec.content[0].action.style", 'style "gold" is not one of primary, secondary, danger, premium'],
    ["spec.content[1].action", "action is not an object"],
  ]);
});

test("ListRow goes in a Panel's content only", () => {
  const t = loadTheme("after-hours");
  assert.deepEqual(validate(ROW, t).errors.map((e) => e.problem), ["ListRow can't be at the top level"]);
  const inGroup = validate(quests([{ use: "Group", content: [ROW] }]), t);
  assert.deepEqual(inGroup.errors.map((e) => e.problem), ["a Group holds Buttons, Bars and Texts only"]);
});

test("the catalog lists ListRow with its action slot", () => {
  const row = describeCatalog(loadTheme("after-hours")).components.find((c) => c.use === "ListRow");
  assert.equal(row.where, "inside");
  assert.equal(row.slots.action, "{label, style: primary | secondary | danger | premium}");
});

test("a row: raised fill, icon tile, title over subtitle, value, and an action with a 44 px floor", () => {
  const { nodes, theme } = build(quests([ROW]), "gacha-gold"); // After Hours draws a hairline ledger since round 2 (step 4)
  const [row] = byTag(nodes, "ListRow/Row");
  assert.equal(row.name, "DailyQuestRow");
  assert.equal(row.props.BackgroundColor3, theme.color.raised);
  assert.deepEqual(kids(nodes, row).map((n) => n.attrs.GaxiaKit), ["ListRow/Icon", "ListRow/Text", "ListRow/Value", "ListRow/Action"]);
  const text = kids(nodes, row)[1];
  assert.deepEqual(kids(nodes, text).map((n) => [n.attrs.GaxiaKit, n.props.Text, n.props.TextColor3]), [
    ["ListRow/Title", "Daily Quest", theme.color.text], ["ListRow/Subtitle", "Win 3 rounds", theme.color.textDim],
  ]);
  const action = kids(nodes, row)[3];
  assert.equal(action.class, "TextButton");
  assert.equal(action.props.BackgroundColor3, theme.color.primary);
  assert.deepEqual(nodes.find((n) => n.parent === action.id && n.class === "UISizeConstraint").props.MinSize, [44, 44]);
  assert.deepEqual(byTag(nodes, "ListRow/Rows"), [], "a lone row needs no holder");
});

test("a run of rows sits in one holder, the list gap apart: closer than other siblings, never under the list minimum", () => {
  const rows = ["Daily Quest", "Weekly Quest", "Event Quest"].map((title) => ({ use: "ListRow", title, value: "1/3" }));
  const { nodes } = build(quests([{ use: "Text", text: "Rewards reset at midnight" }, ...rows]), "gacha-gold"); // After Hours: a ledger (step 4)
  const [holder] = byTag(nodes, "ListRow/Rows");
  assert.deepEqual(kids(nodes, holder).map((n) => n.name), ["DailyQuestRow", "WeeklyQuestRow", "EventQuestRow"]);
  for (const s of SCREENS) {
    const r = layout(nodes, s).rects;
    const [a, b] = kids(nodes, holder).map((n) => r.get(n.id));
    const gap = b.t - a.b;
    assert.ok(gap >= Math.max(2, (6 * s.h) / 1080), `${s.name}: rows ${gap} px apart`);
    if (s.name === "desktop_hd") assert.ok(gap < 12, `rows ${gap} px apart at 1080p, as far as any other siblings`);
  }
});

test("a title too wide for its row is an error that says how far to shorten it", () => {
  const t = loadTheme("gacha-gold"); // After Hours rows become a ledger in round 2 (its small panel is 0.45 wide since step 3)
  const spec = quests([{ ...ROW, title: "Defeat the Dragon King" }], "small");
  const v = validate(spec, t);
  const kit = makeKit(t);
  compilePanel(v.nodes[0], kit);
  assert.equal(kit.errors.length, 1);
  assert.equal(kit.errors[0].at, "spec.content[0].title");
  assert.match(kit.errors[0].problem, /^"Defeat the Dragon King" is too wide for its row \(\d+ px\)$/);
  assert.match(kit.errors[0].fix, /^shorten it to at most \d+ characters, or shorten the value or the action$/);
});

test("a row's primary action counts toward one primary per screen", () => {
  const { kit } = build(quests([ROW, { ...ROW, title: "Weekly Quest" }]));
  assert.deepEqual(kit.fixed, ['Quests: "Claim" is secondary (one primary button per screen)']);
});

const SPECS = {
  full_rows: quests([ROW, { ...ROW, title: "Weekly Quest", action: { label: "Go" } }, { use: "ListRow", title: "Login Streak", subtitle: "Day 4" }]),
  bare_rows: quests([{ use: "ListRow", title: "Music" }, { use: "ListRow", title: "Sound" }], "small"),
  mixed: quests([{ use: "Text", text: "Settings", role: "caption" }, { use: "ListRow", title: "Music", value: "On" }, { use: "Button", label: "Done", style: "primary" }]),
  scroll: quests(Array.from({ length: 8 }, (_, i) => ({ use: "ListRow", title: `Quest ${i + 1}`, subtitle: "Win a round", value: `${i}/5`, action: { label: "Claim" } }))),
  asset_icon: quests([{ use: "ListRow", title: "Login", icon: "rbxassetid://123", action: { label: "Go" } }, { ...ROW, icon: "rbxassetid://456" }]),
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

test("the list gap is about 4 reference px, and grows by twice the rows' outer stroke", () => {
  const kit = makeKit(loadTheme("after-hours"));
  assert.deepEqual([kit.listGap(0), kit.listGap(2)].map((x) => Math.round(x * 100) / 100), [4, 7.49]);
});

test("an action needs a label that isn't empty; a value stops at 10 characters even where numbers may run longer", () => {
  const t = loadTheme("after-hours");
  const one = (row, theme = t) => validate(quests([{ use: "ListRow", title: "A", ...row }]), theme).errors.map((e) => `${e.at}: ${e.problem}`);
  assert.deepEqual(one({ action: { label: "" } }), ["spec.content[0].action: an action needs label"]);
  const wide = { ...t, text: { ...t.text, number: { ...t.text.number, limit: 12 } } };
  assert.deepEqual(one({ value: "1234/67890" }, wide), []);
  assert.deepEqual(one({ value: "12345/67890" }, wide), ["spec.content[0].value: is 11 characters; the limit is 10"]);
});
