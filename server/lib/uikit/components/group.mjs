/**
 * server/lib/uikit/components/group.mjs
 * Group: a row or column of Buttons, Bars and Texts with a theme gap. In a
 * row, Buttons and Texts keep their natural width and Bars share what is left;
 * in a column, a theme may stretch every Button to the column's width.
 */
import { addPiece, scaleOf, nameOf, list } from "./kit.mjs";
import { Text } from "./text.mjs";
import { Button } from "./button.mjs";
import { Bar } from "./bar.mjs";

const ITEMS = { Text, Button, Bar };
const ALIGN = { start: "Left", center: "Center", end: "Right" };

export const Group = {
  measure(n, kit, availW) {
    const row = n.direction === "row";
    let ms;
    if (row) {
      ms = n.content.map((c) => (c.use === "Bar" ? null : ITEMS[c.use].measure(c, kit, availW)));
      const k = Math.max(0, ...ms.filter(Boolean).map((m) => m.k));
      const g = kit.gap(n.gap, k);
      const fixed = ms.filter(Boolean).reduce((s, m) => s + m.w, 0) + g * (n.content.length - 1);
      const bars = n.content.filter((c) => c.use === "Bar").length;
      if (bars) {
        const share = (availW - fixed) / bars;
        ms = ms.map((m, i) => m ?? Bar.measure(n.content[i], kit, Math.max(share, 0)));
      } else if (fixed > availW) {
        kit.error(`${n.at}.content`, `the row is ${Math.ceil(fixed)} px wide and its place has ${Math.floor(availW)} px`, 'use "direction": "column", or move some items to another Group');
      }
      return { w: availW, h: Math.max(0, ...ms.map((m) => m.h)), k, g, ms };
    }
    // A theme that fills its columns (Candy Night, Gacha Gold) gives every Button the column's width: one stack.
    const fill = kit.theme.layout.buttons?.column === "fill";
    ms = n.content.map((c) => {
      const m = ITEMS[c.use].measure(c, kit, availW);
      return fill && c.use === "Button" ? { ...m, w: availW } : m;
    });
    const k = Math.max(0, ...ms.map((m) => m.k));
    const g = kit.gap(n.gap, k);
    return { w: availW, h: ms.reduce((s, m) => s + m.h, 0) + g * (ms.length - 1), k, g, ms };
  },
  build(t, parent, n, kit, f) {
    const m = f.m;
    const row = n.direction === "row";
    const id = addPiece(t, parent, "Frame", nameOf(n, undefined, "", "Group"), "Group/Group", { Size: scaleOf(f.w, f.h, f.pw, f.ph), LayoutOrder: f.order ?? 0 }, kit.skin.clear());
    list(t, id, { vertical: !row, gap: m.g, along: row ? f.w : f.h, h: ALIGN[n.align], v: "Center" });
    n.content.forEach((c, i) => ITEMS[c.use].build(t, id, c, kit, { w: m.ms[i].w, h: m.ms[i].h, pw: f.w, ph: f.h, order: i + 1, m: m.ms[i] }));
    return id;
  },
};
