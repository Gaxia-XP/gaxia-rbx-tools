import { bordersOf, cutCorners, px } from "./clip.mjs";

/**
 * Backgrounds that repeat, as one tile that Roblox repeats. Pure.
 *
 * @typedef {{ size: [number, number], zoom: number, first: number, layer?: string, at?: [number, number],
 *   head?: string, angle?: number, start?: number, period?: number, stops?: { color: string, places: number[] }[] }} Tile
 *   `size`: how far it is from one tile to the next, in page px. The rest is what drawnTile draws one from, in the
 *   element's own px, from the corner of its padding box: a `layer` with a background-size, moved by `at`; or a linear
 *   gradient's `stops` along its line, on which that corner is at `start`.
 */

/** Splits a CSS list at its top-level commas, leaving those inside parentheses. */
export function splitTop(value) {
  const parts = [""];
  let depth = 0;
  for (const ch of value) {
    depth += ch === "(" ? 1 : ch === ")" ? -1 : 0;
    if (ch === "," && depth === 0) parts.push("");
    else parts[parts.length - 1] += ch;
  }
  return parts.map((part) => part.trim()).filter(Boolean);
}

/** The angle in CSS degrees that a linear gradient over `w` x `h` starts with, "45deg" or "to right top"; null when `way` is none. */
export function angleOf(way, w, h) {
  const turn = /^(-?[\d.]+)deg$/.exec(way);
  if (turn) return Number(turn[1]);
  if (!way.startsWith("to ")) return null;
  const corner = (Math.atan2(h, w) * 180) / Math.PI;
  return {
    top: 0, right: 90, bottom: 180, left: 270,
    "right top": corner, "bottom right": 180 - corner, "bottom left": 180 + corner, "left top": 360 - corner,
  }[way.slice(3).split(/\s+/).sort().join(" ")];
}

/** The way that a gradient's line runs at an angle, and its length over `w` x `h`. */
function lineOf(angle, w, h) {
  const rad = (angle * Math.PI) / 180;
  const way = [Math.sin(rad), -Math.cos(rad)].map((n) => (Math.abs(n) < 1e-6 ? 0 : n));
  return { way, length: Math.abs(w * way[0]) + Math.abs(h * way[1]) };
}
/** Where on that line the top left corner is. */
const cornerOn = ({ way, length }, w, h) => length / 2 - (way[0] * w + way[1] * h) / 2;

/** A length in px, or a share of `whole`; null for any other, calc() too. */
const lengthOf = (value, whole) => {
  const found = /^(-?[\d.]+)(px|%)$/.exec(value);
  return !found ? null : found[2] === "%" ? (Number(found[1]) / 100) * whole : Number(found[1]);
};

/** A repeating-linear-gradient() over `w` x `h`; null when it can't be read. */
function readLinear(layer, w, h) {
  const parts = splitTop(layer.slice("repeating-linear-gradient(".length, -1));
  const [, way, space] = /^(.*?)\s*(in [a-z].*)?$/.exec(parts[0]);
  let angle = angleOf(way, w, h);
  if (angle !== null || space) parts.shift();
  angle ??= 180;
  const line = lineOf(angle, w, h);
  const stops = [];
  let highest = -Infinity;
  for (const [k, part] of parts.entries()) {
    const found = /^([a-z-]+\((?:[^()]|\([^()]*\))*\))\s*(.*)$/.exec(part);
    if (!found) return null;
    const written = found[2] ? found[2].split(/\s+(?![^(]*\))/) : k === 0 ? ["0%"] : k === parts.length - 1 ? ["100%"] : [];
    const places = written.map((place) => lengthOf(place, line.length));
    if (places.includes(null)) return null;
    // As CSS does, no stop sits before an earlier one.
    stops.push({ color: found[1], places: places.map((place) => (highest = Math.max(highest, place))) });
  }
  if (stops.length < 2) return null;
  const first = stops[0].places[0];
  return { head: space ?? "", angle, start: cornerOn(line, w, h), first, period: highest - first, stops };
}

/** The layers of an element's background, the top one first, with what CSS has for each: a list that is too short starts again. */
function layersOf({ style }) {
  const [sizes, repeats] = ["size", "repeat"].map((what) => splitTop(style[`background-${what}`]));
  return splitTop(style["background-image"]).map((layer, k) => ({ layer, size: sizes[k % sizes.length], repeat: repeats[k % repeats.length] }));
}
const isFile = (layer) => layer.startsWith("url(");
/** The layers of an element's background that repeat. A gradient with no size is as large as the element. */
const repeating = (node) => layersOf(node).filter(({ layer, size, repeat }) => layer.startsWith("repeating-") ||
  (repeat !== "no-repeat" && size !== "cover" && size !== "100% 100%" && (isFile(layer) || size !== "auto")));
export const repeatsIn = (node) => repeating(node).length;
/** Whether an element's background is a picture that repeats at a size which only its file says. */
export const isSizedByFile = (node) => layersOf(node).some(({ layer, size, repeat }) => isFile(layer) && repeat !== "no-repeat" && (size.includes("auto") || /^\S+(px|%)$/.test(size)));

/** The size of the box inside an element's borders, in its own px. */
const paddingOf = (node) => {
  const [top, right, bottom, left] = bordersOf(node).map(({ width }) => width);
  return [node.box[2] / node.zoom - right - left, node.box[3] / node.zoom - top - bottom];
};
/** How far it is from one time that a layer is drawn to the next, across and down, in the element's own px; null when that can't be read. */
function periodOf({ layer, size }, [w, h]) {
  if (!["auto", "100% 100%", "cover"].includes(size)) {
    // A gradient has no size of its own: "auto" is all of the box. A picture has one.
    const [across, down = "auto"] = size.split(" ");
    if (isFile(layer) && [across, down].includes("auto")) return null;
    const sides = [lengthOf(across === "auto" ? "100%" : across, w), lengthOf(down === "auto" ? "100%" : down, h)];
    return sides.includes(null) ? null : sides;
  }
  const line = layer.startsWith("repeating-linear-gradient(") ? readLinear(layer, w, h) : null;
  if (!line || line.period < 1) return null;
  return lineOf(line.angle, w, h).way.map((n, k) => (n === 0 ? [w, h][k] : line.period / Math.abs(n)));
}
/**
 * How many times as large each repeating layer of an element's background is on the desktop page, across and down. None when
 * the two pages have other layers. One whose size can't be read is as large when it is written alike, with no share of its box.
 * @param {import("./read.mjs").Node} here @param {import("./read.mjs").Node} there its twin
 * @returns {[number, number][]}
 */
export function patternGrowth(here, there) {
  const [mine, theirs] = [here, there].map((node) => repeating(node).map((layer) => ({ ...layer, period: periodOf(layer, paddingOf(node)) })));
  if (mine.length !== theirs.length) return [];
  return mine.flatMap(({ layer, size, period }, k) => {
    const zoom = there.zoom / here.zoom;
    if (period && theirs[k].period) return [period.map((n, side) => (theirs[k].period[side] / n) * zoom)];
    return layer === theirs[k].layer && size === theirs[k].size && !/%|conic/.test(isFile(layer) ? size : layer + size) ? [[zoom, zoom]] : [];
  });
}

/**
 * The tile of an element's top background layer, when that is the one thing that repeats, or null when it can't be one:
 * its period or its size can't be read, or it is as large as the element.
 * @param {import("./read.mjs").Node} node
 * @param {[number, number]} [room] how many page px wider and higher the element gets: a fill is drawn at a part of its length
 * @returns {Tile | null}
 */
export function tileOf(node, room = [0, 0]) {
  const { style, zoom, box } = node;
  const [layer, ...lower] = splitTop(style["background-image"]);
  const [written, position, repeat, origin, clip] = ["size", "position", "repeat", "origin", "clip"].map((what) => splitTop(style[`background-${what}`])[0]);
  const clips = splitTop(style["background-clip"]);
  // Roblox draws the lower layers on all of the frame, and each by itself.
  const isLaid = lower.every((_, k) => clips[(k + 1) % clips.length] !== "content-box") && splitTop(style["background-blend-mode"]).every((mode) => mode === "normal");
  const borders = bordersOf(node);
  const corners = cutCorners(node);
  // Drawn in a label of its own, it is inside the border, with one radius, and over the frame's own inset shadow.
  const isPlain = !node.mirror.some(Boolean) && origin === "padding-box" && ["border-box", "padding-box"].includes(clip) &&
    borders.every((side) => side.width === 0 || side.style !== "solid" || !side.color.startsWith("rgba(")) && corners.every((radius) => Math.abs(radius - corners[0]) <= 0.01) &&
    !style["box-shadow"].includes("inset");
  const [w, h] = paddingOf(node);
  if (!isPlain || !isLaid || w <= 0 || h <= 0) return null;

  const size = periodOf({ layer, size: written }, [w, h]);
  if (!size) return null;
  let tile = null;
  if (!["auto", "100% 100%", "cover"].includes(written)) {
    const places = position.split(" ");
    if (repeat !== "repeat" || places.length !== 2) return null;
    const at = places.map((place, k) => lengthOf(place, [w - size[0], h - size[1]][k]));
    if (at.includes(null)) return null;
    tile = { size, layer, at };
  } else if (/^0(px|%) 0(px|%)$/.test(position)) tile = { ...readLinear(layer, w, h), size };
  if (!tile || Math.min(...tile.size) < 1 || (tile.size[0] >= w + room[0] / zoom && tile.size[1] >= h + room[1] / zoom)) return null;
  return { ...tile, zoom, size: tile.size.map((n) => n * zoom) };
}

/**
 * The CSS background that draws a tile in whole px, over an element that is larger.
 * @param {Tile} tile
 * @param {[number, number]} size the tile's, in px of the element that draws it, about tile.size / tile.zoom
 * @param {[number, number]} over that element's size
 * @param {[number, number]} from where the tile's corner is from that of the padding box, in page px
 */
export function drawnTile(tile, size, over, from) {
  const [fx, fy] = from.map((n) => n / tile.zoom);
  const grow = size.map((n, k) => n / (tile.size[k] / tile.zoom));
  if (tile.layer) {
    const at = [(tile.at[0] - fx) * grow[0], (tile.at[1] - fy) * grow[1]];
    return `${tile.layer} ${at.map((n) => `${n}px`).join(" ")} / ${size.map((n) => `${n}px`).join(" ")} repeat`;
  }
  // The line that crosses one tile of this size in one period, each way it runs.
  const { way } = lineOf(tile.angle, 1, 1);
  const waves = way.map((n, k) => Math.sign(n) / size[k]);
  const period = 1 / Math.hypot(...waves);
  const angle = (Math.atan2(waves[0], -waves[1]) * 180) / Math.PI;
  const share = period / tile.period;
  const move = cornerOn(lineOf(angle, ...over), ...over) - (tile.start + fx * way[0] + fy * way[1]) * share;
  const stops = tile.stops.map(({ color, places }) => [color, ...places.map((place) => `${place * share + move}px`)].join(" "));
  return `repeating-linear-gradient(${angle}deg ${tile.head}, ${stops.join(", ")})`;
}
