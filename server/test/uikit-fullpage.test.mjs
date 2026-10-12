import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTheme, listThemes } from "../lib/uikit/theme.mjs";
import { makeKit } from "../lib/uikit/components/kit.mjs";
import { compilePanel } from "../lib/uikit/components/panel.mjs";
import { validate } from "../lib/uikit/validate.mjs";
import { checkScreenRoot, SCREENS } from "../lib/uikit/verify.mjs";
import { layout } from "../lib/uikit/layout.mjs";
import { lintNotes } from "./uikit-helpers.mjs";

// A2 §2: inside a full page, content grows with the screen only up to the window cap (the theme's windowGrow: 2.25x,
// After Hours 3x since round 2), as in a window; the space a bigger screen adds goes to more columns and more rows.
// A page with short content is the largest window.
const THEMES = listThemes();
const growOf = (th) => loadTheme(th).layout.windowGrow;
// The ItemGrid's root: cards in a scrolling grid, or After Hours' hairline ledger (round 2, step 4).
const GRID_TAG = (th) => (loadTheme(th).layout.shop === "ledger" ? "ItemGrid/Ledger" : "ItemGrid/ItemGrid");
// What fills a page's body: the ledger itself, or (round 2, step 5) a well holding the cards' whole-row window.
const WELL_TAG = (th) => (loadTheme(th).layout.shop === "ledger" ? "ItemGrid/Ledger" : "ItemGrid/Well");
// A theme whose shop has a detail pane (Candy Night, round 2, step 9) draws a shop as its shop modal at any size: it
// never fills a page.
const PAGE_SHOP = (th) => loadTheme(th).layout.shop !== "detail";
const REF = SCREENS.find((s) => s.name === "phone_small");
const HD = SCREENS.find((s) => s.name === "desktop_hd");
const items = (n) => Array.from({ length: n }, (_, i) => ({ name: `Item ${i + 1}`, price: (i + 1) * 10, currency: "Coins" }));
const shop = (n, extra = {}) => ({ use: "Panel", name: "Shop", title: "Armory", size: "full", ...extra, content: [{ use: "ItemGrid", items: items(n) }] });
const tabbed = (n) => ({ use: "Panel", name: "Shop", title: "Armory", size: "full", content: [{ use: "Tabs", tabs: ["Weapons", "Armour", "Pets"] }, { use: "ItemGrid", items: items(n) }] });
const claimRows = (n) => ({ use: "Panel", name: "Quests", title: "Quests", size: "full",
  content: Array.from({ length: n }, (_, i) => ({ use: "ListRow", title: `Quest ${i + 1}`, value: `${i}/5`, action: { label: "Claim" } })) });
const dialog = { use: "Panel", name: "Leave", title: "Leave?", size: "full", backdrop: "dim", content: [
  { use: "Text", text: "Leave the game?" },
  { use: "Group", content: [{ use: "Button", label: "Stay", style: "primary" }, { use: "Button", label: "Leave", style: "danger" }] }] };

function build(spec, theme = "after-hours") {
  const t = loadTheme(theme);
  const v = validate(spec, t);
  assert.deepEqual(v.errors, [], JSON.stringify(v.errors));
  const kit = makeKit(t);
  return { ...compilePanel(v.nodes[0], kit), kit, theme: t };
}
const tagged = (nodes, tag) => nodes.filter((n) => n.attrs?.GaxiaKit === tag);
const size = (r) => [r.r - r.l, r.b - r.t];
const near = (a, b, eps = 0.01) => Math.abs(a - b) <= eps;

test("a full page with short content is the largest window: it stops at its theme's window growth", () => {
  for (const th of THEMES) {
    const GROW = growOf(th);
    for (const spec of [dialog, { use: "Panel", name: "Note", title: "Update", size: "full", content: [{ use: "Text", text: "New maps this week" }] }]) {
      const { nodes } = build(spec, th);
      const id = `${spec.name}.Screen.Panel`;
      const [w0, h0] = size(layout(nodes, REF).rects.get(id));
      const [w, h] = size(layout(nodes, HD).rects.get(id));
      assert.ok(near(w, w0 * GROW) && near(h, h0 * GROW), `${th} ${spec.name}: ${w}x${h} vs ${w0}x${h0}`);
    }
  }
});

test("a full page of rows fills the screen; its rows and their buttons stop at the window growth", () => {
  for (const th of THEMES) {
    const GROW = growOf(th);
    const { nodes } = build(claimRows(8), th);
    const ref = layout(nodes, REF), hd = layout(nodes, HD);
    const panel = hd.rects.get("Quests.Screen.Panel");
    assert.ok(panel.r - panel.l > 1700, `${th}: the page is ${panel.r - panel.l} px wide`);
    for (const n of [...tagged(nodes, "ListRow/Row"), ...tagged(nodes, "ListRow/Action")]) {
      const [w0, h0] = size(ref.rects.get(n.id)), [w, h] = size(hd.rects.get(n.id));
      assert.ok(w <= w0 * GROW + 0.01 && h <= h0 * GROW + 0.01, `${th} ${n.id}: ${w}x${h} vs ${w0}x${h0}`);
    }
    // The body takes the height the header (and a footer) leave: the last of them ends where the page's padding begins.
    const body = hd.rects.get("Quests.Screen.Panel.Body");
    assert.equal(nodes.find((n) => n.parent === "Quests.Screen.Panel.Body" && n.class === "UIFlexItem")?.name, "Flex", `${th}: the body's UIFlexItem`);
    const last = tagged(nodes, "Panel/Panel")[0];
    const pad = nodes.find((n) => n.parent === last.id && n.class === "UIPadding").props.PaddingBottom[0] * (panel.b - panel.t);
    const footer = tagged(nodes, "Panel/Footer");
    const end = footer.length ? hd.rects.get(footer.at(-1).id).b : body.b;
    if (footer.length) assert.ok(body.b < hd.rects.get(footer[0].id).t, `${th}: the footer is under the body`);
    assert.ok(near(end, panel.b - pad, 0.05), `${th}: the body or footer ends at ${end}, the page's padding at ${panel.b - pad}`);
  }
});

test("a full shop's cards stop at the window growth, so a bigger screen shows more columns, centred, and the well takes the rest", () => {
  for (const th of THEMES.filter(PAGE_SHOP)) {
    const GROW = growOf(th);
    const { nodes } = build(shop(40), th);
    if (GRID_TAG(th) === "ItemGrid/Ledger") {
      // A ledger's columns stop at the window growth, centred in the well, and the well takes the rest.
      const ref = layout(nodes, REF), hd = layout(nodes, HD);
      const cols = tagged(nodes, "ItemGrid/Column").map((c) => [size(ref.rects.get(c.id))[0], hd.rects.get(c.id)]);
      for (const [w0, r] of cols) assert.ok(r.r - r.l <= w0 * GROW + 0.01, `${th}: a column is ${r.r - r.l} px wide, ${(r.r - r.l) / w0}x`);
      const ledger = tagged(nodes, "ItemGrid/Ledger")[0];
      const grid = hd.rects.get(ledger.id);
      const pad = nodes.find((n) => n.parent === ledger.id && n.class === "UIPadding").props.PaddingLeft[0] * (grid.r - grid.l);
      assert.ok(near(cols[0][1].l - grid.l - pad, grid.r - pad - cols.at(-1)[1].r, 0.05), `${th}: the columns aren't centred`);
      assert.ok(near(grid.b, hd.rects.get("Shop.Screen.Panel.Body").b, 0.05), `${th}: the ledger ends at ${grid.b}`);
      continue;
    }
    const cards = tagged(nodes, "ItemGrid/Card");
    const cols = (out) => cards.filter((c) => near(out.rects.get(c.id).t, out.rects.get(cards[0].id).t)).length;
    const ref = layout(nodes, REF), hd = layout(nodes, HD);
    const [w0] = size(ref.rects.get(cards[0].id)), [w] = size(hd.rects.get(cards[0].id));
    assert.ok(w <= w0 * GROW + 0.01, `${th}: a card is ${w} px wide, ${w / w0}x`);
    // A theme that grows 3x (After Hours) reaches 1080p (3x the reference screen) still at its cap: the same columns.
    if (GROW < Math.min(HD.w / REF.w, HD.h / REF.h)) assert.ok(cols(hd) > cols(ref), `${th}: ${cols(hd)} columns at 1080p, ${cols(ref)} at 640x360`);
    else assert.equal(cols(hd), cols(ref), th);
    const grid = hd.rects.get(tagged(nodes, "ItemGrid/ItemGrid")[0].id);
    const row = cards.slice(0, cols(hd)).map((c) => hd.rects.get(c.id));
    const pad = nodes.find((n) => n.parent === tagged(nodes, "ItemGrid/ItemGrid")[0].id && n.class === "UIPadding").props.PaddingLeft[0] * (grid.r - grid.l);
    assert.ok(near(row[0].l - grid.l - pad, grid.r - pad - row.at(-1).r, 0.05), `${th}: the cards aren't centred`);
    // Round 2, step 5: the well takes the rest; the grid's window inside it ends under a whole row of cards.
    const body = hd.rects.get("Shop.Screen.Panel.Body"), well = hd.rects.get(tagged(nodes, "ItemGrid/Well")[0].id);
    assert.ok(near(well.b, body.b, 0.05), `${th}: the well ends at ${well.b}, the body at ${body.b}`);
    assert.ok(cards.every((c) => { const r = hd.rects.get(c.id); return r.b <= grid.b + 0.01 || r.t >= grid.b - 0.01; }), `${th}: a card is cut at ${grid.b}`);
  }
});

test("in a page that fills, the header stops at the window growth and the close button keeps its shape", () => {
  for (const th of THEMES) {
    const GROW = growOf(th);
    const { nodes } = build(shop(24), th);
    const ref = layout(nodes, REF), hd = layout(nodes, HD);
    const [, h0] = size(ref.rects.get("Shop.Screen.Panel.Header")), [, h] = size(hd.rects.get("Shop.Screen.Panel.Header"));
    // A shop modal never fills (Candy Night): it grows like a picture, past windowGrow on a big screen (12c).
    const fills = nodes.some((n) => n.class === "UIFlexItem");
    const [pw0] = size(ref.rects.get("Shop.Screen.Panel")), [pw] = size(hd.rects.get("Shop.Screen.Panel"));
    assert.ok(h <= h0 * (fills ? GROW : pw / pw0) + 0.01, `${th}: the header is ${h} px tall, ${h / h0}x`);
    // The header and the rule run the page's width; the rule stops at 2.25x its height.
    const body = hd.rects.get("Shop.Screen.Panel.Body");
    assert.ok(near(size(hd.rects.get("Shop.Screen.Panel.Header"))[0], body.r - body.l, 0.05), `${th}: the header spans the page`);
    const [rule] = tagged(nodes, "Panel/Rule");
    if (rule) {
      const [rw, rh] = size(hd.rects.get(rule.id)), [, rh0] = size(ref.rects.get(rule.id));
      assert.ok(near(rw, body.r - body.l, 0.05) && rh <= rh0 * GROW + 0.01, `${th}: the rule is ${rw}x${rh}`);
    }
    const close = tagged(nodes, "Panel/Close")[0];
    if (!close) continue;
    const [cw0, ch0] = size(ref.rects.get(close.id)), [cw, ch] = size(hd.rects.get(close.id));
    assert.ok(near(cw / ch, cw0 / ch0, 0.01), `${th}: the close button is ${cw}x${ch}, was ${cw0}x${ch0}`);
  }
});

test("a page that fills is the reference page less its margin, on every screen, whatever it holds", () => {
  for (const th of THEMES) {
    // A Button after the rows, and Tabs over the grid, are where P1b's cut windows would shorten the page.
    const rowsAndButton = claimRows(7);
    rowsAndButton.content.push({ use: "Button", label: "Claim all", style: "secondary" });
    const shops = PAGE_SHOP(th) ? [shop(40), shop(24), tabbed(24)] : [];
    for (const spec of [claimRows(8), rowsAndButton, ...shops]) { // round 2, step 7: a few items don't fill
      const { nodes, kit } = build(spec, th);
      const id = `${spec.name}.Screen.Panel`;
      const m = kit.gap("s");
      for (const s of SCREENS) {
        const [w, h] = size(layout(nodes, s).rects.get(id));
        const k = Math.min(s.w / REF.w, s.h / REF.h);
        assert.ok(near(w, (REF.w - 2 * m) * k, 0.05) && near(h, (REF.h - 2 * m) * k, 0.05), `${th} ${spec.name} ${s.name}: ${w}x${h}`);
      }
    }
  }
});

test("in a page that fills, a capped component keeps its reference shape on every screen", () => {
  for (const th of THEMES) {
    const { nodes } = build(claimRows(8), th);
    const ref = layout(nodes, REF);
    for (const s of SCREENS) {
      const out = layout(nodes, s);
      for (const n of [...tagged(nodes, "ListRow/Rows"), ...tagged(nodes, "ListRow/Row")]) {
        const [w0, h0] = size(ref.rects.get(n.id)), [w, h] = size(out.rects.get(n.id));
        assert.ok(near(w / h, w0 / h0, 0.01), `${th} ${s.name} ${n.id}: ${w}x${h}, was ${w0}x${h0}`);
      }
    }
  }
});

test("a Button in a page that fills stops at the window growth and keeps its 44 px floor", () => {
  for (const th of THEMES) {
    const GROW = growOf(th);
    const spec = claimRows(7); // seven rows still scroll, and content holds at most 8 entries
    spec.content.push({ use: "Button", label: "Claim all", style: "secondary" });
    const { nodes } = build(spec, th);
    const btn = nodes.find((n) => n.name === "ClaimAllButton"); // in the body, or in After Hours' footer
    const limit = nodes.filter((n) => n.parent === btn.id && n.class === "UISizeConstraint");
    assert.equal(limit.length, 1, `${th}: one UISizeConstraint`);
    assert.deepEqual(limit[0].props.MinSize, [44, 44]);
    const [w0, h0] = size(layout(nodes, REF).rects.get(btn.id)), [w, h] = size(layout(nodes, HD).rects.get(btn.id));
    assert.ok(near(w, w0 * GROW) && near(h, h0 * GROW), `${th}: ${w}x${h} vs ${w0}x${h0}`);
  }
});

test("in a page that fills, the area that fills is a well: a scrolling window drawn in the theme's track colour", () => {
  // No top inset: AutomaticCanvasSize leaves a Scale UIPadding out of the canvas, so the grid's last row would be cut
  // (probe 2026-10-05). The content meets the well's top and bottom edges, which lint allows along the scroll axis.
  for (const th of THEMES) {
    for (const [spec, tag] of [...(PAGE_SHOP(th) ? [[shop(40), WELL_TAG(th)]] : []), [claimRows(8), "Panel/Body"]]) { // a page fills only when it scrolls (round 2, step 7)
      const { nodes, theme } = build(spec, th);
      const [well] = tagged(nodes, tag);
      // A card grid's well holds its scrolling window (round 2, step 5); a ledger or a body of rows is the window.
      const window = well.class === "Frame" ? nodes.find((n) => n.parent === well.id && n.class === "ScrollingFrame") : well;
      assert.equal(window?.class, "ScrollingFrame", `${th} ${tag}`);
      assert.equal(window.props.ScrollingDirection, "Y", `${th} ${tag}`);
      // The role well, else track (round 2, step 10: After Hours' track is the rule grey; its well stays ink).
      assert.equal(well.props.BackgroundColor3, theme.color.well, `${th} ${tag}: the well's colour`);
      assert.equal(well.props.BackgroundTransparency, 0, `${th} ${tag}: the well is drawn`);
    }
  }
});

// Round 2, step 2: a pill corner on a big ScrollingFrame drew an oval behind Candy Night grids (dev-r1 D02).
test("in a page that fills, the well's corner is the theme's card radius in px, never a Scale radius", () => {
  for (const th of THEMES) {
    for (const [spec, tag] of [...(PAGE_SHOP(th) ? [[shop(40), WELL_TAG(th)]] : []), [claimRows(8), "Panel/Body"]]) {
      const { nodes, theme } = build(spec, th);
      const [well] = tagged(nodes, tag);
      const corner = nodes.find((n) => n.parent === well.id && n.class === "UICorner");
      if (theme.corner.card === 0) assert.equal(corner, undefined, `${th} ${tag}`);
      else assert.deepEqual(corner?.props.CornerRadius, [0, theme.corner.card], `${th} ${tag}`);
    }
  }
});

test("a window's ItemGrid stays clear: only a page that fills draws a well", () => {
  for (const th of THEMES) {
    const { nodes } = build({ ...shop(6), size: "large" }, th);
    assert.equal(tagged(nodes, GRID_TAG(th))[0].props.BackgroundTransparency, 1, th);
  }
});

const SPECS = {
  full_claim_rows: claimRows(8),
  full_few_rows: claimRows(2),
  full_dialog: dialog,
  full_few_items: shop(3),
  full_tabs_many: tabbed(24),
};
for (const th of THEMES) {
  for (const [name, spec] of Object.entries(SPECS)) {
    test(`${th} ${name}: no errors, no lint issue on any screen, no lint note`, () => {
      const out = build(spec, th);
      assert.deepEqual(out.kit.errors, []);
      assert.deepEqual(checkScreenRoot(out.nodes).map((i) => `${i.code} ${i.id} [${i.screens}] ${i.detail}`), []);
      assert.deepEqual(lintNotes(out.nodes), []);
    });
  }
}

// Round 2, step 7 (dev-r1 cause 3b): a full page with a handful of items left the lower half of the page empty.
test("a full page with five items doesn't fill: its body ends under its cards (no more than one row gap of empty body below them) on every screen", () => {
  for (const th of THEMES) {
    const GROW = growOf(th);
    const { nodes, kit } = build(shop(5), th);
    assert.deepEqual(kit.errors, [], th);
    const ref = layout(nodes, REF).rects.get("Shop.Screen.Panel");
    for (const s of SCREENS) {
      const out = layout(nodes, s);
      const body = out.rects.get("Shop.Screen.Panel.Body");
      const k = Math.min(s.w / REF.w, s.h / REF.h, GROW);
      // The cards (or an After Hours ledger's rows and rules) as laid out; the lowest one's bottom.
      const end = Math.max(...nodes.filter((n) => ["ItemGrid/Card", "ItemGrid/Row", "ItemGrid/Rule"].includes(n.attrs?.GaxiaKit)).map((n) => out.rects.get(n.id).b));
      assert.ok(end <= body.b + 0.05 && body.b - end <= 13 * k + 0.05, `${th} ${s.name}: ${body.b - end} px of body under the last item`);
      // The largest window: it grows like a picture, by at least the screen's factor and at most the theme's window growth
      // (to 1e-4: a Candy shop at the full page's height is a rounded Scale tall on the reference screen, 0.002 px short).
      const p = out.rects.get("Shop.Screen.Panel");
      const g = (p.r - p.l) / (ref.r - ref.l);
      assert.ok(near((p.b - p.t) / (ref.b - ref.t), g, 1e-3) && g >= k - 1e-5 && g <= GROW + 1e-4, `${th} ${s.name}: the page grew ${g}x`);
    }
  }
});

// Fix round 3, step 9 (H03 target-2): a Candy Night shop (detail pane) ignored "size": "full" and stayed the 0.82 modal.
// It is now the full page's width and height at most, still a window: the pane keeps 34%, the cap holds, nothing fills.
import { H03_target2_b1 } from "./uikit-heldout-specs.mjs";

const wholeCards = (nodes, s) => {
  const out = layout(nodes, s);
  const [grid] = tagged(nodes, "ItemGrid/ItemGrid");
  const w = out.rects.get(grid.id);
  return tagged(nodes, "ItemGrid/Card").map((c) => out.rects.get(c.id)).filter((r) => r.t >= w.t - 1e-6 && r.b <= w.b + 1e-6).length;
};

test("a full Candy shop is the full page wide (640 - 2 x margin ref px) and tall at most, with the pane at 34% and the window capped at windowGrow or more (12c: it grows on big screens for more cards, within 90% of 1080); it never fills (no UIFlexItem)", () => {
  const { nodes, kit, theme } = build(H03_target2_b1.spec[0], "candy-night");
  assert.deepEqual(kit.errors, []);
  const m = kit.gap("s");
  const id = "PetShop.Screen.Panel";
  const p = layout(nodes, REF).rects.get(id);
  assert.ok(near(p.r - p.l, REF.w - 2 * m, 0.05), `the window is ${p.r - p.l} px wide on the reference screen`);
  assert.ok(p.b - p.t <= REF.h - 2 * m + 0.05, `the window is ${p.b - p.t} px tall`);
  const cap = nodes.find((n) => n.parent === id && n.class === "UISizeConstraint");
  assert.ok(cap, "the window keeps its UISizeConstraint");
  const GROW = theme.layout.windowGrow;
  assert.ok(cap.props.MaxSize[0] >= (REF.w - 2 * m) * GROW - 0.05, `MaxSize ${cap.props.MaxSize}`);
  const hd = layout(nodes, SCREENS.find((s) => s.name === "desktop_hd")).rects.get(id);
  assert.ok(hd.b - hd.t <= 0.9 * 1080 + 0.5, `the window is ${hd.b - hd.t} px tall at 1920x1080`);
  assert.deepEqual(nodes.filter((n) => n.class === "UIFlexItem").map((n) => n.id), []);
  const [row] = tagged(nodes, "Shop/Row"), [pane] = tagged(nodes, "Shop/Pane");
  for (const s of SCREENS) {
    const out = layout(nodes, s);
    const r = out.rects.get(row.id), q = out.rects.get(pane.id);
    assert.ok(near((q.r - q.l) / (r.r - r.l), 0.34, 0.002), `${s.name}: the pane is ${(q.r - q.l) / (r.r - r.l)} of the row`);
  }
  assert.deepEqual(checkScreenRoot(nodes).map((i) => `${i.code} ${i.id} [${i.screens}] ${i.detail}`), []);
  assert.deepEqual(lintNotes(nodes), []);
});

test("a full Candy shop shows at least as many whole cards as the modal for the same items, and is wider on the reference screen", () => {
  const { size: _, ...modal } = H03_target2_b1.spec[0];
  const full = build(H03_target2_b1.spec[0], "candy-night").nodes, win = build(modal, "candy-night").nodes;
  for (const s of SCREENS) assert.ok(wholeCards(full, s) >= wholeCards(win, s), `${s.name}: ${wholeCards(full, s)} whole cards, the modal ${wholeCards(win, s)}`);
  const fw = layout(full, REF).rects.get("PetShop.Screen.Panel"), mw = layout(win, REF).rects.get("PetShop.Screen.Panel");
  assert.ok(fw.r - fw.l > mw.r - mw.l + 1, `full ${fw.r - fw.l} px, modal ${mw.r - mw.l} px`);
});
