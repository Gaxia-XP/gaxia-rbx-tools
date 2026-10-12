/**
 * server/lib/uikit/components/ledger.mjs
 * The After Hours hairline ledger (its DESIGN.md signature move 4, "Row, Rule",
 * "ItemRow"): clear rows split by 1 px rules instead of cards.
 * Ledger draws an ItemGrid: per item the name in capitals (a badge as the caption
 * under it), the value in the number font and a [ BUY ] tape at the right; owned
 * and equipped show a residue chip instead of the tape, locked a dim
 * [ LOCKED ] tape. One column while every row fits the window; else two columns
 * side by side, filled down the first (a two-column row puts the value under the
 * name: a column has no room for name, value and tape on one line); else two
 * columns that scroll, the window ending under a whole row.
 * LedgerRows draws a run of ListRows: title over subtitle, value, action tape.
 */
import { addPiece, scaleOf, nameOf, padding, list, r5 } from "./kit.mjs";
import { pascal } from "../nodes.mjs";
import { Button } from "./button.mjs";
import { KEEP } from "./itemgrid.mjs";

const RULE = 1; // the hairline, px on every screen (Offset)
const BAR = 6; // scroll bar thickness, px
const CHIP_PAD = 6; // px left and right of a residue chip's text
const SLACK = 0.25; // px on a row's height so Scale rounding can't take a tape under 44 px
const STATE_LABEL = { owned: "OWNED", equipped: "EQUIPPED" };

/** An item's value: the price zero-padded to 4 digits and the currency in capitals ("pad4"), or "1,200 Coins". */
export function priceText(it, theme) {
  if (it.price === undefined) return null;
  if (theme.format?.price === "pad4") return `${String(it.price).padStart(4, "0")}${it.currency ? ` ${it.currency.toUpperCase()}` : ""}`;
  return `${it.price.toLocaleString("en-US")}${it.currency ? ` ${it.currency}` : ""}`;
}

/** k rows of height rowH, each followed by a rule, gap px apart. */
const stackH = (k, rowH, gap) => k * rowH + k * RULE + Math.max(0, 2 * k - 1) * gap;

/** Add a 1 px rule in the hairline colour. */
function rule(t, kit, parent, order, tag) {
  addPiece(t, parent, "Frame", `Rule${order / 2}`, tag, { Size: [1, 0, 0, RULE], LayoutOrder: order }, kit.skin.fill("hairline"));
}

export const Ledger = {
  measure(n, kit, availW) {
    const items = n.items.slice(0, KEEP);
    const sb = BAR + 2; // canvas padding that keeps the bar off the rows
    const cw = availW - 2 * sb;
    const g = kit.gap("s"), gL = kit.gap("s"), colGap = kit.gap("l");
    const S = { name: kit.size("body"), cap: kit.size("caption"), value: kit.size("number") };
    const buy = { use: "Button", label: n.buy, style: "secondary", at: `${n.at}.buy` };
    const bm = Button.measure(buy, kit, cw);
    const lm = items.some((it) => it.state === "locked") ? Button.measure({ use: "Button", label: "LOCKED", style: "secondary", at: `${n.at}.buy` }, kit, cw) : null;
    const chipW = Math.max(0, ...items.filter((it) => STATE_LABEL[it.state]).map((it) => kit.width("caption", STATE_LABEL[it.state], S.cap) + 2 * CHIP_PAD));
    const tapeW = Math.max(bm.w, lm?.w ?? 0, chipW);
    const values = items.map((it) => priceText(it, kit.theme));
    const names = items.map((it) => it.name.toUpperCase());
    // Wide: [name over badge] [value] [tape]. Narrow: [name over value and badge] [tape].
    const valueW = Math.max(0, ...values.filter((v) => v !== null).map((v) => kit.width("number", v, S.value)));
    const lineW = (it, i) => {
      const parts = [values[i] === null ? 0 : kit.width("number", values[i], S.cap), it.badge ? kit.width("caption", it.badge, S.cap) : 0].filter((x) => x > 0);
      return parts.reduce((s, x) => s + x, 0) + g * Math.max(0, parts.length - 1);
    };
    const form = (wide, colW, strict) => {
      const room = colW - tapeW - g - (wide && valueW ? valueW + g : 0);
      const ok = items.every((it, i) => (strict ? kit.width("body", names[i], S.name) <= room : kit.fits("body", names[i], room, S.name))
        && (wide ? !it.badge || kit.width("caption", it.badge, S.cap) <= room : lineW(it, i) <= room));
      if (!ok) return null;
      const second = items.some((it, i) => it.badge || (!wide && values[i] !== null));
      const textH = kit.line(S.name) + (second ? g + kit.line(S.cap) : 0);
      return { wide, colW, room, textH, rowH: Math.max(bm.h, textH) + SLACK };
    };
    const colW2 = (cw - colGap) / 2;
    const one = form(true, cw, true) ?? form(false, cw, true) ?? form(true, cw, false) ?? form(false, cw, false);
    const cap = kit.opts.cols?.[n.at];
    const two = (cap ?? 2) >= 2 && items.length > 1 ? form(true, colW2, true) ?? form(false, colW2, true) : null;
    if (!one && !two) {
      const room = cw - tapeW - g;
      const i = items.findIndex((it, j) => !kit.fits("body", names[j], room, S.name));
      if (i >= 0) kit.error(`${n.at}.items[${i}].name`, `"${items[i].name}" doesn't fit a row even in one column (${Math.floor(room)} px)`, `shorten it to at most ${kit.maxChars("body", names[i], room)} characters`);
      else kit.error(`${n.at}.items`, `a value and badge don't fit a row even in one column (${Math.floor(room)} px)`, "shorten the badge or the currency");
      return { w: availW, h: 0, k: 0, flex: true, minH: 0, failed: true };
    }
    const base = { k: 0, flex: true, items, values, names, S, g, gL, colGap, sb, cw, bm, lm, tapeW, valueW, buy, want: 2 };
    const scrollForm = two ?? one;
    const minH = stackH(1, scrollForm.rowH, gL);
    /** The ledger in a window at most `room` px tall (a page's well with `page`): its columns, whether it scrolls, and the window's height. */
    const fit = (room, page = false) => {
      const per = (cols) => Math.ceil(items.length / cols);
      let f, cols, scroll = false;
      if (one && stackH(items.length, one.rowH, gL) <= room) [f, cols] = [one, 1];
      else if (two && stackH(per(2), two.rowH, gL) <= room) [f, cols] = [two, 2];
      else [f, cols, scroll] = [scrollForm, two ? 2 : 1, true];
      if (page) scroll = true; // in a page that fills, the ledger is the scrolling well that takes the rest
      const rows = per(cols);
      const colH = stackH(rows, f.rowH, gL);
      let h = colH, k = rows;
      if (scroll) {
        k = 1;
        while (k + 1 < rows && stackH(k + 1, f.rowH, gL) <= room) k++;
        h = stackH(k, f.rowH, gL);
      }
      // The items whole in the window at scroll 0 (filled down the first column).
      const shown = Array.from({ length: cols }, (_, c) => Math.min(k, Math.max(0, items.length - c * rows))).reduce((s, x) => s + x, 0);
      return { ...base, fit, minH, form: f, cols, rows, colH, scroll, shown, w: availW, h };
    };
    return fit(Infinity);
  },
  /** f: {w, h, pw, ph, order, m, page}; m is the measure, or what its fit(room) gave the panel. */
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
    const fm = m.form;
    const along = m.scroll ? m.colH : f.h;
    const id = addPiece(t, parent, m.scroll ? "ScrollingFrame" : "Frame", name, "ItemGrid/Ledger", {
      Size: scaleOf(f.w, f.h, f.pw, f.ph), LayoutOrder: f.order ?? 0, BackgroundTransparency: 1, BorderSizePixel: 0,
      ...(m.scroll ? {
        ScrollBarThickness: BAR, VerticalScrollBarInset: "None", ScrollingDirection: "Y", AutomaticCanvasSize: "None",
        CanvasSize: [0, 0, r5(m.colH / f.ph), 0], ScrollBarImageColor3: kit.theme.color.textDim,
      } : {}),
    }, ...(f.page ? [kit.skin.fill("well")] : [])); // in a full page, the ledger is a well (A2 §2)
    padding(t, id, { l: m.sb, r: m.sb }, f.w, along);
    if (f.page) t.mod(id, "UIFlexItem", { FlexMode: "Fill" });
    kit.grids.set(id, { at: n.at, cols: m.cols });
    list(t, id, { vertical: false, gap: m.colGap, along: m.cw, h: f.page ? "Center" : "Left", v: "Top" });
    const colW = m.cols === 1 ? m.cw : fm.colW;
    const rowH = fm.rowH;
    for (let c = 0; c < m.cols; c++) {
      const col = addPiece(t, id, "Frame", `Column${c + 1}`, "ItemGrid/Column", { Size: scaleOf(colW, m.colH, m.cw, along), LayoutOrder: c + 1 }, kit.skin.clear());
      if (f.page) {
        // The page grows past the window cap; the columns keep their shape and stop at the theme's windowGrow.
        t.mod(col, "UIAspectRatioConstraint", { AspectRatio: r5(colW / m.colH) });
        t.mod(col, "UISizeConstraint", { MaxSize: [r5(colW * kit.grow), r5(m.colH * kit.grow)] });
      }
      list(t, col, { vertical: true, gap: m.gL, along: m.colH, h: "Left", v: "Top" });
      m.items.slice(c * m.rows, (c + 1) * m.rows).forEach((it, j) => {
        const i = c * m.rows + j;
        const row = addPiece(t, col, "Frame", pascal(it.name, "Item"), "ItemGrid/Row", { Size: scaleOf(colW, rowH, colW, m.colH), LayoutOrder: 2 * j + 1 }, kit.skin.clear());
        itemRow(t, row, n, kit, m, it, i, colW, rowH);
        rule(t, kit, col, 2 * j + 2, "ItemGrid/Rule");
      });
    }
    return id;
  },
};

/** One item's row: [name over its caption line] [value] [tape or chip], left to right. */
function itemRow(t, row, n, kit, m, it, i, colW, rowH) {
  const fm = m.form, S = m.S, g = m.g;
  list(t, row, { vertical: false, gap: g, along: colW, h: "Left", v: "Center" });
  const locked = it.state === "locked";
  const value = m.values[i];
  const second = it.badge || (!fm.wide && value !== null);
  const textH = kit.line(S.name) + (second ? g + kit.line(S.cap) : 0);
  const col = addPiece(t, row, "Frame", "Text", "ItemGrid/Text", { Size: scaleOf(fm.room, textH, colW, rowH), LayoutOrder: 1 }, kit.skin.clear());
  list(t, col, { vertical: true, gap: g, along: textH, h: "Left", v: "Center" });
  kit.from(addPiece(t, col, "TextLabel", "Title", "ItemGrid/Name", { Size: scaleOf(fm.room, kit.line(S.name), fm.room, textH), LayoutOrder: 1 },
    kit.skin.text("body", locked ? "textDim" : "text", m.names[i], { align: "Left" })), `${n.at}.items[${i}].name`, it.name);
  const capH = kit.line(S.cap);
  if (second) {
    const line = addPiece(t, col, "Frame", "Line", "ItemGrid/Line", { Size: scaleOf(fm.room, capH, fm.room, textH), LayoutOrder: 2 }, kit.skin.clear());
    list(t, line, { vertical: false, gap: g, along: fm.room, h: "Left", v: "Center" });
    if (!fm.wide && value !== null) {
      kit.from(addPiece(t, line, "TextLabel", "Value", "ItemGrid/Value", { Size: scaleOf(kit.width("number", value, S.cap), capH, fm.room, capH), LayoutOrder: 1 },
        kit.skin.text("number", "text", value, { align: "Left" })), `${n.at}.items[${i}].currency`);
    }
    if (it.badge) {
      kit.from(addPiece(t, line, "TextLabel", "Badge", "ItemGrid/Badge", { Size: scaleOf(kit.width("caption", it.badge, S.cap), capH, fm.room, capH), LayoutOrder: 2 },
        kit.skin.text("caption", "textDim", it.badge, { align: "Left" })), `${n.at}.items[${i}].badge`);
    }
  }
  if (fm.wide && m.valueW) {
    // Values line up at the right; an item without a price keeps the place empty.
    const box = { Size: scaleOf(m.valueW, kit.line(S.value), colW, rowH), LayoutOrder: 2 };
    if (value === null) addPiece(t, row, "Frame", "Value", "ItemGrid/Value", box, kit.skin.clear());
    else kit.from(addPiece(t, row, "TextLabel", "Value", "ItemGrid/Value", box, kit.skin.text("number", "text", value, { align: "Right" })), `${n.at}.items[${i}].currency`);
  }
  // The tape (or its residue) sits at the right of a clear slot as wide as the widest, so the tapes line up.
  const tapeH = m.bm.h;
  const slot = addPiece(t, row, "Frame", "Slot", "ItemGrid/Slot", { Size: scaleOf(m.tapeW, tapeH, colW, rowH), LayoutOrder: 3 }, kit.skin.clear());
  const right = { Position: [1, 0, 0.5, 0], AnchorPoint: [1, 0.5] };
  const st = STATE_LABEL[it.state];
  if (st) {
    // Residue: an ink chip with dim text.
    const w = Math.max(tapeH, kit.width("caption", st, S.cap) + 2 * CHIP_PAD);
    const chip = addPiece(t, slot, "TextLabel", "State", "ItemGrid/State", { Size: scaleOf(w, tapeH, m.tapeW, tapeH), ...right },
      kit.skin.text("caption", "textDim", st), kit.skin.fill("chip"));
    const v = (tapeH - kit.line(S.cap)) / 2;
    padding(t, chip, { l: CHIP_PAD, r: CHIP_PAD, t: v, b: v }, w, tapeH);
    kit.from(chip, `${n.at}.items[${i}].state`);
  } else if (locked) {
    // Residue: a dim [ LOCKED ] tape that can't be pressed.
    const lm = m.lm;
    const tape = addPiece(t, slot, "TextButton", "State", "ItemGrid/State", { Size: scaleOf(lm.w, tapeH, m.tapeW, tapeH), ...right, AutoButtonColor: false },
      kit.skin.text("button", "textDim", "LOCKED"), kit.skin.fill("chip"));
    const v = (tapeH - kit.line(lm.S)) / 2;
    padding(t, tape, { l: lm.padX, r: lm.padX, t: v, b: v }, lm.w, tapeH);
    t.mod(tape, "UISizeConstraint", { MinSize: [44, 44] });
    kit.from(tape, `${n.at}.items[${i}].state`);
  } else {
    Button.build(t, slot, m.buy, kit, { w: m.bm.w, h: tapeH, pw: m.tapeW, ph: tapeH, m: m.bm, name: "Buy", tag: "ItemGrid/Buy", place: right });
  }
}

/** A run of ListRows ({rows}) as ledger rows: [title over subtitle] [value] [action tape], each followed by a rule. */
export const LedgerRows = {
  measure(n, kit, availW) {
    const g = kit.gap("s"), gL = kit.gap("s");
    const S = { title: kit.size("body"), subtitle: kit.size("caption"), value: kit.size("number") };
    const actions = n.rows.map((r) => (r.action ? { use: "Button", label: r.action.label, style: r.action.style, at: `${r.at}.action` } : null));
    const ams = actions.map((a) => (a ? Button.measure(a, kit, availW) : null));
    const valueW = Math.max(0, ...n.rows.filter((r) => r.value !== undefined).map((r) => kit.width("number", r.value, S.value)));
    const actionW = Math.max(0, ...ams.filter(Boolean).map((a) => a.w));
    const parts = [valueW, actionW].filter((x) => x > 0);
    const room = availW - parts.reduce((s, x) => s + x, 0) - g * parts.length;
    const titles = n.rows.map((r) => r.title.toUpperCase());
    n.rows.forEach((r, j) => {
      for (const [key, role, s] of [["title", "body", titles[j]], ["subtitle", "caption", r.subtitle]]) {
        if (s === undefined || kit.fits(role, s, room, S[key])) continue;
        kit.error(`${r.at}.${key}`, `"${r[key]}" is too wide for its row (${Math.floor(Math.max(0, room))} px)`, `shorten it to at most ${kit.maxChars(role, s, room)} characters, or shorten the value or the action`);
      }
    });
    const textH = (r) => kit.line(S.title) + (r.subtitle !== undefined ? g + kit.line(S.subtitle) : 0);
    const rowHs = n.rows.map((r, j) => Math.max(textH(r), ams[j] ? ams[j].h + SLACK : 0));
    const h = rowHs.reduce((s, x) => s + x, 0) + n.rows.length * RULE + Math.max(0, 2 * n.rows.length - 1) * gL;
    const k = Math.max(0, ...actions.filter(Boolean).map((a) => kit.skin.strokePx(a.style)));
    return { w: availW, h, k, g, gL, S, actions, ams, valueW, actionW, room: Math.max(room, 0), titles, rowHs, textH };
  },
  build(t, parent, n, kit, f) {
    const m = f.m;
    const id = addPiece(t, parent, "Frame", "Rows", "ListRow/Rows", { Size: scaleOf(f.w, f.h, f.pw, f.ph), LayoutOrder: f.order ?? 0 }, kit.skin.clear());
    list(t, id, { vertical: true, gap: m.gL, along: f.h, h: "Center", v: "Top" });
    n.rows.forEach((r, j) => {
      const rh = m.rowHs[j], th = m.textH(r);
      const row = addPiece(t, id, "Frame", nameOf(r, r.title, "Row", "Row"), "ListRow/Row", { Size: scaleOf(f.w, rh, f.w, f.h), LayoutOrder: 2 * j + 1 }, kit.skin.clear());
      list(t, row, { vertical: false, gap: m.g, along: f.w, h: "Left", v: "Center" });
      const col = addPiece(t, row, "Frame", "Text", "ListRow/Text", { Size: scaleOf(m.room, th, f.w, rh), LayoutOrder: 1 }, kit.skin.clear());
      list(t, col, { vertical: true, gap: m.g, along: th, h: "Left", v: "Center" });
      kit.from(addPiece(t, col, "TextLabel", "Title", "ListRow/Title", { Size: scaleOf(m.room, kit.line(m.S.title), m.room, th), LayoutOrder: 1 },
        kit.skin.text("body", "text", m.titles[j], { align: "Left" })), `${r.at}.title`, r.title);
      if (r.subtitle !== undefined) {
        kit.from(addPiece(t, col, "TextLabel", "Subtitle", "ListRow/Subtitle", { Size: scaleOf(m.room, kit.line(m.S.subtitle), m.room, th), LayoutOrder: 2 },
          kit.skin.text("caption", "textDim", r.subtitle, { align: "Left" })), `${r.at}.subtitle`);
      }
      if (m.valueW) {
        const box = { Size: scaleOf(m.valueW, kit.line(m.S.value), f.w, rh), LayoutOrder: 2 };
        if (r.value === undefined) addPiece(t, row, "Frame", "Value", "ListRow/Value", box, kit.skin.clear());
        else kit.from(addPiece(t, row, "TextLabel", "Value", "ListRow/Value", box, kit.skin.text("number", "text", r.value, { align: "Right" })), `${r.at}.value`);
      }
      if (m.actions[j]) {
        // At the right of a clear slot as wide as the widest action, so the tapes line up.
        const ah = m.ams[j].h;
        const slot = addPiece(t, row, "Frame", "Slot", "ListRow/Slot", { Size: scaleOf(m.actionW, ah, f.w, rh), LayoutOrder: 3 }, kit.skin.clear());
        Button.build(t, slot, m.actions[j], kit, { w: m.ams[j].w, h: ah, pw: m.actionW, ph: ah, m: m.ams[j], name: "Action", tag: "ListRow/Action", place: { Position: [1, 0, 0.5, 0], AnchorPoint: [1, 0.5] } });
      }
      rule(t, kit, id, 2 * j + 2, "ListRow/Rule");
    });
    return id;
  },
};
