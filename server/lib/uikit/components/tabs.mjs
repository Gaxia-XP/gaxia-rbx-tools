/**
 * server/lib/uikit/components/tabs.mjs
 * Tabs: a static tab bar, first in a Panel's content. Each tab is as wide as
 * its label (at least 44 px), left to right; the selected one is drawn raised
 * with text, the others as dim text on the panel. A theme with segment tabs
 * (Candy Night) draws equal-width tab buttons: the selected one gold, the
 * others grape (plain). Switching tabs needs a script (M2), so nothing here runs.
 */
import { addPiece, scaleOf, nameOf, padding, list } from "./kit.mjs";

const SEGMENT = 0.22; // a segment tab's share of the bar, when the labels leave room (DESIGN.md: 21% of the panel)
const WIDE = 2; // a tab wider than twice its height must be at least half full (the lint's "content fills" rule)

export const Tabs = {
  measure(n, kit, availW) {
    const S = kit.size("body");
    const seg = kit.theme.layout.tabs === "segments";
    const k = seg ? kit.skin.strokePx("plain") : kit.skin.strokePx("card");
    const g = seg ? kit.gap("s", k) : kit.gap("s");
    const padX = Math.max(kit.sp.inset(kit.skin.textStrokePx("body")), 0.5 * S);
    let ws = n.tabs.map((label) => Math.max(kit.sp.target, kit.width("body", label, S) + 2 * padX));
    if (seg) {
      // Equal widths: the widest label's, grown toward SEGMENT of the bar up to WIDE heights; past that only when every
      // label still fills half its tab, else each tab keeps its own width.
      const ink = n.tabs.map((label) => kit.width("body", label, S));
      const w = Math.max(...ws, Math.min(SEGMENT * availW, (availW - g * (ws.length - 1)) / ws.length, WIDE * kit.sp.target - 0.01));
      if (w <= WIDE * kit.sp.target || ink.every((x) => x >= w / 2)) ws = ws.map(() => w);
    }
    const total = ws.reduce((s, w) => s + w, 0) + g * (ws.length - 1);
    if (total > availW) {
      const longest = n.tabs[ws.indexOf(Math.max(...ws))];
      kit.error(`${n.at}.tabs`, `the tabs are ${Math.ceil(total)} px wide and their bar has ${Math.floor(availW)} px`, `shorten the longest labels ("${longest}" first), or use fewer tabs`);
    }
    return { w: availW, h: kit.sp.target, k, S, g, padX, ws, seg };
  },
  /** f: {w, h, pw, ph, order, m} */
  build(t, parent, n, kit, f) {
    const m = f.m;
    const id = addPiece(t, parent, "Frame", nameOf(n, undefined, "", "Tabs"), "Tabs/Tabs", { Size: scaleOf(f.w, f.h, f.pw, f.ph), LayoutOrder: f.order ?? 0 }, kit.skin.clear());
    list(t, id, { vertical: false, gap: m.g, along: f.w, h: "Left", v: "Center" });
    n.tabs.forEach((label, i) => {
      const on = i + 1 === n.selected;
      const look = m.seg ? [kit.skin.text("body", on ? "onSecondary" : "textDim", label), kit.skin.fill(on ? "secondary" : "plain", f.h)]
        : [kit.skin.text("body", on ? "text" : "textDim", label), on ? kit.skin.fill("card", f.h) : kit.skin.clear()];
      const tab = addPiece(t, id, "TextButton", nameOf({}, label, "Tab", "Tab"), "Tabs/Tab", { Size: scaleOf(m.ws[i], f.h, f.w, f.h), LayoutOrder: i + 1, AutoButtonColor: true }, ...look);
      kit.from(tab, `${n.at}.tabs[${i}]`);
      const v = (f.h - kit.line(m.S)) / 2;
      padding(t, tab, { l: m.padX, r: m.padX, t: v, b: v }, m.ws[i], f.h);
      t.mod(tab, "UISizeConstraint", { MinSize: [44, 44] });
    });
    return id;
  },
};
