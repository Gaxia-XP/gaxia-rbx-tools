/**
 * server/lib/uikit/components/kit.mjs
 * What every component compiler shares: the theme's skin, the reference
 * spacing and text sizes (scale.mjs), and small builders for text, buttons
 * and chips. Components lay out on the reference screen (640x360) in px and
 * emit Scale (px over the parent's px), so a container grows like a picture;
 * scale.mjs shows the px hold on all seven screens.
 */
import { refSpacing, GROW, WINDOW_GROW, DESIGN_TEXT } from "../scale.mjs";
import { makeSkin } from "../skin.mjs";
import { textWidth, largestOneLine, wrapLines, MARGIN } from "../metrics.mjs";
import { pascal } from "../nodes.mjs";

const SLACK = 0.5; // px added to text boxes so rounding never lands a size exactly on its limit
const GAP_SLACK = 0.25; // px added to minimum gaps and insets, for the same reason
const LINE_SLACK = 0.5; // px added to a text box's height: Studio shows whole sizes, so 11.9998 px tall shows 11 px text

/** Scale with 5 decimals (0.006 px on the reference screen). */
export const r5 = (x) => Math.round(x * 1e5) / 1e5;

/** A box w x h px inside a parent box pw x ph px, as a Scale UDim2. */
export const scaleOf = (w, h, pw, ph) => [r5(w / pw), 0, r5(h / ph), 0];

/** A name for a component: the spec's `name`, else its text in PascalCase (at most 24 letters) plus `suffix`. */
export function nameOf(n, text, suffix, fallback) {
  if (n.name) return n.name;
  const base = text === undefined ? "" : pascal(text, "").slice(0, 24);
  return base ? `${base}${suffix}` : fallback;
}

/**
 * @param {object} theme  a loaded theme
 * @param {object} opts   repairs from fix.mjs: {cols: {gridAt: n}, raise: {worldAt: SizeOffset Y}, range: {worldAt: studs}, spacing: {rootName: steps}}
 */
export function makeKit(theme, opts = {}) {
  const skin = makeSkin(theme);
  const sp = refSpacing(GROW);
  const base = sp.gap(0) + GAP_SLACK;
  const more = () => 1 + 0.25 * kit.boost; // each repair step adds a quarter to gaps and padding
  const kit = {
    theme, skin, sp, base, opts,
    grow: theme.layout?.windowGrow ?? WINDOW_GROW, // the most a window or page grows past its reference size
    errors: [], leftOut: [], fixed: [],
    boost: 0, // spacing steps for the root being compiled (opts.spacing)
    origin: new Map(), // node id -> the spec path its text comes from
    said: new Map(), // node id -> its text as the spec wrote it, when the theme draws it otherwise (upper case)
    grids: new Map(), // ItemGrid node id -> {at, cols}
    error(at, problem, fix) {
      kit.errors.push({ at, problem, fix });
    },
    /** A spec's icon, or undefined when the theme uses words (layout.icons false); then the build says so once. */
    icon(v) {
      if (v === undefined || theme.layout?.icons !== false) return v;
      const note = `icons left out: ${theme.title} uses words`;
      if (!kit.fixed.includes(note)) kit.fixed.push(note);
      return undefined;
    },
    /** Remember which spec path made node `id`'s text (fix.mjs names it in a NEEDS issue). */
    from(id, at, text) {
      kit.origin.set(id, at);
      if (text !== undefined) kit.said.set(id, text);
      return id;
    },
    /** The gap between siblings whose drawn boxes have k px of outer stroke, at spacing step `step` (s, m, l). */
    gap: (step, k = 0) => Math.max(theme.spacing[step] * base, sp.gap(k) + GAP_SLACK) * more(),
    /** The gap between siblings of one list that each draw a box with k px of outer stroke (A1 §2.6). */
    listGap: (k = 0) => (sp.list(k) + GAP_SLACK) * more(),
    /** Padding that keeps children with k px of stroke clear of their box's edge, at least spacing step `step`. */
    pad: (step, k = 0) => Math.max(theme.spacing[step] * base, sp.inset(k) + GAP_SLACK) * more(),
    /** The height of a box that shows text of `size` px at that size. */
    line: (size) => size + LINE_SLACK,
    /** The size a role's text is designed at: the theme's DESIGN.md size, within the role's sizes. */
    size: (role) => Math.min(theme.text[role].max, Math.max(theme.text[role].min, theme.text[role].design ?? DESIGN_TEXT[role])),
    /** One line of `s` in `role` at `size`: its width with the fit margin, the glyph outline and a little slack. */
    width: (role, s, size) => textWidth(skin.label(role, s), theme.font[role], size) * MARGIN + 2 * skin.textStrokePx(role) + SLACK,
    /** Does `s` fit one line of a w x h box at the role's smallest size? */
    fits: (role, s, w, h) => largestOneLine(skin.label(role, s), theme.font[role], w - 2 * skin.textStrokePx(role), h, { min: theme.text[role].min, max: theme.text[role].max }) !== null,
    /** Does `s` fit a box `w` px wide in at most `lines` lines (TextWrapped, broken between words) at the role's smallest size? */
    fitsLines(role, s, w, lines) {
      const r = wrapLines(skin.label(role, s), theme.font[role], theme.text[role].min, w - 2 * skin.textStrokePx(role));
      return r !== null && r.lines <= lines;
    },
    /** The most characters of `s` that fit a box `w` px wide at the role's smallest size. */
    maxChars(role, s, w) {
      const chars = Array.from(String(s));
      let n = chars.length;
      while (n > 1 && !kit.fits(role, chars.slice(0, n).join(""), w, theme.text[role].min)) n--;
      return n;
    },
  };
  return kit;
}

/** Add a node with `place` (Size, Position, ...) and a skin piece ({props, mods}); later pieces win on shared props. */
export function addPiece(t, parent, cls, name, tag, place, ...pieces) {
  const props = { ...place };
  for (const p of pieces) Object.assign(props, p.props);
  const id = t.add(parent, cls, name, props, tag);
  for (const p of pieces) for (const m of p.mods ?? []) t.mod(id, m.class, { ...m.props });
  return id;
}

/** UIPadding of px on each side of a w x h box, as Scale of that box. */
export function padding(t, id, { l = 0, r = 0, t: top = 0, b = 0 }, w, h) {
  t.mod(id, "UIPadding", { PaddingLeft: [r5(l / w), 0], PaddingRight: [r5(r / w), 0], PaddingTop: [r5(top / h), 0], PaddingBottom: [r5(b / h), 0] });
}

/** A UIListLayout whose gap is `gap` px of a box `along` px long (Scale, so it grows with the box). */
export function list(t, id, { vertical = true, gap = 0, along = 1, h = "Center", v = "Center" }) {
  t.mod(id, "UIListLayout", {
    FillDirection: vertical ? "Vertical" : "Horizontal", Padding: [r5(gap / along), 0], SortOrder: "LayoutOrder",
    HorizontalAlignment: h, VerticalAlignment: v,
  });
}

export const TEXT_COLOR = { display: "text", title: "text", body: "text", caption: "textDim", number: "text", button: "text" };
export const ON = { primary: "onPrimary", secondary: "onSecondary", danger: "onDanger", premium: "onPremium", plain: "onPlain" };

/**
 * A world GUI's root with every property set: Instance.new's defaults differ from
 * Studio's Insert menu (ZIndexBehavior Global, ResetOnSpawn true, a SurfaceGui's
 * SizingMode FixedSize; probe notes, World GUIs).
 */
export function worldRootProps(cls, props, theme) {
  const common = { Enabled: true, ResetOnSpawn: false, ZIndexBehavior: "Sibling", LightInfluence: theme.world.lightInfluence, Brightness: 1, ClipsDescendants: false };
  if (cls === "BillboardGui") return { ...common, Active: false, SizeOffset: [0, 0], ...props };
  return { ...common, SizingMode: "PixelsPerStud", ZOffset: 0, ...props };
}
