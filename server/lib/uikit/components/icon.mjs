/**
 * server/lib/uikit/components/icon.mjs
 * An item's icon in its tile (a card's icon tile or stage, a row's icon): an uploaded image, a drawn token, or a glyph.
 *
 * An emoji is drawn over its tile, not in it: Studio draws an emoji at about 0.6 of its font size, so its text box is
 * EMOJI_BOX times the tile, centred, and fills about 0.85 of it (DESIGN.md: icons 0.83-0.9 of their stage). Tile and
 * emoji sit in a clear IconHolder that takes the tile's place in its list, so the tile's edge rule doesn't apply to a
 * picture that overhangs it. A letter stays in its tile.
 *
 * When three or more items of one grid would show the same emoji, each gets a token instead: a capsule in one of the
 * theme's swatch colours (a colour word in the item's name picks the nearest), lit from above, with two light spots.
 */
import { addPiece, r5 } from "./kit.mjs";
import { emojiFor, isEmoji, swatchFor } from "../emoji.mjs";
import { tint } from "../theme.mjs";
import { EMOJI as EMOJI_EM } from "../metrics.mjs";

export const EMOJI_BOX = 1.42;
const TOKEN_MIN = 3; // items of one grid showing one emoji before they get tokens
const TOKEN_ASPECT = 0.78; // a capsule a little taller than wide
const ASSET = /^rbxassetid:\/\//;
const WHITE = "#FFFFFF";

/**
 * A glyph's text in `role`, TextScaled up to Roblox's own cap (100 px) rather than the role's max, so it grows with its
 * stage (fix round 3, H03: the pane's glyph stopped at 64 px). The constraint stays, at 100: lint notes scaled text
 * without one.
 */
export function glyphText(kit, role, g) {
  const text = kit.skin.text(role, "iconText", g);
  text.mods = text.mods.map((m) => (m.class === "UITextSizeConstraint" ? { ...m, props: { ...m.props, MaxTextSize: 100 } } : m));
  return text;
}

/** The glyph an item shows: its icon, an emoji from its name, else its first letter. */
export const glyphOf = (it) => it.icon ?? emojiFor(it.name) ?? Array.from(it.name)[0].toUpperCase();

/** Per item index, the token colour of each item whose emoji repeats TOKEN_MIN times or more in `items`. */
export function tokensFor(items, kit) {
  const sw = kit.theme.swatches ?? [];
  const out = new Map();
  if (!sw.length) return out;
  const glyphs = items.map((it) => (it.state === "locked" || (it.icon && ASSET.test(it.icon)) ? null : glyphOf(it)));
  for (const g of new Set(glyphs)) {
    const idx = glyphs.flatMap((x, i) => (x === g && isEmoji(g) ? [i] : []));
    if (idx.length < TOKEN_MIN) continue;
    // A colour word picks its swatch; the others take the swatches no word took, in order.
    const picked = idx.map((i) => swatchFor(items[i].name, sw));
    const used = new Set(picked.filter((s) => s >= 0));
    let next = 0;
    idx.forEach((i, j) => {
      let s = picked[j];
      if (s < 0) {
        while (used.has(next % sw.length) && used.size < sw.length) next++;
        s = next++ % sw.length;
        used.add(s);
      }
      out.set(i, sw[s]);
    });
  }
  return out;
}

/** A token in colour `hex` in a square tile `side` ref px: it keeps the touch inset inside the tile; its spots sit
 * apart, their pair centred in it, and at least the kit's gap apart (12 px at 1080p) when the token is small. */
export function drawToken(t, tile, hex, side, kit, prefix) {
  const k = r5(Math.min(0.8, 1 - (2 * (kit.sp.inset() + 0.25)) / side));
  // The second spot's top: 0.28 of the token under the first spot's bottom (0.36), more on a token too small for that.
  const y2 = r5(Math.min(0.8, Math.max(0.64, 0.36 + kit.sp.gap() / (k * side))));
  const cap = addPiece(t, tile, "Frame", "Token", `${prefix}/Token`, {
    Size: [r5(TOKEN_ASPECT * k), 0, k, 0], Position: [0.5, 0, 0.5, 0], AnchorPoint: [0.5, 0.5], BackgroundColor3: hex, BackgroundTransparency: 0, BorderSizePixel: 0,
  });
  t.mod(cap, "UIAspectRatioConstraint", { AspectRatio: TOKEN_ASPECT });
  t.mod(cap, "UICorner", { CornerRadius: [0.5, 0] });
  t.mod(cap, "UIGradient", { Color: [[0, WHITE], [1, tint(WHITE, 0.75)]], Rotation: 90 });
  for (const [i, [x, y, w, h, a]] of [[0.22, 0.18, 0.3, 0.18, 0.35], [0.62, y2, 0.16, 0.1, 0.5]].entries()) {
    const spot = addPiece(t, cap, "Frame", `Spot${i + 1}`, `${prefix}/Spot`, { Size: [w, 0, h, 0], Position: [x, 0, y, 0], BackgroundColor3: WHITE, BackgroundTransparency: a, BorderSizePixel: 0 });
    t.mod(spot, "UICorner", { CornerRadius: [0.5, 0] });
  }
  return cap;
}

/**
 * Draw item `it`'s icon under `parent` at `place` (Size and LayoutOrder of a square tile `side` ref px): the tile
 * (fill `fill`, tag `${prefix}/Icon`) with its image, token (colour `token`) or glyph (`glyph`, else the item's; `letter`
 * keeps it in the tile at glyphH of its height, as a lock is). An emoji's ink reaches at most `room` ref px past the
 * tile's sides (a stage that fills its card has little), so its box is smaller there. Returns the tile's id.
 */
export function drawIcon(t, parent, place, side, it, kit, { prefix, fill, token, glyph, glyphH, letter = false, room = Infinity }) {
  const g = glyph ?? glyphOf(it);
  if (!letter && !token && !(it.icon && ASSET.test(it.icon)) && isEmoji(g)) {
    const holder = addPiece(t, parent, "Frame", "IconHolder", `${prefix}/IconHolder`, place, kit.skin.clear());
    const tile = addPiece(t, holder, "Frame", "Icon", `${prefix}/Icon`, { Size: [1, 0, 1, 0] }, fill);
    // Roblox draws scaled text at 100 at most, so that cap lets the emoji grow with its tile and still bounds it.
    const text = glyphText(kit, "title", g);
    const box = r5(Math.min(EMOJI_BOX, (side + 2 * room) / (EMOJI_EM * side)));
    addPiece(t, holder, "TextLabel", "Glyph", `${prefix}/Glyph`, { Size: [box, 0, box, 0], Position: [0.5, 0, 0.5, 0], AnchorPoint: [0.5, 0.5] }, text);
    return tile;
  }
  const tile = addPiece(t, parent, "Frame", "Icon", `${prefix}/Icon`, place, fill);
  if (it.icon && ASSET.test(it.icon)) {
    addPiece(t, tile, "ImageLabel", "Image", `${prefix}/Image`, { Size: [0.8, 0, 0.8, 0], Position: [0.5, 0, 0.5, 0], AnchorPoint: [0.5, 0.5], Image: it.icon, ScaleType: "Fit", BackgroundTransparency: 1, BorderSizePixel: 0 });
  } else if (token) {
    drawToken(t, tile, token, side, kit, prefix);
  } else {
    addPiece(t, tile, "TextLabel", "Glyph", `${prefix}/Glyph`, { Size: [1, 0, r5(glyphH), 0], Position: [0.5, 0, 0.5, 0], AnchorPoint: [0.5, 0.5] }, glyphText(kit, "title", g));
  }
  return tile;
}
