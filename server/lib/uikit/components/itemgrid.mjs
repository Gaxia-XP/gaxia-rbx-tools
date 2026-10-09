/**
 * server/lib/uikit/components/itemgrid.mjs
 * ItemGrid: item cards (icon tile, name, price and badge chips, Buy button)
 * in a scrolling grid. Columns are chosen on the reference screen so every
 * card's text fits and, for the room the panel gives, the fewest columns
 * (widest cards) that show every row, else the most; the window ends under a
 * whole row of cards. A UIAspectRatioConstraint under the grid keeps the
 * cards' shape as the panel grows. Items past KEEP are left out and reported.
 */
import { addPiece, scaleOf, nameOf, padding, list, r5 } from "./kit.mjs";
import { pascal } from "../nodes.mjs";
import { Button } from "./button.mjs";
import { rarityRole } from "../theme.mjs";
import { drawIcon, tokensFor } from "./icon.mjs";

export const KEEP = 48; // one shop window per screen holds every item (round 2); the rest are left out
export const ICON = 48; // icon tile side
export const GLYPH = 28; // glyph box height in the tile
export const CHIP_PAD = 6; // px left and right of a chip's text
const CARD_MAX = 160; // the widest card on the reference screen
const CARD_MIN = 96; // the narrowest
const BAR = 6; // scroll bar thickness, px on every screen
const WIDE = 100000; // a MaxSize side with no cap
// px between card rows. CellPadding Y can't be Scale on a canvas that grows with
// its rows, so it holds the largest minimum gap (12 px at 1080p, plus 1) on every screen.
export const ROW_GAP = 13;
export const ASSET = /^rbxassetid:\/\//;
export const LOCK = "\u{1F512}";
export const STATE_LABEL = { owned: "OWNED", equipped: "EQUIPPED" };

export const priceOf = (it) => (it.price === undefined ? null : `${it.price.toLocaleString("en-US")}${it.currency ? ` ${it.currency}` : ""}`);

export function chips(it, kit, sizes) {
  const out = [];
  const price = priceOf(it);
  if (price !== null) out.push({ name: "Price", tag: "ItemGrid/Price", role: "number", text: price, S: sizes.price, w: kit.width("number", price, sizes.price) + 2 * CHIP_PAD });
  if (it.badge) out.push({ name: "Badge", tag: "ItemGrid/Badge", role: "caption", text: it.badge, S: sizes.badge, w: kit.width("caption", it.badge, sizes.badge) + 2 * CHIP_PAD });
  return out;
}

/** A card's tags row: the price chip, then the state chip (owned, equipped) or else the badge. */
export function tagChips(it, kit, sizes) {
  const st = STATE_LABEL[it.state];
  const cs = chips(it, kit, sizes);
  if (!st) return cs;
  return [...cs.filter((c) => c.name === "Price"), { name: "State", tag: "ItemGrid/State", role: "caption", text: st, S: sizes.badge, w: kit.width("caption", st, sizes.badge) + 2 * CHIP_PAD }];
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

/** Scale rounded down, so a row of cards that just fits its canvas can't lose a column to rounding. */
export const down5 = (x) => Math.floor(x * 1e5) / 1e5;

/**
 * Reference px a window keeps under its last whole row where cards cast a shadow (theme depth.card.shadow), so the
 * window doesn't cut the last row's shadow flat. Scale, so it grows with the panel (which stays balanced), and at most
 * ROW_GAP - 1 px at the panel's largest (windowGrow), so the next row never shows in the window.
 */
export const roomOf = (kit) => (kit.theme.depth?.card?.shadow ? (ROW_GAP - 1) / kit.grow : 0);
/** The height of k rows of cards, with `room` px under the last. */
const rowsH = (k, card, room = 0) => k * card.h + Math.max(0, k - 1) * ROW_GAP + room;

export const ItemGrid = {
  measure(n, kit, availW) {
    const items = n.items.slice(0, KEEP);
    const sb = BAR + 2; // canvas padding that keeps the bar off the cards
    const room = availW - 2 * sb;
    const gx = kit.gap("m");
    const at = (cols) => {
      const w = (room - gx * (cols - 1)) / cols;
      return w < CARD_MIN && cols > 1 ? null : { cols, card: cardAt(w, items, n, kit) };
    };
    // Cards from CARD_MAX wide (the fewest columns) down to CARD_MIN (the most) whose text fits.
    const fewest = Math.max(1, Math.ceil((room + gx) / (CARD_MAX + gx)));
    const most = Math.max(fewest, Math.floor((room + gx) / (CARD_MIN + gx)));
    const cap = kit.opts.cols?.[n.at] ?? Infinity; // a repair: fewer columns than the last build
    const want = Math.min(cap, fewest);
    const options = [];
    for (let cols = want; cols <= Math.min(cap, most); cols++) {
      const o = at(cols);
      if (!o || o.card.misfit) break;
      options.push(o);
    }
    // No count from CARD_MAX down fits a name: fewer, wider columns.
    let last = at(want);
    for (let cols = want - 1; !options.length && cols >= 1; cols--) {
      const o = at(cols);
      if (!o) continue;
      last = o;
      if (!o.card.misfit) options.push(o);
    }
    if (!options.length) {
      const m = last?.card.misfit ?? { at: n.at, what: "the cards" };
      const fix = m.role ? `shorten it to at most ${kit.maxChars(m.role, m.text, m.inner)} characters` : "shorten it";
      kit.error(m.at, `${m.what} doesn't fit a card even in one column (${Math.floor(room)} px)`, fix);
      return { w: availW, h: 0, k: 0, flex: true, minH: 0, failed: true };
    }
    const minH = options[0].card.h;
    const under = roomOf(kit);
    /** The grid in a window at most `roomH` px tall (a page's well with `page`): the fewest columns that show every row, else the most; the window ends under a whole row. */
    const fit = (roomH, page = false) => {
      const free = roomH - (page ? 2 * kit.sp.inset() : 0); // in a well, the window keeps the touch inset from its rim
      const { cols, card } = options.find((o) => rowsH(Math.ceil(items.length / o.cols), o.card, under) <= free) ?? options.at(-1);
      const rows = Math.ceil(items.length / cols);
      let k = 1;
      while (k < rows && rowsH(k + 1, card, under) <= free) k++;
      const used = Math.min(items.length, cols);
      return {
        w: used * card.w + gx * (used - 1) + 2 * sb, h: rowsH(k, card, under), k: 0, shown: k, rows, scroll: k < rows, tight: page && free < card.h,
        flex: true, minH, fit, card, cols, want, gx, sb, items,
      };
    };
    return fit(Infinity);
  },
  /** f: {w, h, pw, ph, order, m, page}; m is what fit(room) gave the panel; in a page, h is the well's height. */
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
    const c = m.card;
    // The window is m.shown whole rows on every screen: the cards grow with it (Scale) and the row gaps don't (Offset).
    const scroll = { BackgroundTransparency: 1, BorderSizePixel: 0, ScrollBarThickness: BAR, VerticalScrollBarInset: "None", ScrollingDirection: "Y",
      AutomaticCanvasSize: "Y", CanvasSize: [0, 0, 0, 0], ScrollBarImageColor3: kit.theme.color.textDim };
    const room = roomOf(kit);
    const rowsY = (ph) => [r5((m.shown * c.h + room) / ph), (m.shown - 1) * ROW_GAP];
    let id;
    if (f.page && m.tight) {
      // A well too short for a row of cards and its inset is the scrolling window itself (as before round 2): the
      // window's top and bottom may meet the cards, since they run under them.
      id = addPiece(t, parent, "ScrollingFrame", name, "ItemGrid/ItemGrid", { Size: scaleOf(f.w, f.h, f.pw, f.ph), LayoutOrder: f.order ?? 0, ...scroll }, kit.skin.fill("well"));
      t.mod(id, "UIFlexItem", { FlexMode: "Fill" });
    } else if (f.page) {
      // In a full page a well takes the height the other content leaves (A2 §2), and the window sits centred in it, its
      // rows stopping at the theme's windowGrow with the cards, so the extra height of a big screen is the well's.
      const well = addPiece(t, parent, "Frame", `${name}Well`, "ItemGrid/Well", { Size: scaleOf(f.w, f.h, f.pw, f.ph), LayoutOrder: f.order ?? 0 }, kit.skin.fill("well"));
      t.mod(well, "UIFlexItem", { FlexMode: "Fill" });
      id = addPiece(t, well, "ScrollingFrame", name, "ItemGrid/ItemGrid", { Size: [1, 0, ...rowsY(f.h)], Position: [0.5, 0, 0.5, 0], AnchorPoint: [0.5, 0.5], ...scroll });
      t.mod(id, "UISizeConstraint", { MaxSize: [WIDE, r5((m.shown * c.h + room) * kit.grow + (m.shown - 1) * ROW_GAP)] });
    } else {
      id = addPiece(t, parent, "ScrollingFrame", name, "ItemGrid/ItemGrid", { Size: [r5(f.w / f.pw), 0, ...rowsY(f.ph)], LayoutOrder: f.order ?? 0, ...scroll });
    }
    // The canvas ends with the same room under its last row (Scale of the window, like the room in it).
    padding(t, id, { l: m.sb, r: m.sb, b: f.page && m.tight ? 0 : room }, f.w, f.page && m.tight ? f.h : m.h);
    kit.grids.set(id, { at: n.at, cols: m.cols });
    const cw = f.w - 2 * m.sb;
    const grid = t.mod(id, "UIGridLayout", {
      CellSize: [down5(c.w / cw), 0, 0, 10000], CellPadding: [down5(m.gx / cw), 0, 0, ROW_GAP],
      FillDirection: "Horizontal", SortOrder: "LayoutOrder", HorizontalAlignment: f.page ? "Center" : "Left", VerticalAlignment: "Top",
    });
    t.mod(grid, "UIAspectRatioConstraint", { AspectRatio: r5(c.w / c.h) });
    // In a full page the cards stop at the window cap, so a bigger screen fits more columns, centred (A2 §2).
    t.mod(grid, "UISizeConstraint", { MinSize: [CARD_MIN, 0], ...(f.page ? { MaxSize: [r5(c.w * kit.grow), r5(c.h * kit.grow)] } : {}) });
    const ih = c.h - 2 * c.pad;
    const tokens = tokensFor(m.items, kit);
    m.items.forEach((it, i) => {
      const tier = kit.theme.rarity && it.rarity ? rarityRole(it.rarity) : null;
      const card = addPiece(t, id, "Frame", pascal(it.name, "Item"), "ItemGrid/Card", { LayoutOrder: i + 1 }, kit.skin.fill("card", c.h, { edge: tier ?? undefined }));
      padding(t, card, { l: c.pad, r: c.pad, t: c.pad, b: c.pad }, c.w, c.h);
      list(t, card, { vertical: true, gap: c.gap, along: ih, h: "Center", v: "Top" });
      const locked = it.state === "locked";
      drawIcon(t, card, { Size: scaleOf(ICON, ICON, c.inner, ih), LayoutOrder: 1 }, ICON, locked ? { ...it, icon: undefined } : it, kit,
        { prefix: "ItemGrid", fill: kit.skin.fill("icon"), token: locked ? undefined : tokens.get(i), glyph: locked ? LOCK : undefined, glyphH: GLYPH / ICON, letter: locked });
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
