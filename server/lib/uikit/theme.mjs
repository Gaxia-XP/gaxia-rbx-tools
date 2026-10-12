/**
 * server/lib/uikit/theme.mjs
 * Themes are JSON files made from a preset's DESIGN.md (themes/<name>.json).
 * A theme maps roles to its palette, fonts and text sizes to roles, and
 * describes its skin (corners, strokes, the button face, lip and frame).
 * loadTheme refuses a theme whose component colour pairs fail WCAG contrast,
 * so a kit build can't ship unreadable text. A text role with a dark stroke
 * of at least 1.5 px passes on any fill when text and stroke reach 4.5:1 (A1).
 */
import { readFileSync, readdirSync } from "node:fs";
import { contrast } from "./geometry.mjs";
import { FONTS } from "./metrics.mjs";

const DIR = new URL("./themes/", import.meta.url);

/** The colour words a Button's `color` may name, and the button fills a theme maps them to (layout.buttons.colors). */
export const BUTTON_COLORS = Object.freeze(["red", "orange", "yellow", "gold", "green", "lime", "blue", "purple", "pink", "white", "black", "grey"]);
export const BUTTON_FILLS = Object.freeze(["primary", "secondary", "danger", "premium", "plain"]);
export const REQUIRED_ROLES = Object.freeze([
  "surface", "raised", "text", "textDim", "primary", "onPrimary", "secondary", "onSecondary", "danger", "onDanger",
  "chip", "chipText", "hud", "hudText", "hudTextDim", "track", "health", "energy", "xp", "custom",
  "world", "worldText", "worldTextDim", "sign", "signText", "signTextDim", "icon", "iconText", "rule",
]);

/**
 * [text or mark role, ground role, the ratio it needs, the text roles that draw it]: every pair a
 * component draws. A pair may pass by its stroke only when every one of those text roles has one.
 */
export const PAIRS = Object.freeze([
  ["text", "surface", 4.5, ["display", "title", "body", "number"]], ["textDim", "surface", 4.5, ["body", "caption"]],
  ["text", "raised", 4.5, ["display", "title", "body", "number"]], ["textDim", "raised", 4.5, ["body", "caption"]],
  ["onPrimary", "primary", 4.5, ["button"]], ["onSecondary", "secondary", 4.5, ["button"]], ["onDanger", "danger", 4.5, ["button"]],
  ["chipText", "chip", 4.5, ["number", "caption"]], ["hudText", "hud", 4.5, ["display", "title", "body", "number"]], ["hudTextDim", "hud", 4.5, ["caption"]],
  ["worldText", "world", 4.5, ["title", "caption"]], ["worldTextDim", "world", 4.5, ["caption"]], ["signText", "sign", 4.5, ["title"]], ["signTextDim", "sign", 4.5, ["body"]],
  ["iconText", "icon", 4.5, ["title"]],
  ["health", "track", 3, []], ["energy", "track", 3, []], ["xp", "track", 3, []], ["custom", "track", 3, []],
]);

/** Button labels sit on a face the theme's UIGradient tints, text and stroke included (probe notes, A1). */
const BUTTON_PAIRS = new Set(["onPrimary", "onSecondary", "onDanger", "onPremium", "onPlain"]);

/** Item rarity tiers, lowest first; a theme gives a colour role for each (rarityCommon, ...) or none. */
export const RARITY = Object.freeze(["common", "uncommon", "rare", "epic", "legendary", "mythic"]);
export const rarityRole = (tier) => `rarity${tier[0].toUpperCase()}${tier.slice(1)}`;
const FACES = ["flat", "split", "gloss"];
const DEPTH_GROUND = { panel: "surface", card: "raised", sign: "sign", world: "world" }; // the colour role a lit surface stands in for
const STROKE_MIN = 1.5; // px: a thinner text stroke doesn't count toward contrast
const STROKE_SHARE = 0.2; // a text stroke is at most this share of the role's smallest size

export const TEXT_ROLES = Object.freeze(["display", "title", "body", "caption", "number", "button"]);
export const CORNER_PARTS = Object.freeze(["panel", "card", "button", "chip", "bar", "world", "sign", "icon"]);
const HEX = /^#[0-9A-Fa-f]{6}$/;
const within = (x, lo, hi) => typeof x === "number" && x >= lo && x <= hi;

/** "#RRGGBB" with every channel times k (a UIGradient's grey multiplies). */
export function tint(hex, k) {
  if (k === 1) return hex.toUpperCase();
  return `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

/**
 * How much the button face darkens where its label sits: the rim's shade over the whole face, then
 * the face's own shade (split: the lower half; gloss: 75% down, below which a kit label never reaches).
 */
export function faceAt(raw) {
  const k = raw.rim ? 1 - raw.rim.shade : 1;
  const face = raw.face ?? { kind: "flat", shade: 0 };
  if (face.kind === "split") return k * (1 - face.shade);
  if (face.kind === "gloss") return k * (1 - 0.75 * face.shade);
  return k;
}

export function listThemes() {
  return readdirSync(DIR).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();
}

/** Every problem with a raw theme, as sentences; [] when it is fine. */
export function checkTheme(raw) {
  const out = [];
  const colors = raw.colors ?? {};
  for (const [k, v] of Object.entries(colors)) if (!HEX.test(v)) out.push(`colour ${k}: ${v} is not #RRGGBB`);
  const hex = (role) => colors[raw.roles?.[role]];
  for (const role of REQUIRED_ROLES) {
    if (!raw.roles?.[role]) out.push(`role ${role} is missing`);
    else if (!hex(role)) out.push(`role ${role} names an unknown colour ${raw.roles[role]}`);
  }
  for (const role of TEXT_ROLES) {
    if (!FONTS.includes(raw.fonts?.[role])) out.push(`font ${role}: ${raw.fonts?.[role]} has no width table (${FONTS.join(", ")})`);
    const t = raw.text?.[role];
    if (!t || !(t.min >= 11) || !(t.max > t.min) || !(t.limit > 0)) out.push(`text ${role}: needs min >= 11, max > min, limit > 0`);
    else if (t.design !== undefined && !within(t.design, t.min, t.max)) out.push(`text ${role}: design ${t.design} is outside ${t.min} to ${t.max}`);
  }
  const L = raw.layout ?? {};
  if (L.windowGrow !== undefined && !within(L.windowGrow, 1.6, 3)) out.push("layout.windowGrow: 1.6 to 3");
  const LP = L.panel;
  const widths = LP ? [...Object.values(LP.width ?? {}), ...(LP.shop === undefined ? [] : [LP.shop])] : [];
  if (LP?.shopHeight !== undefined && !within(LP.shopHeight, 0.5, 0.96)) out.push("layout.panel.shopHeight: 0.5 to 0.96 of the screen");
  if (LP != null && !(["left", "center"].includes(LP.anchor) && (LP.anchor === "center" || within(LP.x, 0, 0.5))
    && widths.every((w) => within(w, 0.2, 1 - (LP.x ?? 0) * (LP.anchor === "left" ? 1 : 2))))) {
    out.push("layout.panel: anchor left or center; a left panel's x 0 to 0.5; widths (small, medium, large, shop) 0.2 to what the screen leaves");
  }
  if (L.header != null && !(["left", "center"].includes(L.header.align) && ["unit", "caption"].includes(L.header.subtitle))) out.push("layout.header: align left or center, subtitle unit or caption");
  if (L.footer != null && typeof L.footer !== "boolean") out.push("layout.footer: true or false");
  if (L.shop != null && !["ledger", "grid", "detail"].includes(L.shop)) out.push("layout.shop: ledger, grid or detail");
  if (L.tabs != null && !["text", "segments"].includes(L.tabs)) out.push("layout.tabs: text or segments");
  if (L.tabs === "segments" && !(hex("plain") && hex("onPlain") && hex("plainEdge"))) out.push("layout.tabs segments: the unselected tabs need the roles plain, onPlain and plainEdge");
  if (L.list != null && !["hairline", "cards"].includes(L.list)) out.push("layout.list: hairline or cards");
  if (L.sign != null && !["plain", "ledger", "board"].includes(L.sign)) out.push("layout.sign: plain, ledger or board");
  if (L.icons != null && typeof L.icons !== "boolean") out.push("layout.icons: true or false (false: the theme uses words)");
  if (raw.swatches != null && !(Array.isArray(raw.swatches) && raw.swatches.every((c) => HEX.test(colors[c] ?? "")))) out.push("swatches: a list of the theme's colour names (item tokens)");
  if (L.sign === "ledger" && !(hex("rule") && hex("hairline"))) out.push("layout.sign ledger: needs the roles rule (its tube) and hairline (its row rules)");
  if (L.sign === "board" && !hex("header")) out.push("layout.sign board: its title pill needs the role header");
  if ((L.shop === "ledger" || L.list === "hairline") && !hex("hairline")) out.push("a ledger (layout.shop ledger or layout.list hairline) needs the role hairline");
  if (raw.format?.price != null && raw.format.price !== "pad4") out.push("format.price: pad4, or leave it out for 1,200 Coins");
  const B = L.buttons;
  if (B != null && !(["fill", "fit"].includes(B.column) && Object.entries(B.inPanel ?? {}).every(([k, v]) => ["secondary", "danger"].includes(k) && v === "plain"))) {
    out.push("layout.buttons: column fill or fit; inPanel maps secondary or danger to plain");
  }
  // A colour the user names is drawn with a button fill the theme already has (never a new hex).
  const CB = B?.colors;
  if (CB != null && !(typeof CB === "object" && Object.entries(CB).every(([w, k]) => BUTTON_COLORS.includes(w) && BUTTON_FILLS.includes(k) && hex(k) && hex(`on${k[0].toUpperCase()}${k.slice(1)}`)))) {
    out.push(`layout.buttons.colors: maps colour words (${BUTTON_COLORS.join(", ")}) to a button fill the theme has (${BUTTON_FILLS.join(", ")})`);
  }
  if (Object.keys(B?.inPanel ?? {}).length && !(hex("plain") && hex("onPlain") && hex("plainEdge"))) out.push("layout.buttons.inPanel: a plain button needs the roles plain, onPlain and plainEdge");
  const ts = raw.textStroke;
  const strokeOk = ts == null || (typeof ts === "object" && typeof ts.color === "string" && ts.px && typeof ts.px === "object" && !Array.isArray(ts.px));
  if (!strokeOk) out.push("textStroke: needs {color: <role>, px: {<text role>: px}}");
  else if (ts) {
    if (!hex(ts.color)) out.push(`textStroke: color ${ts.color} is not a role with a colour`);
    for (const [role, px] of Object.entries(ts.px)) {
      if (!TEXT_ROLES.includes(role) || !within(px, 0, 8)) out.push(`textStroke ${role}: a text role and 0 to 8 px`);
      else if (raw.text?.[role] && px > STROKE_SHARE * raw.text[role].min) out.push(`textStroke ${role}: ${px} px is over 20% of its smallest size (${raw.text[role].min} px)`);
    }
  }
  const stroked = (roles) => strokeOk && ts && hex(ts.color) && roles.length > 0 && roles.every((r) => (ts.px[r] ?? 0) >= STROKE_MIN);
  // A meter's track shows on its hud chip: by its own colour, or by the rim a stroke.bar draws inside it.
  const bs = raw.stroke?.bar;
  if (bs != null && !(hex(bs.color) && within(bs.px, 1, 3))) out.push("stroke.bar: {color: <role>, px: 1 to 3}");
  if (hex("track") && hex("hud")) {
    const r = contrast(hex("track"), hex("hud"));
    if (r < 3 && !(bs && hex(bs.color) && contrast(hex(bs.color), hex("hud")) >= 3)) out.push(`track on hud: ${r.toFixed(2)} < 3 (pick a track that shows on the hud chip, or a stroke.bar colour that does)`);
  }
  const premium = Boolean(raw.roles?.premium || raw.roles?.onPremium);
  if (premium && !(raw.roles?.premium && raw.roles?.onPremium)) out.push("roles premium and onPremium go together");
  const tiers = RARITY.map(rarityRole).filter((r) => raw.roles?.[r]);
  if (tiers.length && tiers.length < RARITY.length) out.push(`rarity: give all six roles (${RARITY.map(rarityRole).join(", ")}) or none`);
  const m = faceAt(raw);
  const pairs = [
    ...PAIRS,
    ...(raw.header?.fill ? [["text", "header", 4.5, ["display", "title"]]] : []),
    ...(raw.roles?.premium && raw.roles?.onPremium ? [["onPremium", "premium", 4.5, ["button"]]] : []),
    ...(raw.roles?.plain && raw.roles?.onPlain ? [["onPlain", "plain", 4.5, ["button"]]] : []),
    ...(tiers.length === RARITY.length ? tiers.map((r) => [r, "raised", 3, []]) : []), // a card's inner stroke, not text
  ];
  for (const [fg, bg, need, roles] of pairs) {
    if (!hex(fg) || !hex(bg)) continue;
    const k = BUTTON_PAIRS.has(fg) ? m : 1;
    const r = contrast(tint(hex(fg), k), tint(hex(bg), k));
    if (r >= need) continue;
    if (stroked(roles) && contrast(tint(hex(fg), k), tint(hex(ts.color), k)) >= 4.5) continue;
    out.push(`${fg} on ${bg}: ${r.toFixed(2)} < ${need}${k < 1 ? ` where the button face darkens to ${+k.toFixed(2)}` : ""}`);
  }
  // depth: a surface lit from above (its fill is the `top` role, darkened down the box by `shade`) that drops a
  // shadow (offset and blur as shares of the box). Every pair on that ground must hold at both ends of the light.
  if (raw.depth != null) {
    for (const [kind, d] of Object.entries(raw.depth)) {
      const ground = DEPTH_GROUND[kind];
      const sh = d?.shadow;
      if (!ground) out.push(`depth ${kind}: panel, card, sign or world`);
      else if (!hex(d.top) || !within(d.shade, 0, 0.6)) out.push(`depth ${kind}: needs top (a role with a colour) and shade 0 to 0.6`);
      else if (sh != null && !(within(sh.offset, 0, 0.1) && within(sh.blur, 0, 0.2) && within(sh.transparency, 0, 1))) out.push(`depth ${kind}: shadow {offset 0 to 0.1, blur 0 to 0.2, transparency 0 to 1}`);
      else {
        for (const [fg, bg, need, roles] of pairs) {
          if (bg !== ground || !hex(fg)) continue;
          for (const k of [1, 1 - d.shade]) {
            const r = contrast(hex(fg), tint(hex(d.top), k));
            if (r < need && !(stroked(roles) && contrast(hex(fg), hex(ts.color)) >= 4.5)) out.push(`${fg} on ${d.top}${k < 1 ? ` darkened to ${+k.toFixed(2)}` : ""}: ${r.toFixed(2)} < ${need}`);
          }
        }
      }
    }
  }
  if (raw.gradient != null) out.push("gradient: replaced by face {kind, shade}");
  if (raw.face != null && !(FACES.includes(raw.face?.kind) && within(raw.face?.shade, 0, 0.5))) out.push("face: kind flat, split or gloss, shade 0 to 0.5");
  if (raw.rim != null && !(within(raw.rim?.px, 1, 3) && within(raw.rim?.shade, 0.05, 0.3))) out.push("rim: px 1 to 3, shade 0.05 to 0.3");
  if (raw.lip != null && !(within(raw.lip?.px, 1, 8) && within(raw.lip?.shade, 0.2, 0.5))) out.push("lip: px 1 to 8, shade 0.2 to 0.5");
  if (raw.frame != null) {
    const f = raw.frame;
    if (!hex("outline") || !hex("panelEdge")) out.push("frame: needs the roles outline and panelEdge");
    else if (!(Array.isArray(f) && f.length === 3 && f.every((x) => within(x, 0, 6)) && within(f[0] + f[1] + f[2], 5, 9))) out.push("frame: [outer, colour, inner] px, each 0 to 6, 5 to 9 in total");
  }
  for (const part of CORNER_PARTS) {
    const c = raw.corner?.[part];
    if (!(c === "pill" || (typeof c === "number" && c >= 0))) out.push(`corner ${part}: ${c} (px >= 0 or "pill")`);
  }
  for (const [k, v] of [["design", raw.source?.design], ["license", raw.source?.license]]) {
    if (typeof v !== "string" || v.length < 10) out.push(`source.${k} is missing`);
  }
  if (!Array.isArray(raw.deviations) || raw.deviations.length === 0) out.push("deviations: list every change from the source");
  return out;
}

const cache = new Map();

/** A checked theme with roles resolved to "#RRGGBB" (upper case). Throws on an unknown or broken theme. */
export function loadTheme(name) {
  if (cache.has(name)) return cache.get(name);
  const known = listThemes();
  if (!known.includes(name)) throw new Error(`unknown theme "${name}" (${known.join(", ")})`);
  const theme = themeOf(JSON.parse(readFileSync(new URL(`${name}.json`, DIR), "utf8")));
  cache.set(name, theme);
  return theme;
}

/** A raw theme checked and resolved the way loadTheme does it, without the file or the cache. */
export function themeOf(raw) {
  const problems = checkTheme(raw);
  if (problems.length) throw new Error(`theme ${raw.name}: ${problems.join("; ")}`);
  const color = {};
  for (const [role, c] of Object.entries(raw.roles)) color[role] = raw.colors[c].toUpperCase();
  color.well ??= color.track; // a page's scrolling area
  const rarity = raw.roles[rarityRole(RARITY[0])] ? Object.fromEntries(RARITY.map((t) => [t, color[rarityRole(t)]])) : null;
  return Object.freeze({
    name: raw.name, title: raw.title, raw, source: raw.source, deviations: raw.deviations,
    colors: raw.colors, color, font: raw.fonts, text: raw.text, button: raw.button, header: raw.header,
    corner: raw.corner, stroke: raw.stroke ?? {}, textStroke: raw.textStroke ?? null,
    face: raw.face ?? { kind: "flat", shade: 0 }, rim: raw.rim ?? null, lip: raw.lip ?? null, frame: raw.frame ?? null, depth: raw.depth ?? {},
    rarity, premium: Boolean(raw.roles.premium), swatches: (raw.swatches ?? []).map((c) => raw.colors[c].toUpperCase()), layout: raw.layout ?? {}, format: raw.format ?? {},
    primaryPerScreen: raw.primaryPerScreen ?? 1, spacing: raw.spacing, world: raw.world,
  });
}
