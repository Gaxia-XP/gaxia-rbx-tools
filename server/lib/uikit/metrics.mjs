/**
 * server/lib/uikit/metrics.mjs
 * Text widths from per-font advance tables measured once in Studio
 * (metrics/fonts.json: TextService:GetTextSize per ASCII character at size 100).
 * Summed advances land within about 1-3% of Studio's whole-string widths, so
 * fit checks add MARGIN. Characters outside ASCII count as 0.6 em each, but an emoji is 0.91 em in
 * every font and a variation selector or joiner draws nothing (probe 2026-10-07).
 */
import { readFileSync } from "node:fs";

const TABLE = JSON.parse(readFileSync(new URL("./metrics/fonts.json", import.meta.url), "utf8"));

export const FONTS = Object.freeze(Object.keys(TABLE.advance));
export const MARGIN = 1.05;
const OTHER = 0.6; // em per non-ASCII character
export const EMOJI = 0.91; // em per emoji, in every font
const PICTURE = /\p{Extended_Pictographic}/u;
const NOTHING = new Set([0x200d, 0xfe0e, 0xfe0f]); // joiner, text and emoji presentation selectors

/** Width in px of `text` on one line in `font` at `size` px. */
export function textWidth(text, font, size) {
  const adv = TABLE.advance[font];
  if (!adv) throw new Error(`unknown font ${font} (${FONTS.join(", ")})`);
  let units = 0;
  for (const ch of String(text)) {
    const code = ch.codePointAt(0);
    const i = code - TABLE.first;
    units += i >= 0 && i < adv.length ? adv[i] : NOTHING.has(code) ? 0 : (PICTURE.test(ch) ? EMOJI : OTHER) * TABLE.size;
  }
  return (units * size) / TABLE.size;
}

/** Does `text` fit on one line, with MARGIN, in a box `boxW` x `boxH` at `size`? */
export function oneLineFits(text, font, size, boxW, boxH) {
  return textWidth(text, font, size) * MARGIN <= boxW && size <= boxH;
}

/**
 * `text` broken greedily between words into lines at most `boxW` px wide (with MARGIN) at `size`: {lines, w} (w: the
 * widest line), or null when a word alone is wider than the box (TextWrapped would break it mid-word).
 */
export function wrapLines(text, font, size, boxW) {
  let lines = 0, w = 0, cur = null;
  for (const word of String(text).split(" ").filter(Boolean)) {
    const next = cur === null ? word : `${cur} ${word}`;
    if (textWidth(next, font, size) * MARGIN <= boxW) cur = next;
    else if (textWidth(word, font, size) * MARGIN <= boxW) {
      w = Math.max(w, textWidth(cur, font, size));
      [lines, cur] = [lines + 1, word];
    } else return null;
  }
  if (cur !== null) [lines, w] = [lines + 1, Math.max(w, textWidth(cur, font, size))];
  return { lines, w };
}

/**
 * The size TextScaled reaches with TextWrapped in the box: the largest whole size, clamped to {min, max}, whose greedy
 * word wrap stacks within the box's height; null below min. {size, lines, w}.
 */
export function largestWrapped(text, font, boxW, boxH, { min, max }) {
  for (let s = Math.floor(Math.min(max, boxH) + 1e-6); s >= min; s--) {
    const r = wrapLines(text, font, s, boxW);
    if (r && r.lines * s <= boxH + 1e-6) return { size: s, ...r };
  }
  return null;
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
