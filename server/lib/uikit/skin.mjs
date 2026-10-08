/**
 * server/lib/uikit/skin.mjs
 * Turn a theme into the props and modifiers of each kind of surface and text.
 * Components ask for "a primary button fill" or "title text on the surface";
 * only this file knows what that means in a given theme.
 */
import { tint } from "./theme.mjs";

const FILLS = {
  panel: { bg: "surface", corner: "panel", stroke: "panel" },
  card: { bg: "raised", corner: "card", stroke: "card" },
  chip: { bg: "chip", corner: "chip" },
  header: { bg: "header", corner: "card" },
  primary: { bg: "primary", corner: "button", stroke: "button", edge: "primaryEdge", gradient: true },
  secondary: { bg: "secondary", corner: "button", stroke: "button", edge: "secondaryEdge", gradient: true },
  danger: { bg: "danger", corner: "button", stroke: "button", edge: "dangerEdge", gradient: true },
  premium: { bg: "premium", corner: "button", stroke: "button", edge: "premiumEdge", gradient: true },
  plain: { bg: "plain", corner: "button", stroke: "button", edge: "plainEdge", gradient: true }, // a grape button in a Candy Night panel
  track: { bg: "track", corner: "bar", stroke: "bar", inner: true }, // a theme's stroke.bar draws a rim inside the track
  well: { bg: "well", corner: "card" }, // a page's scrolling area (role well, else track): a pill corner on a big box draws an oval
  health: { bg: "health", corner: "bar" },
  energy: { bg: "energy", corner: "bar" },
  xp: { bg: "xp", corner: "bar" },
  custom: { bg: "custom", corner: "bar" },
  hud: { bg: "hud", corner: "chip" },
  banner: { bg: "header", corner: "pill" }, // a sign's title on a header pill (Candy Night)
  world: { bg: "world", corner: "world", stroke: "world", inner: true }, // a stroke.world rim inside the plate
  sign: { bg: "sign", corner: "sign", stroke: "sign", inner: true }, // a stroke.sign rim inside the board
  icon: { bg: "icon", corner: "icon" },
  stage: { bg: "chip", corner: "icon" }, // a shop card's sunken icon stage (Candy Night)
  pane: { bg: "chip", corner: "card" }, // the shop's sunken detail pane; drawn with a rim edge
  pill: { bg: "raised", corner: "chip" }, // a price or state pill on the sunken pane
  rule: { bg: "rule" },
  hairline: { bg: "hairline" }, // the 1 px rule under each row of a ledger (After Hours)
};

const EPS = 0.001;
const r4 = (x) => Math.round(x * 1e4) / 1e4;

/**
 * The UIGradient stops of a button face `h` reference px tall, top to bottom; null when it draws
 * none. A gradient multiplies the fill, so white keeps it and grey darkens it: the rim is the top
 * `rim.px` left white while the rest darkens by `rim.shade`; a split face darkens its lower half
 * by `face.shade`; a gloss face darkens evenly to `face.shade` at the bottom; the lip is the bottom
 * `lip.px` at `1 - lip.shade`. With `lipOnly` (cards), the lip alone, over a gloss of `shade` when the card is lit.
 */
export function faceStops(theme, h, { lipOnly = false, shade = 0 } = {}) {
  const rim = lipOnly ? null : theme.rim;
  const face = lipOnly ? { kind: shade > 0 ? "gloss" : "flat", shade } : theme.face;
  const lip = theme.lip;
  if (!rim && !lip && face.kind === "flat") return null;
  const k = rim ? 1 - rim.shade : 1;
  const top = rim ? r4(rim.px / h) : 0;
  const bottom = lip ? r4(1 - lip.px / h) : 1;
  const at = (t) => (face.kind === "gloss" ? k * (1 - face.shade * t) : face.kind === "split" && t > 0.5 ? k * (1 - face.shade) : k);
  const stops = [];
  const add = (t, m) => stops.push([r4(t), tint("#FFFFFF", m)]);
  if (rim) {
    add(0, 1);
    add(top, 1);
  }
  const from = rim ? top + EPS : 0;
  add(from, at(from));
  if (face.kind === "split") {
    add(0.5, at(0.5));
    add(0.5 + EPS, at(1));
  }
  add(bottom, at(bottom));
  if (lip) {
    add(bottom + EPS, 1 - lip.shade);
    add(1, 1 - lip.shade);
  }
  return stops;
}

export function makeSkin(theme) {
  const C = theme.color;
  const strokeOf = (kind) => {
    const f = FILLS[kind];
    if (kind === "panel" && theme.frame) return { px: theme.frame[0] + theme.frame[1], color: C.outline };
    const s = f.stroke ? theme.stroke[f.stroke] : null;
    if (!s) return null;
    const color = f.edge ?? s.color;
    return C[color] ? { px: s.px, color: C[color] } : null;
  };
  const label = (role, s) => {
    let out = String(s);
    if (theme.text[role]?.upper) out = out.toUpperCase();
    if (role === "button" && theme.button.brackets) out = `[ ${out} ]`;
    return out;
  };
  const skin = {
    theme,
    /**
     * Props and modifiers of a filled surface of `kind` (panel, card, chip, header, primary, ...);
     * `h`, its height in reference px, places a button's rim and lip and a card's lip. With
     * `edge` (a colour role), the stroke is drawn inside the box in that colour instead.
     */
    fill(kind, h, { edge } = {}) {
      const f = FILLS[kind];
      if (!f) throw new Error(`no fill kind ${kind}`);
      const mods = [];
      const c = f.corner === "pill" ? "pill" : theme.corner[f.corner];
      if (c !== 0 && c !== undefined) mods.push({ class: "UICorner", props: { CornerRadius: c === "pill" ? [0.5, 0] : [0, c] } });
      if (kind === "panel" && theme.frame) {
        // Stacked Outer strokes draw the thicker behind (probes F, G): an outline ring, the edge colour, an outline inside.
        const [outer, colour, inner] = theme.frame;
        const ring = (pos, px, color) => mods.push({ class: "UIStroke", props: { ApplyStrokeMode: "Border", BorderStrokePosition: pos, Thickness: px, Color: color } });
        ring("Outer", outer + colour, C.outline);
        ring("Outer", colour, C.panelEdge);
        if (inner > 0) ring("Inner", inner, C.outline);
      } else if (edge) {
        const px = theme.stroke[f.stroke]?.px ?? 2;
        mods.push({ class: "UIStroke", props: { ApplyStrokeMode: "Border", BorderStrokePosition: "Inner", Thickness: px, Color: C[edge] } });
      } else {
        const s = strokeOf(kind);
        if (s) mods.push({ class: "UIStroke", props: { ApplyStrokeMode: "Border", ...(f.inner ? { BorderStrokePosition: "Inner" } : {}), Thickness: s.px, Color: s.color } });
      }
      if (f.gradient && !(h > 0)) throw new Error(`fill ${kind} needs the button's height`);
      const lit = theme.depth[kind];
      const shade = lit?.shade ?? 0;
      const stops = f.gradient ? faceStops(theme, h) : kind === "card" && h ? faceStops(theme, h, { lipOnly: true, shade })
        : lit ? [[0, "#FFFFFF"], [1, tint("#FFFFFF", 1 - shade)]] : null;
      if (stops) mods.push({ class: "UIGradient", props: { Color: stops, Rotation: 90 } });
      const sh = lit?.shadow;
      if (sh) mods.push({ class: "UIShadow", props: { Color: C.outline ?? "#000000", Transparency: sh.transparency, Offset: [0, 0, sh.offset, 0], BlurRadius: [sh.blur, 0] } });
      return { props: { BackgroundColor3: C[lit ? lit.top : f.bg], BackgroundTransparency: 0, BorderSizePixel: 0 }, mods };
    },
    /** The outer stroke a fill draws past its box, in px. */
    strokePx(kind) {
      return FILLS[kind]?.inner ? 0 : strokeOf(kind)?.px ?? 0;
    },
    /** The stroke a fill draws inside its box (a rim), in px: its content keeps clear of it. */
    innerPx(kind) {
      return FILLS[kind]?.inner ? strokeOf(kind)?.px ?? 0 : 0;
    },
    clear() {
      return { props: { BackgroundTransparency: 1, BorderSizePixel: 0 }, mods: [] };
    },
    /**
     * A text of `role` in colour role `colorRole`, scaled to its box within the role's sizes;
     * with `size`, a fixed TextSize instead (world GUIs, whose px are set by the kit); with `free`,
     * scaled with no size limits (a billboard in studs, whose text shrinks with distance).
     */
    text(role, colorRole, s, { align = "Center", size, free = false } = {}) {
      const r = theme.text[role];
      const mods = size || free ? [] : [{ class: "UITextSizeConstraint", props: { MinTextSize: r.min, MaxTextSize: r.max } }];
      const px = skin.textStrokePx(role);
      if (px > 0) mods.push({ class: "UIStroke", props: { ApplyStrokeMode: "Contextual", Thickness: px, Color: C[theme.textStroke.color] } });
      const sizing = size ? { TextScaled: false, TextSize: size } : { TextScaled: true };
      return {
        props: {
          Text: label(role, s), Font: theme.font[role], TextColor3: C[colorRole], ...sizing,
          TextXAlignment: align, TextYAlignment: "Center", BackgroundTransparency: 1, BorderSizePixel: 0,
        },
        mods,
      };
    },
    /** The glyph outline a role's text draws, in px. */
    textStrokePx(role) {
      return theme.textStroke?.px?.[role] ?? 0;
    },
    label,
  };
  return skin;
}
