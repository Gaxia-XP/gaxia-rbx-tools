/**
 * server/lib/uikit/components/button.mjs
 * Button: a filled TextButton sized to its label, 44 px tall, with a 44x44
 * floor. A glyph icon leads the label; an asset icon sits left of it.
 */
import { addPiece, scaleOf, nameOf, padding, r5, ON } from "./kit.mjs";

const ASSET = /^rbxassetid:\/\//;
const shown = (n) => (n.icon && !ASSET.test(n.icon) ? `${n.icon} ${n.label}` : n.label);

export const Button = {
  measure(n, kit, availW) {
    const S = kit.size("button");
    const h = kit.sp.target;
    const padX = Math.max(kit.sp.inset(kit.skin.textStrokePx("button")), 0.75 * S);
    const icon = n.icon && ASSET.test(n.icon) ? 1.25 * S : 0;
    const iconGap = icon ? kit.gap("s") : 0;
    const text = shown(n);
    let w = Math.max(h, kit.width("button", text, S) + 2 * padX + icon + iconGap);
    if (w > availW) {
      const room = availW - 2 * padX - icon - iconGap;
      if (!kit.fits("button", text, room, S)) {
        kit.error(`${n.at}.label`, `"${n.label}" is too wide for its place (${Math.floor(availW)} px)`, `shorten it to at most ${kit.maxChars("button", n.label, room)} characters, or give the button its own row`);
      }
      w = availW;
    }
    return { w, h, k: kit.skin.strokePx(n.style), S, padX, icon, iconGap, natural: w };
  },
  /** f: {w, h, pw, ph, order, m (the measure), name?, tag?} */
  build(t, parent, n, kit, f) {
    const m = f.m;
    const id = addPiece(t, parent, "TextButton", f.name ?? nameOf(n, n.label, "Button", "Button"), f.tag ?? "Button/Button",
      { Size: scaleOf(f.w, f.h, f.pw, f.ph), LayoutOrder: f.order ?? 0, AutoButtonColor: true, ...(f.place ?? {}) },
      kit.skin.text("button", ON[n.style], shown(n)),
      kit.skin.fill(n.style, f.h));
    const v = (f.h - kit.line(m.S)) / 2;
    // A button stretched past its label's width (a column that fills) keeps its icon beside the label, both centred.
    const extra = m.icon ? Math.max(0, f.w - m.natural) / 2 : 0;
    padding(t, id, { l: extra + m.padX + m.icon + m.iconGap, r: extra + m.padX, t: v, b: v }, f.w, f.h);
    t.mod(id, "UISizeConstraint", { MinSize: [44, 44] });
    kit.from(id, `${n.at}.label`);
    if (m.icon) {
      // Children sit in the padded box, so the icon steps back into the left padding.
      const cw = f.w - 2 * (extra + m.padX) - m.icon - m.iconGap, ch = kit.line(m.S);
      addPiece(t, id, "ImageLabel", "Icon", "Button/Icon", {
        Size: scaleOf(m.icon, m.icon, cw, ch), Position: [r5(-(m.icon + m.iconGap) / cw), 0, 0.5, 0], AnchorPoint: [0, 0.5],
        Image: n.icon, ScaleType: "Fit", BackgroundTransparency: 1, BorderSizePixel: 0,
      });
    }
    return id;
  },
};
