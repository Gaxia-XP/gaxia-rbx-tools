/**
 * server/lib/uikit/theme.mjs
 * Themes are JSON files made from a preset's DESIGN.md (themes/<name>.json).
 * A theme maps roles to its palette, fonts and text sizes to roles, and
 * describes its skin (corners, strokes, gradients). loadTheme refuses a theme
 * whose component colour pairs fail WCAG contrast, so a kit build can't ship
 * unreadable text.
 */
import { readFileSync, readdirSync } from "node:fs";
import { contrast } from "./geometry.mjs";
import { FONTS } from "./metrics.mjs";

const DIR = new URL("./themes/", import.meta.url);

export const REQUIRED_ROLES = Object.freeze([
  "surface", "raised", "text", "textDim", "primary", "onPrimary", "secondary", "onSecondary", "danger", "onDanger",
  "chip", "chipText", "hud", "hudText", "hudTextDim", "track", "health", "energy", "xp", "custom",
  "world", "worldText", "worldTextDim", "sign", "signText", "signTextDim", "icon", "iconText", "rule",
]);

/** [text or mark role, ground role, the ratio it needs]: every pair a component draws. */
export const PAIRS = Object.freeze([
  ["text", "surface", 4.5], ["textDim", "surface", 4.5], ["text", "raised", 4.5], ["textDim", "raised", 4.5],
  ["onPrimary", "primary", 4.5], ["onSecondary", "secondary", 4.5], ["onDanger", "danger", 4.5],
  ["chipText", "chip", 4.5], ["hudText", "hud", 4.5], ["hudTextDim", "hud", 4.5],
  ["worldText", "world", 4.5], ["worldTextDim", "world", 4.5], ["signText", "sign", 4.5], ["signTextDim", "sign", 4.5],
  ["iconText", "icon", 4.5],
  ["health", "track", 3], ["energy", "track", 3], ["xp", "track", 3], ["custom", "track", 3],
]);

export const TEXT_ROLES = Object.freeze(["title", "body", "caption", "number", "button"]);
export const CORNER_PARTS = Object.freeze(["panel", "card", "button", "chip", "bar", "world", "sign", "icon"]);
const HEX = /^#[0-9A-Fa-f]{6}$/;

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
  }
  for (const [fg, bg, need] of [...PAIRS, ...(raw.header?.fill ? [["text", "header", 4.5]] : [])]) {
    if (!hex(fg) || !hex(bg)) continue;
    const r = contrast(hex(fg), hex(bg));
    if (r < need) out.push(`${fg} on ${bg}: ${r.toFixed(2)} < ${need}`);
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
  const raw = JSON.parse(readFileSync(new URL(`${name}.json`, DIR), "utf8"));
  const problems = checkTheme(raw);
  if (problems.length) throw new Error(`theme ${name}: ${problems.join("; ")}`);
  const color = {};
  for (const [role, c] of Object.entries(raw.roles)) color[role] = raw.colors[c].toUpperCase();
  const theme = Object.freeze({
    name: raw.name, title: raw.title, raw, source: raw.source, deviations: raw.deviations,
    colors: raw.colors, color, font: raw.fonts, text: raw.text, button: raw.button, header: raw.header,
    corner: raw.corner, stroke: raw.stroke ?? {}, textStroke: raw.textStroke ?? null, gradient: raw.gradient ?? null,
    primaryPerScreen: raw.primaryPerScreen ?? 1, spacing: raw.spacing, world: raw.world,
  });
  cache.set(name, theme);
  return theme;
}
