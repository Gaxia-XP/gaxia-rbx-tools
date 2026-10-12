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
import { Button } from "../lib/uikit/components/button.mjs";
import { H01_target1_b0 } from "./uikit-heldout-specs.mjs";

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

// Round 2, step 4: After Hours lists and shops are a hairline ledger (DESIGN.md signature move 4, "Row, Rule", "ItemRow").
const goods = (n, f = () => ({})) => ["Lantern", "Rope", "Fuse", "Battery", "Med Kit", "Flare", "Chalk", "Radio", "Whistle", "Map", "Key", "Tape"]
  .slice(0, n).map((name, i) => ({ name, price: (i + 1) * 10, currency: "Coins", ...f(i) }));
const shopOf = (items) => ({ use: "Panel", name: "Shop", title: "Supply", content: [{ use: "ItemGrid", items }] });
const under = (nodes, id) => nodes.filter((n) => n.id.startsWith(`${id}.`));
const rowsOf = (nodes) => tagged(nodes, "ItemGrid/Row");
const rowNamed = (nodes, name) => rowsOf(nodes).find((r) => r.name === name);

test("an After Hours ItemGrid is a ledger: per item a clear row with the name, a RobotoMono value, a [ BUY ] tape, then a 1 px rule; no card fill and no icon tile", () => {
  const { nodes, theme } = build(shopOf(goods(3, () => ({ icon: "🔦" }))));
  const rows = rowsOf(nodes);
  assert.equal(rows.length, 3);
  assert.equal(tagged(nodes, "ItemGrid/Card").length + tagged(nodes, "ItemGrid/Icon").length, 0, "no cards, no icon tiles");
  for (const row of rows) {
    assert.equal(row.props.BackgroundTransparency, 1, `${row.id} is clear`);
    assert.equal(nodes.filter((n) => n.parent === row.id && n.class === "UIStroke").length, 0);
    const kids = under(nodes, row.id);
    const name = kids.find((n) => n.attrs.GaxiaKit === "ItemGrid/Name");
    const value = kids.find((n) => n.attrs.GaxiaKit === "ItemGrid/Value");
    const buy = kids.find((n) => n.attrs.GaxiaKit === "ItemGrid/Buy");
    assert.equal(name.props.Font, theme.font.body);
    assert.equal(value.props.Font, "RobotoMono");
    assert.deepEqual([buy.class, buy.props.Text, buy.props.BackgroundColor3], ["TextButton", "[ BUY ]", theme.color.secondary]);
    // The rule right after the row, 1 px in the rule colour.
    const rule = nodes.find((n) => n.parent === row.parent && n.attrs.GaxiaKit === "ItemGrid/Rule" && n.props.LayoutOrder === row.props.LayoutOrder + 1);
    assert.deepEqual([rule.props.Size, rule.props.BackgroundColor3], [[1, 0, 0, 1], theme.colors.rule]);
  }
  assert.deepEqual(rows.map((r) => under(nodes, r.id).find((n) => n.attrs.GaxiaKit === "ItemGrid/Name").props.Text), ["LANTERN", "ROPE", "FUSE"]);
  assert.deepEqual(checkScreenRoot(nodes).map((i) => `${i.code} ${i.id} ${i.detail}`), []);
});

test("a ledger value is the price zero-padded to 4 digits and the currency in capitals (40 Coins -> 0040 COINS)", () => {
  const { nodes } = build(shopOf([{ name: "Lantern", price: 40, currency: "Coins" }, { name: "Rope", price: 12500, currency: "Gems" }, { name: "Fuse", price: 7 }]));
  assert.deepEqual(tagged(nodes, "ItemGrid/Value").map((n) => n.props.Text), ["0040 COINS", "12500 GEMS", "0007"]);
  // Elsewhere prices keep their grouping.
  const gacha = build(shopOf([{ name: "Lantern", price: 1200, currency: "Coins" }]), "gacha-gold");
  assert.equal(tagged(gacha.nodes, "ItemGrid/Price")[0].props.Text, "1,200 Coins");
});

// Every row lies inside the ledger's window or wholly below it (none is cut), on screen s.
function wholeRows(nodes, s) {
  const out = layout(nodes, s);
  const [ledger] = tagged(nodes, "ItemGrid/Ledger");
  const w = out.rects.get(ledger.id);
  const rows = rowsOf(nodes).map((r) => out.rects.get(r.id));
  for (const r of rows) assert.ok(r.b <= w.b + 1e-6 || r.t >= w.b - 1e-6, `${s.name}: a row is cut by the window (${r.t}-${r.b} vs ${w.b})`);
  return { ledger, w, rows };
}

test("five items need two columns in a shop panel and all five rows are on screen with no scroll on every screen", () => {
  const { nodes, kit } = build(shopOf(goods(5)));
  const [ledger] = tagged(nodes, "ItemGrid/Ledger");
  assert.notEqual(ledger.class, "ScrollingFrame");
  assert.equal([...kit.grids.values()][0].cols, 2);
  for (const s of SCREENS) {
    const { w, rows } = wholeRows(nodes, s);
    for (const r of rows) assert.ok(r.b <= w.b + 1e-6, `${s.name}: a row is below the window`);
    assert.equal(new Set(rows.map((r) => Math.round(r.l))).size, 2, `${s.name}: two columns`);
  }
  // Filled down the first column: Lantern, Rope, Fuse, then Battery, Med Kit.
  const rects = layout(nodes, REF).rects;
  const x = (name) => rects.get(rowNamed(nodes, name).id).l;
  assert.ok(x("Lantern") === x("Rope") && x("Rope") === x("Fuse") && x("Battery") > x("Fuse") && x("MedKit") === x("Battery"));
  assert.deepEqual(checkScreenRoot(nodes).map((i) => `${i.code} ${i.id} ${i.detail}`), []);
});

test("twelve items scroll in two columns and the window ends under a whole row", () => {
  const { nodes, kit } = build(shopOf(goods(12)));
  const [ledger] = tagged(nodes, "ItemGrid/Ledger");
  assert.equal(ledger.class, "ScrollingFrame");
  assert.equal([...kit.grids.values()][0].cols, 2);
  for (const s of SCREENS) {
    const { w, rows } = wholeRows(nodes, s);
    assert.ok(rows.some((r) => r.t >= w.b - 1e-6), `${s.name}: some rows wait below`);
    // No empty strip: under the last whole row there is less than half a row before the window ends.
    const shown = rows.filter((r) => r.b <= w.b + 1e-6);
    const strip = w.b - Math.max(...shown.map((r) => r.b));
    assert.ok(strip >= 0 && strip < (rows[0].b - rows[0].t) / 2, `${s.name}: ${strip} px under the last whole row`);
  }
  assert.deepEqual(checkScreenRoot(nodes).map((i) => `${i.code} ${i.id} ${i.detail}`), []);
});

test("an After Hours ListRow run is a ledger too, its action a tape and its subtitle the caption", () => {
  const { nodes, theme } = build({ use: "Panel", name: "Jobs", title: "Jobs", content: [
    { use: "ListRow", title: "Fix the fuse box", subtitle: "Floor 2", value: "1/3", action: { label: "Go" } },
    { use: "ListRow", title: "Find the key", value: "0/1" }] });
  const rows = tagged(nodes, "ListRow/Row");
  assert.equal(rows.length, 2);
  assert.ok(rows.every((r) => r.props.BackgroundTransparency === 1), "clear rows");
  assert.equal(nodes.filter((n) => rows.some((r) => n.parent === r.id) && n.class === "UIStroke").length, 0);
  assert.equal(tagged(nodes, "ListRow/Rule").length, 2);
  const first = under(nodes, rows[0].id);
  assert.equal(first.find((n) => n.attrs.GaxiaKit === "ListRow/Title").props.Text, "FIX THE FUSE BOX");
  const sub = first.find((n) => n.attrs.GaxiaKit === "ListRow/Subtitle");
  assert.deepEqual([sub.props.Text, sub.props.TextColor3], ["FLOOR 2", theme.color.textDim]); // DESIGN.md: captions are capitals (round 2, step 10)
  assert.equal(first.find((n) => n.attrs.GaxiaKit === "ListRow/Value").props.Font, "RobotoMono");
  const action = first.find((n) => n.attrs.GaxiaKit === "ListRow/Action");
  assert.deepEqual([action.class, action.props.Text], ["TextButton", "[ GO ]"]);
  assert.deepEqual(checkScreenRoot(nodes).map((i) => `${i.code} ${i.id} ${i.detail}`), []);
});

test("owned shows a residue OWNED chip instead of the tape; locked dims the label", () => {
  const { nodes, theme } = build(shopOf([{ name: "Lantern", price: 40, state: "owned" }, { name: "Rope", price: 10, state: "locked" }, { name: "Fuse", price: 5 }]));
  const row = (name) => under(nodes, rowNamed(nodes, name).id);
  const owned = row("Lantern");
  assert.equal(owned.filter((n) => n.attrs.GaxiaKit === "ItemGrid/Buy").length, 0);
  const chip = owned.find((n) => n.attrs.GaxiaKit === "ItemGrid/State");
  assert.deepEqual([chip.props.Text, chip.props.BackgroundColor3, chip.props.TextColor3], ["OWNED", theme.color.chip, theme.color.textDim]);
  const locked = row("Rope");
  assert.equal(locked.find((n) => n.attrs.GaxiaKit === "ItemGrid/Name").props.TextColor3, theme.color.textDim);
  const tape = locked.find((n) => n.attrs.GaxiaKit === "ItemGrid/State");
  assert.deepEqual([tape.class, tape.props.Text, tape.props.BackgroundColor3, tape.props.TextColor3, tape.props.AutoButtonColor], ["TextButton", "[ LOCKED ]", theme.color.chip, theme.color.textDim, false]);
  assert.deepEqual(checkScreenRoot(nodes).map((i) => `${i.code} ${i.id} ${i.detail}`), []);
});

// Round 2, step 8: Candy Night and Gacha Gold stretch a column of Buttons to the body; After Hours tapes are cut to length.
test("After Hours tapes in a column keep their character-cut widths", () => {
  const { nodes, kit } = build({ use: "Panel", name: "Pause", title: "Paused", content: [{ use: "Group", direction: "column", content: [
    { use: "Button", label: "Resume", style: "primary" }, { use: "Button", label: "Settings" }, { use: "Button", label: "Quit", style: "danger" }] }, { use: "Text", text: "Night 3" }] });
  const out = layout(nodes, REF);
  for (const [name, label, style] of [["ResumeButton", "Resume", "primary"], ["SettingsButton", "Settings", "secondary"], ["QuitButton", "Quit", "danger"]]) {
    const r = out.rects.get(nodes.find((n) => n.name === name).id);
    const m = Button.measure({ use: "Button", label, style, at: "x" }, kit, 1000);
    assert.ok(Math.abs(r.r - r.l - m.w) < 0.05, `${name}: ${r.r - r.l} px, its tape is ${m.w}`);
  }
  // Fix round 3, step 7: with [ BACK ] in a footer this body scrolled; the close now folds into the header.
  assert.deepEqual(kit.fixed, ["Pause: [ BACK ] in the header, so the body shows without scrolling"]);
});

// Round 2, step 13 (DESIGN.md "Iconography: None"): After Hours uses words, so a spec's icons are left out (said once),
// and a Marker with only an icon is a spec error asking for a label.
test("After Hours leaves every icon out (buttons, rows, items, markers) and says so once", async () => {
  const { compileMarker } = await import("../lib/uikit/components/marker.mjs");
  const { nodes, kit } = build({ use: "Panel", name: "Jobs", title: "Jobs", content: [
    { use: "ListRow", title: "Fix the fuse", icon: "⚡", value: "1/3" },
    { use: "ListRow", title: "Find the key", icon: "🔑", value: "0/1" },
    { use: "Button", label: "Go", icon: "!", style: "primary" }] });
  assert.deepEqual(nodes.filter((n) => /\/(Glyph|Icon|IconHolder|Image|Token)$/.test(n.attrs?.GaxiaKit ?? "")).map((n) => n.id), []);
  assert.ok(nodes.filter((n) => n.class === "TextButton").every((n) => !n.props.Text.includes("!")), "no glyph in a label");
  assert.deepEqual(kit.fixed.filter((f) => /^icons left out/.test(f)), ["icons left out: After Hours uses words"]);
  const shop = build({ use: "Panel", name: "Shop", title: "Supply", content: [{ use: "ItemGrid", items: [{ name: "Torch", icon: "🔥", price: 5, currency: "Coins" }] }] });
  assert.ok(!shop.nodes.some((n) => /\/(Glyph|Icon|Image)$/.test(n.attrs?.GaxiaKit ?? "")));
  const theme = loadTheme("after-hours");
  const mk = makeKit(theme);
  const board = { path: "Workspace.Shop", class: "Part", attach: "Workspace.Shop", pos: [0, 2, 0], rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], size: [8, 4, 1], top: 4 };
  const marker = compileMarker(validate({ use: "Marker", adornee: "Workspace.Shop", label: "EXIT", icon: "!" }, theme).nodes[0], board, mk);
  assert.ok(!marker.nodes.some((n) => n.attrs?.GaxiaKit === "Marker/Glyph"));
  assert.deepEqual(mk.fixed, ["icons left out: After Hours uses words"]);
  const only = validate({ use: "Marker", adornee: "Workspace.Shop", icon: "!" }, theme).errors.map((e) => [e.at, e.problem, e.fix]);
  assert.deepEqual(only, [["spec.icon", "After Hours markers need a label (icons are left out)", "give the Marker a label (8 characters at most)"]]);
});

// Fix round 3, step 7 (H01, held-out): 8 supplies need 2 columns of 4 rows; the window showed 3 rows (6 of 8) because the
// footer holding only [ BACK ] took a tape's height and a gap. When the close is alone in the footer and the list would
// scroll, [ BACK ] sits at the header's right (a theme deviation) and a shop window may take 0.96 of the screen.
test("H01 (8 items, after-hours): every ledger row is whole inside the body at scroll 0 on every screen (no row below the window), and the [ BACK ] tape is at the header's right", () => {
  const { nodes, kit } = build(H01_target1_b0.spec[0]);
  const [ledger] = tagged(nodes, "ItemGrid/Ledger");
  assert.notEqual(ledger.class, "ScrollingFrame");
  assert.equal([...kit.grids.values()][0].cols, 2);
  assert.equal(tagged(nodes, "Panel/Footer").length, 0, "no footer");
  const [close] = tagged(nodes, "Panel/Close");
  const [header] = tagged(nodes, "Panel/Header");
  assert.equal(close.parent, header.id);
  assert.equal(close.props.Text, "[ BACK ]");
  for (const s of SCREENS) {
    const { w, rows } = wholeRows(nodes, s);
    assert.equal(rows.length, 8);
    for (const r of rows) assert.ok(r.b <= w.b + 1e-6, `${s.name}: a row is below the window`);
    const rects = layout(nodes, s).rects, c = rects.get(close.id), h = rects.get(header.id), t = rects.get(tagged(nodes, "Panel/Title")[0].id);
    assert.ok(Math.abs(c.r - h.r) < 0.5 && c.l >= t.r, `${s.name}: [ BACK ] at the header's right, after the title`);
  }
  assert.ok(kit.fixed.some((f) => /\[ BACK \] in the header/.test(f)), JSON.stringify(kit.fixed));
  assert.deepEqual(checkScreenRoot(nodes).map((i) => `${i.code} ${i.id} [${i.screens}] ${i.detail}`), []);
});

test("a Panel whose footer holds more than the close keeps the footer", () => {
  const { nodes } = build({ use: "Panel", name: "Shop", title: "Supply", close: true, content: [{ use: "ItemGrid", items: goods(12) }, { use: "Button", label: "Restock" }] });
  const [close] = tagged(nodes, "Panel/Close");
  assert.ok(tagged(nodes, "Panel/Footer").some((f) => f.id === close.parent), "[ BACK ] in the footer");
  assert.deepEqual(checkScreenRoot(nodes).map((i) => `${i.code} ${i.id} ${i.detail}`), []);
});

test("a close-only footer stays a footer when the body doesn't scroll", () => {
  for (const spec of [shopOf(goods(5)), { use: "Panel", name: "Note", title: "Note", content: [{ use: "Text", text: "Stay close" }] }]) {
    const { nodes, kit } = build({ ...spec, close: true });
    const [close] = tagged(nodes, "Panel/Close");
    assert.ok(tagged(nodes, "Panel/Footer").some((f) => f.id === close.parent), `${spec.name}: [ BACK ] in the footer`);
    assert.ok(!kit.fixed.some((f) => /BACK/.test(f)), spec.name);
  }
});
