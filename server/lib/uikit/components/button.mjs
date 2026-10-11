/**
 * server/lib/uikit/components/button.mjs
 * Button: a filled TextButton sized to its label, 44 px tall, with a 44x44
 * floor. A glyph icon leads the label; an asset icon sits left of it.
 */
import { addPiece, scaleOf, nameOf, padding, r5, ON } from "./kit.mjs";
import { unboxed } from "../emoji.mjs";

const ASSET = /^rbxassetid:\/\//;

/** The label and icon a button draws: no icon where the theme uses words, and no emoji Roblox draws on its own box. */
function faceOf(n, kit) {
  const icon = kit.icon(n.icon);
  const label = unboxed(n.label), glyph = icon && !ASSET.test(icon) ? unboxed(icon) : { text: icon, found: [] };
  if (!label.text) return { label: n.label, icon: glyph.text || undefined, found: glyph.found };
  return { label: label.text, icon: glyph.text || undefined, found: [...label.found, ...glyph.found] };
}
const shown = (f) => (f.icon && !ASSET.test(f.icon) ? `${f.icon} ${f.label}` : f.label);
/** The fill a button is drawn with: the theme's button for the colour the user named, else its style's. */
const fillOf = (n, kit) => kit.theme.layout.buttons?.colors?.[n.color] ?? n.style;

export const Button = {
  measure(n, kit, availW) {
    const S = kit.size("button");
    const h = kit.sp.target;
    const padX = Math.max(kit.sp.inset(kit.skin.textStrokePx("button")), 0.75 * S);
    const face = faceOf(n, kit);
    const icon = face.icon && ASSET.test(face.icon) ? 1.25 * S : 0;
    const iconGap = icon ? kit.gap("s") : 0;
    const text = shown(face);
    let w = Math.max(h, kit.width("button", text, S) + 2 * padX + icon + iconGap);
    if (w > availW) {
      const room = availW - 2 * padX - icon - iconGap;
      if (!kit.fits("button", text, room, S)) {
        kit.error(`${n.at}.label`, `"${n.label}" is too wide for its place (${Math.floor(availW)} px)`, `shorten it to at most ${kit.maxChars("button", n.label, room)} characters, or give the button its own row`);
      }
      w = availW;
    }
    return { w, h, k: kit.skin.strokePx(fillOf(n, kit)), S, padX, icon, iconGap, natural: w };
  },
  /** f: {w, h, pw, ph, order, m (the measure), name?, tag?} */
  build(t, parent, n, kit, f) {
    const m = f.m;
    const face = faceOf(n, kit);
    const note = `Button "${n.label}": ${face.found.join(" ")} left out (Roblox draws it on its own box)`;
    if (face.found.length && !kit.fixed.includes(note)) kit.fixed.push(note);
    const fill = fillOf(n, kit);
    // A colour the theme has no button for: the style's colour, said once.
    const missing = n.color && fill === n.style && !kit.theme.layout.buttons?.colors?.[n.color] ? `${kit.theme.title} has no ${n.color} button; "${n.label}" is drawn ${n.style}` : null;
    if (missing && !kit.fixed.includes(missing)) kit.fixed.push(missing);
    const id = addPiece(t, parent, "TextButton", f.name ?? nameOf(n, n.label, "Button", "Button"), f.tag ?? "Button/Button",
      { Size: scaleOf(f.w, f.h, f.pw, f.ph), LayoutOrder: f.order ?? 0, AutoButtonColor: true, ...(f.place ?? {}) },
      kit.skin.text("button", ON[fill], shown(face)),
      kit.skin.fill(fill, f.h));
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
        Image: face.icon, ScaleType: "Fit", BackgroundTransparency: 1, BorderSizePixel: 0,
      });
    }
    return id;
  },
};
