/**
 * server/lib/uikit/components/listrow.mjs
 * ListRow: an outlined row (the card fill) with an icon tile, a title over a
 * subtitle, a value and an action Button on the right; the title column takes
 * what is left. Rows: a run of ListRows that the Panel puts in one holder, the
 * list gap apart (A1 §2.6) instead of the body's gap.
 */
import { addPiece, scaleOf, nameOf, padding, list, r5 } from "./kit.mjs";
import { Button } from "./button.mjs";

const ICON = 36; // icon tile side
const GLYPH = 24; // glyph box height in the tile
const ASSET = /^rbxassetid:\/\//;

export const ListRow = {
  measure(n, kit, availW) {
    n = { ...n, icon: kit.icon(n.icon) };
    const action = n.action ? { use: "Button", label: n.action.label, style: n.action.style, at: `${n.at}.action` } : null;
    const pad = kit.pad("cardPad", action ? kit.skin.strokePx(action.style) : 0);
    const g = kit.gap("s", action ? kit.skin.strokePx(action.style) : 0);
    const inner = availW - 2 * pad;
    const sizes = { title: kit.size("body"), subtitle: kit.size("caption"), value: kit.size("number") };
    const icon = n.icon ? ICON : 0;
    const value = n.value !== undefined ? kit.width("number", n.value, sizes.value) : 0;
    const am = action ? Button.measure(action, kit, inner) : null;
    const parts = [icon, value, am?.w ?? 0].filter((x) => x > 0);
    const room = inner - parts.reduce((s, x) => s + x, 0) - g * parts.length;
    for (const [key, role, size] of [["title", "body", sizes.title], ["subtitle", "caption", sizes.subtitle]]) {
      if (n[key] === undefined || kit.fits(role, n[key], room, size)) continue;
      kit.error(`${n.at}.${key}`, `"${n[key]}" is too wide for its row (${Math.floor(Math.max(0, room))} px)`, `shorten it to at most ${kit.maxChars(role, n[key], room)} characters, or shorten the value or the action`);
    }
    const tg = kit.gap("s");
    const textH = kit.line(sizes.title) + (n.subtitle !== undefined ? tg + kit.line(sizes.subtitle) : 0);
    const h = 2 * pad + Math.max(textH, icon, am?.h ?? 0);
    // A row with nothing on the right is sized to its text and centred, so it isn't lopsided.
    const bare = !value && !am;
    const col = bare ? Math.min(room, Math.max(kit.width("body", n.title, sizes.title), n.subtitle !== undefined ? kit.width("caption", n.subtitle, sizes.subtitle) : 0)) : room;
    return { w: availW, h, k: kit.skin.strokePx("card"), pad, g, tg, inner, sizes, icon, value, am, action, bare, room: Math.max(col, 0), textH };
  },
  /** f: {w, h, pw, ph, order, m} */
  build(t, parent, n, kit, f) {
    n = { ...n, icon: kit.icon(n.icon) };
    const m = f.m;
    const id = addPiece(t, parent, "Frame", nameOf(n, n.title, "Row", "Row"), "ListRow/Row", { Size: scaleOf(f.w, f.h, f.pw, f.ph), LayoutOrder: f.order ?? 0 }, kit.skin.fill("card", f.h));
    const ih = f.h - 2 * m.pad;
    padding(t, id, { l: m.pad, r: m.pad, t: m.pad, b: m.pad }, f.w, f.h);
    list(t, id, { vertical: false, gap: m.g, along: m.inner, h: m.bare ? "Center" : "Left", v: "Center" });
    if (m.icon) {
      const icon = addPiece(t, id, "Frame", "Icon", "ListRow/Icon", { Size: scaleOf(ICON, ICON, m.inner, ih), LayoutOrder: 1 }, kit.skin.fill("icon"));
      if (ASSET.test(n.icon)) {
        // The tile is small, so the image keeps the touch inset (and a little slack) on every side.
        const img = r5(1 - (2 * (kit.sp.inset() + 0.25)) / ICON);
        addPiece(t, icon, "ImageLabel", "Image", "ListRow/Image", { Size: [img, 0, img, 0], Position: [0.5, 0, 0.5, 0], AnchorPoint: [0.5, 0.5], Image: n.icon, ScaleType: "Fit", BackgroundTransparency: 1, BorderSizePixel: 0 });
      } else {
        addPiece(t, icon, "TextLabel", "Glyph", "ListRow/Glyph", { Size: [1, 0, r5(GLYPH / ICON), 0], Position: [0.5, 0, 0.5, 0], AnchorPoint: [0.5, 0.5] }, kit.skin.text("title", "iconText", n.icon));
      }
    }
    const col = addPiece(t, id, "Frame", "Text", "ListRow/Text", { Size: scaleOf(m.room, m.textH, m.inner, ih), LayoutOrder: 2 }, kit.skin.clear());
    list(t, col, { vertical: true, gap: m.tg, along: m.textH, h: "Left", v: "Center" });
    kit.from(addPiece(t, col, "TextLabel", "Title", "ListRow/Title", { Size: scaleOf(m.room, kit.line(m.sizes.title), m.room, m.textH), LayoutOrder: 1 },
      kit.skin.text("body", "text", n.title, { align: "Left" })), `${n.at}.title`);
    if (n.subtitle !== undefined) {
      kit.from(addPiece(t, col, "TextLabel", "Subtitle", "ListRow/Subtitle", { Size: scaleOf(m.room, kit.line(m.sizes.subtitle), m.room, m.textH), LayoutOrder: 2 },
        kit.skin.text("caption", "textDim", n.subtitle, { align: "Left" })), `${n.at}.subtitle`);
    }
    if (m.value) {
      kit.from(addPiece(t, id, "TextLabel", "Value", "ListRow/Value", { Size: scaleOf(m.value, kit.line(m.sizes.value), m.inner, ih), LayoutOrder: 3 },
        kit.skin.text("number", "text", n.value)), `${n.at}.value`);
    }
    if (m.action) Button.build(t, id, m.action, kit, { w: m.am.w, h: m.am.h, pw: m.inner, ph: ih, order: 4, m: m.am, name: "Action", tag: "ListRow/Action" });
    return id;
  },
};

/** A run of ListRows ({rows}) in one holder, the list gap apart. */
export const Rows = {
  measure(n, kit, availW) {
    const ms = n.rows.map((r) => ListRow.measure(r, kit, availW));
    const k = Math.max(0, ...ms.map((m) => m.k));
    const g = kit.listGap(k);
    return { w: availW, h: ms.reduce((s, m) => s + m.h, 0) + g * (ms.length - 1), k, g, ms };
  },
  build(t, parent, n, kit, f) {
    const m = f.m;
    const id = addPiece(t, parent, "Frame", "Rows", "ListRow/Rows", { Size: scaleOf(f.w, f.h, f.pw, f.ph), LayoutOrder: f.order ?? 0 }, kit.skin.clear());
    list(t, id, { vertical: true, gap: m.g, along: f.h, h: "Center", v: "Top" });
    n.rows.forEach((r, j) => ListRow.build(t, id, r, kit, { w: f.w, h: m.ms[j].h, pw: f.w, ph: f.h, order: j + 1, m: m.ms[j] }));
    return id;
  },
};

/** The content list with each run of two or more ListRows put in one Rows node. */
export function runsOfRows(content) {
  const out = [];
  for (const c of content) {
    const last = out[out.length - 1];
    if (c.use === "ListRow" && last?.use === "Rows") last.rows.push(c);
    else if (c.use === "ListRow" && last?.use === "ListRow") out[out.length - 1] = { use: "Rows", at: last.at, rows: [last, c] };
    else out.push(c);
  }
  return out;
}
