/**
 * server/lib/uikit/components/tabs.mjs
 * Tabs: a static tab bar, first in a Panel's content. Each tab is as wide as
 * its label (at least 44 px), left to right; the selected one is drawn raised
 * with text, the others as dim text on the panel. Switching tabs needs a
 * script (M2), so nothing here runs.
 */
import { addPiece, scaleOf, nameOf, padding, list } from "./kit.mjs";

export const Tabs = {
  measure(n, kit, availW) {
    const S = kit.size("body");
    const g = kit.gap("s");
    const padX = Math.max(kit.sp.inset(kit.skin.textStrokePx("body")), 0.5 * S);
    const ws = n.tabs.map((label) => Math.max(kit.sp.target, kit.width("body", label, S) + 2 * padX));
    const total = ws.reduce((s, w) => s + w, 0) + g * (ws.length - 1);
    if (total > availW) {
      const longest = n.tabs[ws.indexOf(Math.max(...ws))];
      kit.error(`${n.at}.tabs`, `the tabs are ${Math.ceil(total)} px wide and their bar has ${Math.floor(availW)} px`, `shorten the longest labels ("${longest}" first), or use fewer tabs`);
    }
    return { w: availW, h: kit.sp.target, k: kit.skin.strokePx("card"), S, g, padX, ws };
  },
  /** f: {w, h, pw, ph, order, m} */
  build(t, parent, n, kit, f) {
    const m = f.m;
    const id = addPiece(t, parent, "Frame", nameOf(n, undefined, "", "Tabs"), "Tabs/Tabs", { Size: scaleOf(f.w, f.h, f.pw, f.ph), LayoutOrder: f.order ?? 0 }, kit.skin.clear());
    list(t, id, { vertical: false, gap: m.g, along: f.w, h: "Left", v: "Center" });
    n.tabs.forEach((label, i) => {
      const on = i + 1 === n.selected;
      const tab = addPiece(t, id, "TextButton", nameOf({}, label, "Tab", "Tab"), "Tabs/Tab", { Size: scaleOf(m.ws[i], f.h, f.w, f.h), LayoutOrder: i + 1, AutoButtonColor: true },
        kit.skin.text("body", on ? "text" : "textDim", label), on ? kit.skin.fill("card", f.h) : kit.skin.clear());
      kit.from(tab, `${n.at}.tabs[${i}]`);
      const v = (f.h - kit.line(m.S)) / 2;
      padding(t, tab, { l: m.padX, r: m.padX, t: v, b: v }, m.ws[i], f.h);
      t.mod(tab, "UISizeConstraint", { MinSize: [44, 44] });
    });
    return id;
  },
};
