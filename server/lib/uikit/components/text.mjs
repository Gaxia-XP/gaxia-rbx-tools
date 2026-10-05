/**
 * server/lib/uikit/components/text.mjs
 * Text: one line in a role's font and colour, boxed to the role's design size.
 */
import { addPiece, scaleOf, nameOf, TEXT_COLOR } from "./kit.mjs";

export const Text = {
  /** The reference box (px) the text wants in a place `availW` px wide; k is the outer stroke it draws. */
  measure(n, kit, availW) {
    const S = kit.size(n.role);
    if (!kit.fits(n.role, n.text, availW, S)) {
      kit.error(`${n.at}.text`, `"${n.text}" is too wide for its place (${Math.floor(availW)} px at the smallest text size)`, `shorten it to at most ${kit.maxChars(n.role, n.text, availW)} characters`);
    }
    return { w: Math.min(availW, kit.width(n.role, n.text, S)), h: kit.line(S), k: 0 };
  },
  /** f: {w, h, pw, ph, order, color?, align?} in reference px. */
  build(t, parent, n, kit, f) {
    return kit.from(addPiece(t, parent, "TextLabel", nameOf(n, n.text, "Label", "Label"), "Text/Text",
      { Size: scaleOf(f.w, f.h, f.pw, f.ph), LayoutOrder: f.order ?? 0 },
      kit.skin.text(n.role, f.color ?? TEXT_COLOR[n.role], n.text, { align: f.align ?? "Center" })), `${n.at}.text`);
  },
};
