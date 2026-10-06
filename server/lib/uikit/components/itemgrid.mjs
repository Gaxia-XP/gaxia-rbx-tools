/**
 * server/lib/uikit/components/itemgrid.mjs
 * ItemGrid: item cards (icon tile, name, price and badge chips, Buy button)
 * in a scrolling grid. Columns are chosen on the reference screen so every
 * card's text fits; a UIAspectRatioConstraint under the grid keeps the cards'
 * shape as the panel grows. Items past KEEP are left out and reported.
 */
import { addPiece, scaleOf, nameOf, padding, list, r5 } from "./kit.mjs";
import { pascal } from "../nodes.mjs";
import { Button } from "./button.mjs";
import { rarityRole } from "../theme.mjs";
import { WINDOW_GROW as GROW } from "../scale.mjs";
import { emojiFor, isEmoji } from "../emoji.mjs";

export const KEEP = 24;
const ICON = 48; // icon tile side
const GLYPH = 28; // glyph box height in the tile
const EMOJI = 32; // an emoji's box height: a picture fills most of the tile and keeps 4 px clear of its sides, a letter sits in it
const CHIP_PAD = 6; // px left and right of a chip's text
const CARD_MAX = 160; // the widest card on the reference screen
const CARD_MIN = 96; // the narrowest
const BAR = 6; // scroll bar thickness, px on every screen
// px between card rows. CellPadding Y can't be Scale on a canvas that grows with
// its rows, so it holds the largest minimum gap (12 px at 1080p, plus 1) on every screen.
export const ROW_GAP = 13;
const ASSET = /^rbxassetid:\/\//;
const LOCK = "\u{1F512}";
const STATE_LABEL = { owned: "OWNED", equipped: "EQUIPPED" };

const priceOf = (it) => (it.price === undefined ? null : `${it.price.toLocaleString("en-US")}${it.currency ? ` ${it.currency}` : ""}`);

function chips(it, kit, sizes) {
  const out = [];
  const price = priceOf(it);
  if (price !== null) out.push({ name: "Price", tag: "ItemGrid/Price", role: "number", text: price, S: sizes.price, w: kit.width("number", price, sizes.price) + 2 * CHIP_PAD });
  if (it.badge) out.push({ name: "Badge", tag: "ItemGrid/Badge", role: "caption", text: it.badge, S: sizes.badge, w: kit.width("caption", it.badge, sizes.badge) + 2 * CHIP_PAD });
  return out;
}

/** The card's shape at width cardW, or the first thing that doesn't fit it ({misfit}). */
function cardAt(cardW, items, n, kit) {
  const k = kit.skin.strokePx("secondary");
  const pad = kit.pad("cardPad", k);
  const gap = kit.gap("s", k);
  const inner = cardW - 2 * pad;
  const sizes = { name: kit.size("body"), price: kit.size("number"), badge: kit.size("caption") };
  const ink = Math.max(kit.skin.textStrokePx("number"), kit.skin.textStrokePx("caption"));
  const chipH = kit.line(Math.max(sizes.price, sizes.badge)) + 2 * (kit.sp.inset(ink) + 0.25); // text and its outline keep the touch inset above and below
  const S = kit.size("button");
  const padX = Math.max(kit.sp.inset(kit.skin.textStrokePx("button")), 0.75 * S);
  if (ICON > inner || kit.width("button", n.buy, S) + 2 * padX > inner) return { misfit: { at: `${n.at}.buy`, what: `the "${n.buy}" button` } };
  for (const [i, it] of items.entries()) {
    if (!kit.fits("title", it.name, inner, sizes.name)) return { misfit: { at: `${n.at}.items[${i}].name`, what: `"${it.name}"`, role: "title", text: it.name, inner } };
    const st = STATE_LABEL[it.state];
    if (st && kit.width("caption", st, sizes.badge) + 2 * CHIP_PAD > inner) return { misfit: { at: `${n.at}.items[${i}].state`, what: `the "${st}" chip` } };
    const cs = chips(it, kit, sizes);
    if (cs.reduce((s, c) => s + c.w, 0) + gap * (cs.length - 1) > inner) return { misfit: { at: `${n.at}.items[${i}]`, what: `the price and badge of "${it.name}"` } };
  }
  const tags = items.some((it) => it.price !== undefined || it.badge);
  const rows = [ICON, kit.line(sizes.name), ...(tags ? [chipH] : []), kit.sp.target];
  const h = 2 * pad + rows.reduce((s, x) => s + x, 0) + gap * (rows.length - 1);
  return { w: cardW, h, pad, gap, inner, sizes, chipH, tags };
}

export const ItemGrid = {
  measure(n, kit, availW) {
    const items = n.items.slice(0, KEEP);
    const sb = BAR + 2; // canvas padding that keeps the bar off the cards
    const room = availW - 2 * sb;
    const gx = kit.gap("m");
    const fits = Math.max(1, Math.ceil((room + gx) / (CARD_MAX + gx)));
    const cap = kit.opts.cols?.[n.at]; // a repair: fewer columns than the last build
    const want = cap ? Math.min(cap, fits) : fits;
    let card = null, cols = want;
    for (; cols >= 1; cols--) {
      const w = (room - gx * (cols - 1)) / cols;
      if (w < CARD_MIN && cols > 1) continue;
      card = cardAt(w, items, n, kit);
      if (!card.misfit) break;
    }
    if (!card || card.misfit) {
      const m = card?.misfit ?? { at: n.at, what: "the cards" };
      const fix = m.role ? `shorten it to at most ${kit.maxChars(m.role, m.text, m.inner)} characters` : "shorten it";
      kit.error(m.at, `${m.what} doesn't fit a card even in one column (${Math.floor(room)} px)`, fix);
      return { w: availW, h: 0, k: 0, flex: true, minH: 0, failed: true };
    }
    const used = Math.min(items.length, cols);
    const rows = Math.ceil(items.length / cols);
    return {
      w: used * card.w + gx * (used - 1) + 2 * sb, h: rows * card.h + ROW_GAP * (rows - 1), k: 0,
      flex: true, minH: card.h, card, cols, want, gx, sb, items,
    };
  },
  /** f: {w, h, pw, ph, order, m}; h may be under the measured height, and the grid then scrolls. */
  build(t, parent, n, kit, f) {
    const m = f.m;
    const name = nameOf(n, undefined, "", "ItemGrid");
    if (n.items.length > KEEP) {
      const rest = n.items.slice(KEEP).map((it) => it.name);
      const shown = rest.length > 3 ? `${rest.slice(0, 3).join(", ")}, +${rest.length - 3} more` : rest.join(", ");
      const what = rest.length === 1 ? `item ${KEEP + 1} (${shown})` : `items ${KEEP + 1}-${n.items.length} (${shown})`;
      kit.leftOut.push({ what, why: `an ItemGrid holds at most ${KEEP} items` });
    }
    if (m.failed) return null;
    const unranked = kit.theme.rarity ? [] : m.items.filter((it) => it.rarity);
    if (unranked.length) kit.leftOut.push({ what: `the rarity of ${unranked.map((it) => `"${it.name}"`).join(", ")}`, why: `${kit.theme.title} has no rarity colours` });
    if (m.cols < m.want) kit.fixed.push(`${name}: ${m.cols} column${m.cols > 1 ? "s" : ""} instead of ${m.want}, so every name fits`);
    const id = addPiece(t, parent, "ScrollingFrame", name, "ItemGrid/ItemGrid", {
      Size: scaleOf(f.w, f.h, f.pw, f.ph), LayoutOrder: f.order ?? 0, BackgroundTransparency: 1, BorderSizePixel: 0,
      ScrollBarThickness: BAR, VerticalScrollBarInset: "None", ScrollingDirection: "Y", AutomaticCanvasSize: "Y", CanvasSize: [0, 0, 0, 0],
      ScrollBarImageColor3: kit.theme.color.textDim,
    }, ...(f.page ? [kit.skin.fill("track")] : [])); // in a full page, the grid is a well (A2 §2)
    padding(t, id, { l: m.sb, r: m.sb }, f.w, f.h);
    // In a full page the grid takes the height the other content leaves (A2 §2).
    if (f.page) t.mod(id, "UIFlexItem", { FlexMode: "Fill" });
    kit.grids.set(id, { at: n.at, cols: m.cols });
    const cw = f.w - 2 * m.sb, c = m.card;
    const grid = t.mod(id, "UIGridLayout", {
      CellSize: [r5(c.w / cw), 0, 0, 10000], CellPadding: [r5(m.gx / cw), 0, 0, ROW_GAP],
      FillDirection: "Horizontal", SortOrder: "LayoutOrder", HorizontalAlignment: f.page ? "Center" : "Left", VerticalAlignment: "Top",
    });
    t.mod(grid, "UIAspectRatioConstraint", { AspectRatio: r5(c.w / c.h) });
    // In a full page the cards stop at the window cap, so a bigger screen fits more columns, centred (A2 §2).
    t.mod(grid, "UISizeConstraint", { MinSize: [CARD_MIN, 0], ...(f.page ? { MaxSize: [r5(c.w * GROW), r5(c.h * GROW)] } : {}) });
    const ih = c.h - 2 * c.pad;
    m.items.forEach((it, i) => {
      const tier = kit.theme.rarity && it.rarity ? rarityRole(it.rarity) : null;
      const card = addPiece(t, id, "Frame", pascal(it.name, "Item"), "ItemGrid/Card", { LayoutOrder: i + 1 }, kit.skin.fill("card", c.h, { edge: tier ?? undefined }));
      padding(t, card, { l: c.pad, r: c.pad, t: c.pad, b: c.pad }, c.w, c.h);
      list(t, card, { vertical: true, gap: c.gap, along: ih, h: "Center", v: "Top" });
      const icon = addPiece(t, card, "Frame", "Icon", "ItemGrid/Icon", { Size: scaleOf(ICON, ICON, c.inner, ih), LayoutOrder: 1 }, kit.skin.fill("icon"));
      const locked = it.state === "locked";
      if (it.icon && ASSET.test(it.icon) && !locked) {
        addPiece(t, icon, "ImageLabel", "Image", "ItemGrid/Image", { Size: [0.8, 0, 0.8, 0], Position: [0.5, 0, 0.5, 0], AnchorPoint: [0.5, 0.5], Image: it.icon, ScaleType: "Fit", BackgroundTransparency: 1, BorderSizePixel: 0 });
      } else {
        const glyph = locked ? LOCK : it.icon ?? emojiFor(it.name) ?? Array.from(it.name)[0].toUpperCase();
        const gh = isEmoji(glyph) && !locked ? EMOJI : GLYPH;
        addPiece(t, icon, "TextLabel", "Glyph", "ItemGrid/Glyph", { Size: [1, 0, r5(gh / ICON), 0], Position: [0.5, 0, 0.5, 0], AnchorPoint: [0.5, 0.5] }, kit.skin.text("title", "iconText", glyph));
      }
      kit.from(addPiece(t, card, "TextLabel", "Title", "ItemGrid/Name", { Size: scaleOf(c.inner, kit.line(c.sizes.name), c.inner, ih), LayoutOrder: 2 }, kit.skin.text("title", locked ? "textDim" : "text", it.name)), `${n.at}.items[${i}].name`, it.name);
      if (c.tags) {
        const tags = addPiece(t, card, "Frame", "Tags", "ItemGrid/Tags", { Size: scaleOf(c.inner, c.chipH, c.inner, ih), LayoutOrder: 3 }, kit.skin.clear());
        list(t, tags, { vertical: false, gap: c.gap, along: c.inner, h: "Center", v: "Center" });
        chips(it, kit, c.sizes).forEach((ch, j) => {
          const chip = addPiece(t, tags, "TextLabel", ch.name, ch.tag, { Size: scaleOf(ch.w, c.chipH, c.inner, c.chipH), LayoutOrder: j + 1 },
            kit.skin.text(ch.role, "chipText", ch.text), kit.skin.fill("chip"));
          kit.from(chip, `${n.at}.items[${i}].${ch.name === "Price" ? "currency" : "badge"}`);
          const v = (c.chipH - kit.line(ch.S)) / 2;
          padding(t, chip, { l: CHIP_PAD, r: CHIP_PAD, t: v, b: v }, ch.w, c.chipH);
        });
      }
      const buy = { use: "Button", label: n.buy, style: "secondary", at: `${n.at}.buy` };
      const bm = Button.measure(buy, kit, c.inner);
      const st = STATE_LABEL[it.state];
      if (st) {
        // The chip takes the Buy button's row, at its height, so the card keeps its shape.
        const w = kit.width("caption", st, c.sizes.badge) + 2 * CHIP_PAD;
        const chip = addPiece(t, card, "TextLabel", "State", "ItemGrid/State", { Size: scaleOf(w, bm.h, c.inner, ih), LayoutOrder: 4 },
          kit.skin.text("caption", "chipText", st), kit.skin.fill("chip"));
        kit.from(chip, `${n.at}.items[${i}].state`);
        const v = (bm.h - kit.line(c.sizes.badge)) / 2;
        padding(t, chip, { l: CHIP_PAD, r: CHIP_PAD, t: v, b: v }, w, bm.h);
        return;
      }
      Button.build(t, card, buy, kit, { w: bm.w, h: bm.h, pw: c.inner, ph: ih, order: 4, m: bm, name: "Buy", tag: "ItemGrid/Buy" });
    });
    return id;
  },
};
