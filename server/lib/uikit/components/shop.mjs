/**
 * server/lib/uikit/components/shop.mjs
 * The Candy Night shop (its DESIGN.md Layout "Shop modal", "Content row",
 * "Grid" and the detail rows): an ItemGrid drawn as a content row, a grid of
 * cards on the left and a static detail pane on the right. A card is an icon
 * stage, the item's name and a gold price pill (no Buy of its own); the
 * selected card (ItemGrid.selected, the first by default) wears a white ring.
 * The pane shows the selected item: its stage, name, rarity caption and the
 * screen's one primary Buy carrying the price (or the plain label under a gold
 * price pill when that is too long). Selecting another item needs a game
 * script, so the pane is static. A card's tags share a line at their design
 * size, else at their smallest, else take two lines; a name that doesn't fit
 * one line at its smallest wraps to two (TextWrapped), and then every card
 * keeps two lines for its name. Columns: of the counts (three down to one)
 * whose cards fit, the one that shows the most whole cards in the room (a tie
 * takes more); the stage grows or shrinks so the window holds as many whole
 * rows as the room allows (at least a STAGE_MIN stage each), and it scrolls;
 * on screens 1024 px and wider the cards stop growing before the window does
 * and the window may grow past windowGrow (itemgrid.mjs cardCap), so more
 * columns and rows show.
 * With `each` (an inventory) there is no pane: the grid takes the row and
 * every card ends with its own `buy` Button (Locked for a locked item). A
 * card's tags row is its price, then its state or badge.
 */
import { addPiece, scaleOf, nameOf, padding, list, r5 } from "./kit.mjs";
import { pascal } from "../nodes.mjs";
import { Button } from "./button.mjs";
import { rarityRole } from "../theme.mjs";
import { KEEP, ROW_GAP, ICON, GLYPH, CHIP_PAD, CHIP_INSET, ASSET, LOCK, STATE_LABEL, priceOf, tagChips, down5, roomOf, cardCap } from "./itemgrid.mjs";
import { drawIcon, drawToken, glyphOf, glyphText, tokensFor } from "./icon.mjs";

const PANE = 0.34; // the detail pane's share of the content row (DESIGN.md: 34%)
const MAX_COLS = 3; // card columns at the reference size (DESIGN.md: 3)
const STAGE_MIN = 36; // the smallest icon stage, reference px (81 px at 1080p)
const ART = 0.85; // the pane's icon, a share of its stage (DESIGN.md)
const BAR = 6; // scroll bar thickness, px

const tierName = (r) => `${r[0].toUpperCase()}${r.slice(1)}`;
const plainOf = (kit) => (kit.theme.color.plain ? "plain" : "secondary");

/** The Button an `each` card ends with: the grid's `buy` (drawn as the theme draws a secondary Button in a panel), or Locked. */
function actionOf(it, n, kit) {
  if (it.state === "locked") return { use: "Button", label: "Locked", icon: LOCK, style: plainOf(kit), at: `${n.at}.items` };
  return { use: "Button", label: n.buy, style: kit.theme.layout.buttons?.inPanel?.secondary ?? "secondary", at: `${n.at}.buy` };
}

/** The card at `cols` columns of a grid `cw` px wide (less its scroll bar), or the first thing that doesn't fit ({misfit}). */
function cardAt(cols, cw, items, n, kit) {
  const ring = kit.theme.stroke.card?.px ?? 2; // the rarity or selected ring, drawn inside the card
  const pad = (kit.sp.inset(ring) + 0.25) * (1 + 0.25 * kit.boost); // the touch inset inside the ring: cards stay small
  const gap = kit.gap("s", kit.skin.textStrokePx("title")); // the name's outline counts toward the gaps above and below it
  const gx = kit.gap("s");
  const w = (cw - gx * (cols - 1)) / cols;
  const inner = w - 2 * pad;
  const design = { name: kit.size("title"), price: kit.size("caption"), badge: kit.size("caption") };
  const least = { ...design, price: kit.theme.text.number.min, badge: kit.theme.text.caption.min }; // the chips' smallest sizes
  if (inner < STAGE_MIN) return { misfit: { at: n.at, what: "the cards" } };
  const rowW = (it, s) => {
    const cs = tagChips(it, kit, s);
    return cs.reduce((x, c) => x + c.w, 0) + gap * (cs.length - 1);
  };
  // A name on one line at its smallest size, else on two (then every card keeps two lines for its name).
  let nameLines = 1;
  for (const [i, it] of items.entries()) {
    if (!kit.fits("title", it.name, inner, design.name)) {
      if (!kit.fitsLines("title", it.name, inner, 2)) return { misfit: { at: `${n.at}.items[${i}].name`, what: `"${it.name}"`, role: "title", text: it.name, inner } };
      nameLines = 2;
    }
    const st = STATE_LABEL[it.state];
    if (st && kit.width("caption", st, least.badge) + 2 * CHIP_PAD > inner) return { misfit: { at: `${n.at}.items[${i}].state`, what: `the "${st}" chip` } };
    // Each chip fits a line of its own at its smallest size, at least.
    if (tagChips(it, kit, least).some((c) => c.w > inner)) return { misfit: { at: `${n.at}.items[${i}]`, what: `the price and ${st ? "state" : "badge"} of "${it.name}"` } };
    if (n.each) {
      const b = actionOf(it, n, kit);
      const padX = Math.max(kit.sp.inset(kit.skin.textStrokePx("button")), 0.75 * kit.size("button"));
      if (kit.width("button", b.label, kit.size("button")) + 2 * padX > inner) return { misfit: { at: b.at, what: `the "${b.label}" button` } };
    }
  }
  // The tags (the price, then a badge or state) share a line at their design size, else at their smallest; else every
  // card puts them on two lines, at the design size when each chip fits alone.
  const oneLine = (s) => items.every((it) => rowW(it, s) <= inner);
  const alone = (s) => items.every((it) => tagChips(it, kit, s).every((c) => c.w <= inner));
  const tagLines = oneLine(design) || oneLine(least) ? 1 : 2;
  const sizes = oneLine(design) || (tagLines === 2 && alone(design)) ? design : least;
  const ink = Math.max(kit.skin.textStrokePx("number"), kit.skin.textStrokePx("caption"));
  const chipH = kit.line(Math.max(sizes.price, sizes.badge)) + 2 * (kit.sp.inset(ink) + 0.25);
  const tags = items.some((it) => it.price !== undefined || it.badge || STATE_LABEL[it.state]);
  const nameH = nameLines * kit.line(sizes.name), tagsH = tagLines * chipH + (tagLines - 1) * gap;
  // Without the stage: padding, the gap under the stage, the name, the tags and (each) the action row.
  const fixedH = 2 * pad + gap + nameH + (tags ? gap + tagsH : 0) + (n.each ? gap + kit.sp.target : 0);
  return { cols, w, pad, gap, gx, inner, sizes, chipH, tags, nameLines, nameH, tagLines, tagsH, fixedH };
}

/** The pane for item `it` in a pane `w` px wide: its rows without the stage, and what the Buy says. */
function paneOf(it, n, kit, w) {
  const ring = 2;
  const pad = kit.pad("cardPad", ring);
  const inner = w - 2 * pad;
  const g = kit.gap("s", kit.skin.strokePx("primary"));
  const S = { name: kit.size("title"), cap: kit.size("caption"), price: kit.size("caption") };
  const price = priceOf(it);
  const st = STATE_LABEL[it.state];
  const locked = it.state === "locked";
  const plain = kit.theme.color.plain ? "plain" : "secondary";
  const priced = price === null ? n.buy : `${n.buy} ${price}`;
  const probe = { use: "Button", label: priced, style: "primary", at: `${n.at}.buy` };
  const padX = Math.max(kit.sp.inset(kit.skin.textStrokePx("button")), 0.75 * kit.size("button"));
  // The Buy carries the price; when that doesn't fit the pane at the button's design size, the plain label sits under a
  // gold price pill.
  const carries = st || locked || kit.width("button", priced, kit.size("button")) + 2 * padX <= inner;
  const buy = locked ? { use: "Button", label: "Locked", icon: LOCK, style: plain, at: `${n.at}.items` }
    : { ...probe, label: carries ? priced : n.buy };
  const ink = kit.skin.textStrokePx("number");
  const pill = !carries && price !== null ? { text: price, w: Math.min(inner, kit.width("number", price, S.price) + 2 * CHIP_PAD), h: kit.line(S.price) + 2 * (kit.sp.inset(ink) + 0.25) } : null;
  if (!kit.fits("title", it.name, inner, S.name)) kit.error(`${n.at}.items`, `"${it.name}" is too wide for the detail pane`, `shorten it to at most ${kit.maxChars("title", it.name, inner)} characters`);
  if (pill && !kit.fits("number", price, inner - 2 * CHIP_PAD, S.price)) kit.error(`${n.at}.items`, `the price "${price}" is too wide for the detail pane`, "shorten the currency");
  const tier = kit.theme.rarity && it.rarity ? it.rarity : null;
  const rows = [kit.line(S.name), ...(tier ? [kit.line(S.cap)] : []), ...(pill ? [pill.h] : []), kit.sp.target];
  const fixedH = 2 * pad + rows.reduce((s, x) => s + x, 0) + g * rows.length; // each row and the stage are g apart
  return { w, pad, inner, g, S, buy, pill, st, tier, fixedH };
}

export const Shop = {
  measure(n, kit, availW) {
    const items = n.items.slice(0, KEEP);
    const sb = BAR + 2; // the scroll bar's room on the grid's right
    const gC = n.each ? 0 : kit.gap("m"); // between the grid and the pane
    const paneW = n.each ? 0 : PANE * availW;
    const gridW = availW - paneW - gC;
    const cap = kit.opts.cols?.[n.at] ?? Infinity; // a repair: fewer columns than the last build
    const want = Math.min(cap, MAX_COLS);
    // Every column count whose cards fit, most first.
    const cards = [];
    let last = null;
    for (let cols = want; cols >= 1; cols--) {
      const c = cardAt(cols, gridW - sb, items, n, kit);
      last = c;
      if (!c.misfit) cards.push(c);
    }
    if (!cards.length) {
      const m = last.misfit;
      const fix = m.role ? `shorten it to at most ${kit.maxChars(m.role, m.text, m.inner)} characters` : "shorten it";
      kit.error(m.at, `${m.what} doesn't fit a card even in one column (${Math.floor(gridW - sb)} px)`, fix);
      return { w: availW, h: 0, k: 0, flex: true, minH: 0, failed: true };
    }
    const sel = Math.min(n.selected ?? 1, items.length) - 1;
    const pane = n.each ? null : paneOf(items[sel], n, kit, paneW);
    const paneMin = pane ? pane.fixedH + STAGE_MIN : 0;
    const minH = Math.max(Math.min(...cards.map((c) => c.fixedH + STAGE_MIN)), paneMin);
    // Under the last whole row the grid keeps `room` px for the cards' shadow (itemgrid.mjs roomOf). It comes out of the
    // stages, which may go up to room / k px under STAGE_MIN for it, so the room never costs a row.
    const room = roomOf(kit);
    /** Whole rows of `card` in a room `roomH` px tall (at least one), each with a stage of at least STAGE_MIN. */
    const rowsIn = (card, roomH) => Math.min(Math.ceil(items.length / card.cols), Math.max(1, Math.floor((roomH + ROW_GAP) / (card.fixedH + STAGE_MIN + ROW_GAP))));
    const shownBy = (card, roomH) => Math.min(items.length, rowsIn(card, roomH) * card.cols);
    /** The row in a room `roomH` px tall: the columns that show the most whole cards (a tie takes more), as many whole rows as fit, stages as big as the room allows. */
    const fit = (roomH) => {
      const card = cards.reduce((a, b) => (shownBy(b, roomH) > shownBy(a, roomH) ? b : a));
      const need = Math.ceil(items.length / card.cols);
      const k = rowsIn(card, roomH);
      const stage = Math.max(STAGE_MIN - room / k, Math.min(card.inner, (roomH - room - (k - 1) * ROW_GAP) / k - card.fixedH));
      const c = { ...card, stage, h: card.fixedH + stage };
      const gridH = k * c.h + (k - 1) * ROW_GAP + room;
      const h = Math.max(gridH, paneMin);
      return {
        w: availW, h, k: 0, flex: true, minH, fit, card: c, cols: c.cols, want: MAX_COLS, shown: k, rows: need, scroll: k < need,
        fewer: c.cols < cards[0].cols, // fewer columns than fit, so that more whole cards show
        gridH, gridW, paneW, gC, sb, items, sel, pane: pane && { ...pane, stage: Math.min(pane.inner, h - pane.fixedH) },
      };
    };
    return fit(Infinity);
  },
  /** f: {w, h, pw, ph, order, m}; m is what fit(room) gave the panel. */
  build(t, parent, n, kit, f) {
    const m = f.m;
    const name = nameOf(n, undefined, "", "ItemGrid");
    if (n.items.length > KEEP) {
      const rest = n.items.slice(KEEP).map((it) => it.name);
      const shown = rest.length > 3 ? `${rest.slice(0, 3).join(", ")}, +${rest.length - 3} more` : rest.join(", ");
      kit.leftOut.push({ what: rest.length === 1 ? `item ${KEEP + 1} (${shown})` : `items ${KEEP + 1}-${n.items.length} (${shown})`, why: `an ItemGrid holds at most ${KEEP} items` });
    }
    if (m.failed) return null;
    if (m.cols < MAX_COLS && !(kit.opts.cols?.[n.at] < MAX_COLS)) kit.fixed.push(`${name}: ${m.cols} column${m.cols > 1 ? "s" : ""} instead of ${MAX_COLS}, so ${m.fewer ? "more whole cards show" : "every name fits"}`);
    const c = m.card;
    const k = m.shown;
    const room = roomOf(kit);
    // The row is the grid's whole rows tall on every screen (cards Scale, row gaps Offset), unless the pane needs more.
    const byRows = m.gridH >= m.h;
    const row = addPiece(t, parent, "Frame", `${name}Row`, "Shop/Row", {
      Size: byRows ? [r5(f.w / f.pw), 0, r5((k * c.h + room) / f.ph), (k - 1) * ROW_GAP] : scaleOf(f.w, m.h, f.pw, f.ph), LayoutOrder: f.order ?? 0,
    }, kit.skin.clear());
    list(t, row, { vertical: false, gap: m.gC, along: f.w, h: "Left", v: "Top" });
    // Grid: the cards in whole rows, scrolling past them.
    const id = addPiece(t, row, "ScrollingFrame", name, "ItemGrid/ItemGrid", {
      Size: [r5(m.gridW / f.w), 0, ...(byRows ? [1, 0] : [r5((k * c.h + room) / m.h), (k - 1) * ROW_GAP])], LayoutOrder: 1,
      BackgroundTransparency: 1, BorderSizePixel: 0, ScrollBarThickness: BAR, VerticalScrollBarInset: "None", ScrollingDirection: "Y",
      AutomaticCanvasSize: "Y", CanvasSize: [0, 0, 0, 0], ScrollBarImageColor3: kit.theme.color.textDim,
    });
    // The canvas ends with the same room under its last row (Scale of the window, like the room in it).
    padding(t, id, { r: m.sb, b: room }, m.gridW, m.gridH);
    kit.grids.set(id, { at: n.at, cols: c.cols });
    const cw = m.gridW - m.sb;
    const grid = t.mod(id, "UIGridLayout", {
      CellSize: [down5(c.w / cw), 0, 0, 10000], CellPadding: [down5(c.gx / cw), 0, 0, ROW_GAP],
      FillDirection: "Horizontal", SortOrder: "LayoutOrder", HorizontalAlignment: "Left", VerticalAlignment: "Top",
    });
    t.mod(grid, "UIAspectRatioConstraint", { AspectRatio: r5(c.w / c.h) });
    // On big screens the cards stop growing before the window does, so it shows more of them.
    const cc = cardCap({ cw, gx: c.gx, w: c.w, h: c.h, k, room, n: m.items.length }, f.win, kit);
    if (cc?.window) f.win.widen(cc.window);
    if (cc) t.mod(grid, "UISizeConstraint", { MaxSize: [r5(c.w * cc.card), r5(c.h * cc.card)] });
    const ih = c.h - 2 * c.pad;
    const tokens = tokensFor(m.items, kit);
    m.items.forEach((it, i) => {
      const tier = kit.theme.rarity && it.rarity ? rarityRole(it.rarity) : null;
      const ring = !n.each && i === m.sel; // the selected card's white ring hides its rarity; an inventory selects nothing
      const card = addPiece(t, id, "Frame", pascal(it.name, "Item"), "ItemGrid/Card", { LayoutOrder: i + 1 },
        kit.skin.fill("card", c.h, { edge: ring ? "text" : tier ?? undefined }));
      padding(t, card, { l: c.pad, r: c.pad, t: c.pad, b: c.pad }, c.w, c.h);
      list(t, card, { vertical: true, gap: c.gap, along: ih, h: "Center", v: "Top" });
      const locked = it.state === "locked";
      drawIcon(t, card, { Size: scaleOf(c.stage, c.stage, c.inner, ih), LayoutOrder: 1 }, c.stage, locked ? { ...it, icon: undefined } : it, kit,
        { prefix: "ItemGrid", fill: kit.skin.fill("stage"), token: locked ? undefined : tokens.get(i), glyph: locked ? LOCK : undefined, glyphH: GLYPH / ICON, letter: locked,
          room: c.pad - kit.sp.inset((kit.theme.stroke.card?.px ?? 2) + kit.skin.textStrokePx("title")) });
      const line = kit.line(c.sizes.name);
      if (c.nameLines === 1) {
        kit.from(addPiece(t, card, "TextLabel", "Title", "ItemGrid/Name", { Size: scaleOf(c.inner, line, c.inner, ih), LayoutOrder: 2 },
          kit.skin.text("title", locked ? "textDim" : "text", it.name)), `${n.at}.items[${i}].name`, it.name);
      } else {
        // Two lines for every name: one that needs them wraps in the whole slot; a short one keeps a line at its top, so it
        // isn't scaled up to fill two.
        const slot = addPiece(t, card, "Frame", "NameRow", "ItemGrid/NameRow", { Size: scaleOf(c.inner, c.nameH, c.inner, ih), LayoutOrder: 2 }, kit.skin.clear());
        const wraps = !kit.fits("title", it.name, c.inner, c.sizes.name);
        kit.from(addPiece(t, slot, "TextLabel", "Title", "ItemGrid/Name", { Size: wraps ? [1, 0, 1, 0] : scaleOf(c.inner, line, c.inner, c.nameH), ...(wraps ? { TextWrapped: true } : {}) },
          kit.skin.text("title", locked ? "textDim" : "text", it.name)), `${n.at}.items[${i}].name`, it.name);
      }
      if (n.each) {
        // The card's own action spans a clear row, so a short label in a full-width button reads as a bar (the lint's band rule).
        const H = kit.sp.target;
        const b = actionOf(it, n, kit);
        const slot = addPiece(t, card, "Frame", "ActionRow", "ItemGrid/ActionRow", { Size: scaleOf(c.inner, H, c.inner, ih), LayoutOrder: 4 }, kit.skin.clear());
        const bm = Button.measure(b, kit, c.inner);
        Button.build(t, slot, b, kit, { w: c.inner, h: H, pw: c.inner, ph: H, m: { ...bm, natural: bm.w }, name: nameOf({}, b.label, "", "Buy"), tag: "ItemGrid/Buy" });
      }
      if (!c.tags) return;
      const tags = addPiece(t, card, "Frame", "Tags", "ItemGrid/Tags", { Size: scaleOf(c.inner, c.tagsH, c.inner, ih), LayoutOrder: 3 }, kit.skin.clear());
      // On two lines the badge (or state) sits over the price and the chips keep to the bottom, so the price pills line up
      // across a row and a card with a price alone has no empty strip under it.
      const two = c.tagLines === 2;
      if (two) list(t, tags, { vertical: true, gap: c.gap, along: c.tagsH, h: "Center", v: "Bottom" });
      else list(t, tags, { vertical: false, gap: c.gap, along: c.inner, h: "Center", v: "Center" });
      tagChips(it, kit, c.sizes).forEach((ch, j, all) => {
        const chip = addPiece(t, tags, "TextLabel", ch.name, ch.tag, { Size: scaleOf(ch.w, c.chipH, c.inner, c.tagsH), LayoutOrder: two ? all.length - j : j + 1 },
          kit.skin.text(ch.role, "chipText", ch.text), kit.skin.fill("chip"));
        kit.from(chip, `${n.at}.items[${i}].${ch.name === "Price" ? "currency" : ch.name === "State" ? "state" : "badge"}`);
        const v = (c.chipH - kit.line(ch.S)) / 2;
        padding(t, chip, { l: CHIP_INSET, r: CHIP_INSET, t: v, b: v }, ch.w, c.chipH);
      });
    });
    if (n.each) return row;
    // Detail pane: the selected item, drawn the way a script would fill it.
    const p = m.pane;
    const it = m.items[m.sel];
    const pane = addPiece(t, row, "Frame", "DetailPane", "Shop/Pane", { Size: [r5(m.paneW / f.w), 0, 1, 0], LayoutOrder: 2 }, kit.skin.fill("pane", undefined, { edge: "panelEdge" }));
    padding(t, pane, { l: p.pad, r: p.pad, t: p.pad, b: p.pad }, m.paneW, m.h);
    const ph = m.h - 2 * p.pad;
    list(t, pane, { vertical: true, gap: p.g, along: ph, h: "Center", v: "Top" });
    const stage = addPiece(t, pane, "Frame", "Stage", "Shop/Stage", { Size: scaleOf(p.stage, p.stage, p.inner, ph), LayoutOrder: 1 }, kit.skin.fill("header", undefined, { edge: "panelEdge" }));
    t.mod(stage, "UIAspectRatioConstraint", { AspectRatio: 1 });
    const locked = it.state === "locked";
    const art = r5(Math.min(ART, 1 - (2 * (kit.sp.inset(2) + 0.25)) / p.stage)); // clear of the stage's rim
    const token = locked ? undefined : tokens.get(m.sel);
    if (token) drawToken(t, stage, token, p.stage, kit, "Shop");
    else if (it.icon && ASSET.test(it.icon) && !locked) {
      addPiece(t, stage, "ImageLabel", "Image", "Shop/Image", { Size: [art, 0, art, 0], Position: [0.5, 0, 0.5, 0], AnchorPoint: [0.5, 0.5], Image: it.icon, ScaleType: "Fit", BackgroundTransparency: 1, BorderSizePixel: 0 });
    } else {
      const glyph = locked ? LOCK : glyphOf(it);
      addPiece(t, stage, "TextLabel", "Glyph", "Shop/Glyph", { Size: [art, 0, art, 0], Position: [0.5, 0, 0.5, 0], AnchorPoint: [0.5, 0.5] }, glyphText(kit, "display", glyph));
    }
    let order = 2;
    kit.from(addPiece(t, pane, "TextLabel", "Title", "Shop/Name", { Size: scaleOf(p.inner, kit.line(p.S.name), p.inner, ph), LayoutOrder: order++ },
      kit.skin.text("title", "text", it.name)), `${n.at}.items[${m.sel}].name`, it.name);
    if (p.tier) {
      addPiece(t, pane, "TextLabel", "Rarity", "Shop/Rarity", { Size: scaleOf(p.inner, kit.line(p.S.cap), p.inner, ph), LayoutOrder: order++ },
        kit.skin.text("caption", rarityRole(p.tier), tierName(p.tier)));
    }
    if (p.pill) {
      const pill = addPiece(t, pane, "TextLabel", "Price", "Shop/Price", { Size: scaleOf(p.pill.w, p.pill.h, p.inner, ph), LayoutOrder: order++ },
        kit.skin.text("number", "chipText", p.pill.text), kit.skin.fill("pill"));
      kit.from(pill, `${n.at}.items[${m.sel}].currency`);
      const v = (p.pill.h - kit.line(p.S.price)) / 2;
      padding(t, pill, { l: CHIP_INSET, r: CHIP_INSET, t: v, b: v }, p.pill.w, p.pill.h);
    }
    const H = kit.sp.target;
    if (p.st) {
      // An owned or equipped item shows its state where the Buy would be.
      const w = Math.min(p.inner, kit.width("caption", p.st, p.S.cap) + 2 * CHIP_PAD);
      const chip = addPiece(t, pane, "TextLabel", "State", "Shop/State", { Size: scaleOf(w, H, p.inner, ph), LayoutOrder: order++ },
        kit.skin.text("caption", "chipText", p.st), kit.skin.fill("pill"));
      kit.from(chip, `${n.at}.items[${m.sel}].state`);
      const v = (H - kit.line(p.S.cap)) / 2;
      padding(t, chip, { l: CHIP_INSET, r: CHIP_INSET, t: v, b: v }, w, H);
    } else {
      // The Buy spans its own clear row, so a short label in a full-width button reads as a bar (the lint's band rule).
      const slot = addPiece(t, pane, "Frame", "BuyRow", "Shop/BuyRow", { Size: scaleOf(p.inner, H, p.inner, ph), LayoutOrder: order++ }, kit.skin.clear());
      const bm = Button.measure(p.buy, kit, p.inner);
      Button.build(t, slot, p.buy, kit, { w: p.inner, h: H, pw: p.inner, ph: H, m: { ...bm, natural: bm.w }, name: "Buy", tag: "Shop/Buy" });
    }
    kit.fixed.push(`${name}: the detail pane shows "${it.name}" (static: selecting another item needs a game script)`);
    return row;
  },
};
