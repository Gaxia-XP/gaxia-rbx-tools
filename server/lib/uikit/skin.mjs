/**
 * server/lib/uikit/skin.mjs
 * Turn a theme into the props and modifiers of each kind of surface and text.
 * Components ask for "a primary button fill" or "title text on the surface";
 * only this file knows what that means in a given theme.
 */

const FILLS = {
  panel: { bg: "surface", corner: "panel", stroke: "panel" },
  card: { bg: "raised", corner: "card", stroke: "card" },
  chip: { bg: "chip", corner: "chip" },
  header: { bg: "header", corner: "card" },
  primary: { bg: "primary", corner: "button", stroke: "button", edge: "primaryEdge", gradient: true },
  secondary: { bg: "secondary", corner: "button", stroke: "button", edge: "secondaryEdge", gradient: true },
  danger: { bg: "danger", corner: "button", stroke: "button", edge: "dangerEdge", gradient: true },
  track: { bg: "track", corner: "bar" },
  health: { bg: "health", corner: "bar" },
  energy: { bg: "energy", corner: "bar" },
  xp: { bg: "xp", corner: "bar" },
  custom: { bg: "custom", corner: "bar" },
  hud: { bg: "hud", corner: "chip" },
  world: { bg: "world", corner: "world", stroke: "world" },
  sign: { bg: "sign", corner: "sign", stroke: "sign" },
  icon: { bg: "icon", corner: "icon" },
  rule: { bg: "rule" },
};

export function makeSkin(theme) {
  const C = theme.color;
  const strokeOf = (kind) => {
    const f = FILLS[kind];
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
  return {
    theme,
    /** Props and modifiers of a filled surface of `kind` (panel, card, chip, header, primary, ...). */
    fill(kind) {
      const f = FILLS[kind];
      if (!f) throw new Error(`no fill kind ${kind}`);
      const mods = [];
      const c = theme.corner[f.corner];
      if (c !== 0 && c !== undefined) mods.push({ class: "UICorner", props: { CornerRadius: c === "pill" ? [0.5, 0] : [0, c] } });
      const s = strokeOf(kind);
      if (s) mods.push({ class: "UIStroke", props: { ApplyStrokeMode: "Border", Thickness: s.px, Color: s.color } });
      if (f.gradient && theme.gradient?.button) {
        const [top, bottom] = theme.gradient.button;
        mods.push({ class: "UIGradient", props: { Color: [[0, top], [1, bottom]], Rotation: 90 } });
      }
      return { props: { BackgroundColor3: C[f.bg], BackgroundTransparency: 0, BorderSizePixel: 0 }, mods };
    },
    /** The outer stroke a fill draws past its box, in px. */
    strokePx(kind) {
      return strokeOf(kind)?.px ?? 0;
    },
    clear() {
      return { props: { BackgroundTransparency: 1, BorderSizePixel: 0 }, mods: [] };
    },
    /**
     * A text of `role` in colour role `colorRole`, scaled to its box within the role's sizes;
     * with `size`, a fixed TextSize instead (world GUIs, whose px are set by the kit).
     */
    text(role, colorRole, s, { align = "Center", size } = {}) {
      const r = theme.text[role];
      const mods = size ? [] : [{ class: "UITextSizeConstraint", props: { MinTextSize: r.min, MaxTextSize: r.max } }];
      const ts = theme.textStroke;
      if (ts && ts.roles.includes(role)) mods.push({ class: "UIStroke", props: { ApplyStrokeMode: "Contextual", Thickness: ts.px, Color: C[ts.color] } });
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
      const ts = theme.textStroke;
      return ts && ts.roles.includes(role) ? ts.px : 0;
    },
    label,
  };
}
