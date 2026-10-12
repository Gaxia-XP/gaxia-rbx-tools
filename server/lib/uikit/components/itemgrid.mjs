/**
 * server/lib/uikit/components/itemgrid.mjs
 * ItemGrid: item cards (icon tile, name, price and badge chips, Buy button)
 * in a scrolling grid. Columns are chosen on the reference screen so every
 * card's text fits and, for the room the panel gives, the fewest columns
 * (widest cards) that show every row, else the most; the window ends under a
 * whole row of cards. A UIAspectRatioConstraint under the grid keeps the
 * cards' shape as the panel grows, and in a window that scrolls a
 * UISizeConstraint stops them growing before the window does (cardCap), so a
 * big screen shows more columns and rows. Items past KEEP are left out and
 * reported.
 */
import { addPiece, scaleOf, nameOf, padding, list, r5 } from "./kit.mjs";
import { pascal } from "../nodes.mjs";
import { Button } from "./button.mjs";
import { rarityRole } from "../theme.mjs";
import { drawIcon, tokensFor } from "./icon.mjs";
import { REF, GROW } from "../scale.mjs";
import { SCREENS } from "../verify.mjs";

export const KEEP = 48; // one shop window per screen holds every item (round 2); the rest are left out
export const ICON = 48; // icon tile side
export const GLYPH = 28; // glyph box height in the tile
export const CHIP_PAD = 6; // px a chip is wider than its text on either side
// px the chip's padding keeps on either side: Studio measures a short caps word up to 4 px wider than the metric
// table at 11-14 px ("LIMITED" 37 px against 33.9 at 11 px, 2026-10-12), so the text gets the other 2 px a side
export const CHIP_INSET = 4;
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

export const AIM = 12; // whole cards a scrolling grid aims to show at 1920x1080 (the baselines show about 12)
const BIG_W = 1024; // screens narrower than this draw a grid as the picture of the reference screen
const BIG_H = 0.9; // the most of the 1920x1080 screen's height a window that grows past windowGrow takes (12c)

/**
 * How far a scrolling window's cards grow, as a factor of their reference size ("big screens show more", owner ruling
 * 2026-10-09), and how far the window itself grows. The cards grow with the window like a picture on every screen
 * narrower than BIG_W, and stop growing before the window does on bigger ones, so the window holds more columns
 * (UIGridLayout fits them) and more rows; a part row under the whole ones is then the scroll cue. The floor is never
 * under GROW, the factor the kit works its spacing and text minimums out at (scale.mjs), so a card that stops growing
 * still keeps 12 px gaps at 1080p. The window may grow past the theme's windowGrow (owner 2026-10-12, 12c), within its
 * Scale size and BIG_H of the 1920x1080 screen's height, to the least factor at which cards at the floor show the most
 * whole cards they can there (at most AIM); screens under BIG_W never reach either cap. Of the card factors from the
 * floor up to the window's growth at 1920x1080, the largest whose 1920x1080 layout shows min(AIM, items) whole cards
 * (or as many as the floor shows), as long as the items still run past the window's bottom there.
 * @param {{cw: number, gx: number, w: number, h: number, k: number, room: number, n: number}} g  on the reference screen:
 *   the grid's canvas width, its column gap (Scale), a card's size, the whole rows the window shows, the room under
 *   them, and the item count
 * @param {{W: number, H: number, maxH: number, widen: function}|null} win  the window (its size, and its height cap as a
 *   share of the screen; widen(F) sets its cap at F times its size)
 * @returns {{card: number, window: number|null}|null}  the cards' factor and the window's when it grows past windowGrow,
 *   or null when the cards grow with the window (nothing more would show)
 */
export function cardCap(g, win, kit) {
  if (!win) return null;
  const grow = (s, cap = kit.grow) => Math.min(s.w / REF.w, (win.maxH * s.h) / win.H, cap);
  const floor = Math.max(GROW, ...SCREENS.filter((s) => s.w < BIG_W).map((s) => grow(s)));
  const HD = SCREENS.find((s) => s.name === "desktop_hd");
  /** The columns and whole rows of cards `c` times their reference size in the 1920x1080 window grown `hd` times. */
  const fit = (c, hd) => {
    const card = Math.min(hd, c);
    const cols = Math.max(1, Math.floor((hd * g.cw + hd * g.gx) / (card * g.w + hd * g.gx) + 1e-9));
    const window = hd * (g.k * g.h + g.room) + (g.k - 1) * ROW_GAP;
    const rows = Math.max(1, Math.floor((window - hd * g.room + ROW_GAP) / (card * g.h + ROW_GAP) + 1e-9));
    return { cols, rows };
  };
  const shown = (c, hd) => { const { cols, rows } = fit(c, hd); return Math.min(g.n, cols * rows); };
  /** The least x in [lo, hi] with ok(x), given ok(hi). */
  const least = (lo, hi, ok) => {
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (ok(mid)) hi = mid;
      else lo = mid;
    }
    return hi;
  };
  // The window: past windowGrow only as far as more cards show at the floor (a hair over the least such factor, so
  // Scale rounding can't lose the column or row it was grown for).
  let hd = grow(HD);
  const top = grow(HD, (BIG_H * HD.h) / win.H);
  const most = Math.min(AIM, shown(floor, top));
  const big = top > hd + 1e-6 && most > shown(floor, hd) ? Math.min(top, least(hd, top, (x) => shown(floor, x) >= most) + 0.01) : null;
  if (big) hd = big;
  if (hd <= floor + 1e-6) return null;
  const target = Math.min(AIM, g.n, shown(floor, hd));
  if (shown(hd, hd) >= target) return null;
  let lo = floor, hi = hd; // shown(lo) reaches the target, shown(hi) doesn't
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (shown(mid, hd) >= target) lo = mid;
    else hi = mid;
  }
  // The cards must still reach the window's bottom (a part row under the whole ones): a window whose items all show
  // with room to spare under them would sit lopsided, so it keeps cards that grow with it.
  const cap = Math.max(floor, lo - 1e-4);
  const { cols, rows } = fit(cap, hd);
  return Math.ceil(g.n / cols) > rows ? { card: cap, window: big } : null;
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
    // In a full page the cards stop at the window cap, so a bigger screen fits more columns, centred (A2 §2); in a
    // window that scrolls they stop sooner (cardCap), so a bigger screen shows more of them.
    const cc = f.page ? null : cardCap({ cw, gx: m.gx, w: c.w, h: c.h, k: m.shown, room, n: m.items.length }, f.win, kit);
    if (cc?.window) f.win.widen(cc.window);
    const cap = f.page ? kit.grow : cc?.card;
    t.mod(grid, "UISizeConstraint", { MinSize: [CARD_MIN, 0], ...(cap ? { MaxSize: [r5(c.w * cap), r5(c.h * cap)] } : {}) });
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
          padding(t, chip, { l: CHIP_INSET, r: CHIP_INSET, t: v, b: v }, ch.w, c.chipH);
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
        padding(t, chip, { l: CHIP_INSET, r: CHIP_INSET, t: v, b: v }, w, bm.h);
        return;
      }
      Button.build(t, card, buy, kit, { w: bm.w, h: bm.h, pw: c.inner, ph: ih, order: 4, m: bm, name: "Buy", tag: "ItemGrid/Buy" });
    });
    return id;
  },
};
