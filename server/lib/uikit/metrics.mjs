/**
 * server/lib/uikit/metrics.mjs
 * Text widths from per-font advance tables measured once in Studio
 * (metrics/fonts.json: TextService:GetTextSize per ASCII character at size 100).
 * Summed advances land within about 1-3% of Studio's whole-string widths, so
 * fit checks add MARGIN. Characters outside ASCII count as 0.6 em each.
 */
import { readFileSync } from "node:fs";

const TABLE = JSON.parse(readFileSync(new URL("./metrics/fonts.json", import.meta.url), "utf8"));

export const FONTS = Object.freeze(Object.keys(TABLE.advance));
export const MARGIN = 1.05;
const OTHER = 0.6; // em per non-ASCII character

/** Width in px of `text` on one line in `font` at `size` px. */
export function textWidth(text, font, size) {
  const adv = TABLE.advance[font];
  if (!adv) throw new Error(`unknown font ${font} (${FONTS.join(", ")})`);
  let units = 0;
  for (const ch of String(text)) {
    const code = ch.codePointAt(0);
    const i = code - TABLE.first;
    units += i >= 0 && i < adv.length ? adv[i] : OTHER * TABLE.size;
  }
  return (units * size) / TABLE.size;
}

/** Does `text` fit on one line, with MARGIN, in a box `boxW` x `boxH` at `size`? */
export function oneLineFits(text, font, size, boxW, boxH) {
  return textWidth(text, font, size) * MARGIN <= boxW && size <= boxH;
}

/**
 * The size TextScaled reaches on one line in the box, clamped to {min, max}; null below min.
 * Studio renders whole sizes, the largest that fits: a box 11.9998 px tall shows 11 px
 * text (probe P13). The 1e-6 absorbs float noise in boxes sized exactly.
 */
export function largestOneLine(text, font, boxW, boxH, { min, max }) {
  const perPx = textWidth(text, font, 1) * MARGIN;
  const size = Math.floor(Math.min(max, boxH, perPx > 0 ? boxW / perPx : Infinity) + 1e-6);
  return size >= min ? size : null;
}
