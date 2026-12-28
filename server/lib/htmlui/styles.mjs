import { angleOf, repeatsIn, splitTop, tileOf } from "./background.mjs";
import { arcsOf, bordersOf, cornerOf, cuts, insideOf, px, radiiOf } from "./clip.mjs";
import { growsWith } from "./fills.mjs";
import { around, moved } from "./fit.mjs";
import { drawsThai, faceFor, familiesOf, familiesThatDrew, hasThai, isMeasured, nameOf } from "./fonts.mjs";
import { dropsOn } from "./shadows.mjs";

/**
 * One element's CSS as Roblox: the props of its frame, its helpers (UICorner, UIStroke, UIShadow, UIGradient) and its
 * text; or the reason only a picture can show it. Every size is a Scale, so it grows with the element. Pure.
 *
 * A value is a plain one ("#RRGGBB" is a colour) or tagged: { udim: [scale, offset] }, { udim2: [xs, xo, ys, yo] },
 * { enum: "Enum.Type.Item" }, { colorseq: [[t, colour]] }, { numseq: [[t, n]] }, { font: { family, weight, style } }.
 *
 * @typedef {import("./read.mjs").Node} Node
 * @typedef {{ what: string, todo: string }} Listed what Roblox doesn't draw, and what to do about it
 * @typedef {{ text: string, rows: { text: string, box: number[] }[], box: number[], lines: number, lineHeight: number, wrap?: Wrap,
 *   size: number, face: import("./fonts.mjs").Face, align: "Left" | "Center" | "Right",
 *   color: { hex: string, transparency: number },
 *   stroke: { color: string, transparency: number, thickness: number } | null,
 *   shadows: { x: number, y: number, blur: number, color: string, transparency: number, outlined: boolean, letters?: number }[],
 *   gradient: { angle: number, stops: [number, Colour][], box: number[] } | null }} TextSpec sizes in page px
 *   `shadows`: the first is on top; `blur` is the BlurRadius that looks like the page's; `outlined` ones fall from the
 *   outline too, which is as clear in them as on the text, and `letters` is how clear the letters are in them, 0 to 1.
 *   `gradient` runs over `box`, not over the letters; `color` is white then.
 * @typedef {{ lines: number, apart: number, letters: number }} Wrap of a text that is one row and one label, but has several
 *   `lines` on the page: how far `apart` they are, as a label's LineHeight, and how many `letters` the longest has
 * @typedef {{ rgb: number[], hex: string, alpha: number }} Colour
 * @typedef {{ props: object, helpers: { class: string, props: object }[],
 *   sides: { side: "Top" | "Right" | "Bottom" | "Left", width: number, color: string, transparency: number }[],
 *   text: TextSpec | null, art: string | null, tile: import("./background.mjs").Tile | null,
 *   filter: string | null, shaded: boolean, onto: number[], opacity: number, listed: Listed[], errors: string[] }} Styled
 *   `art` is why Roblox can't draw it; then props and helpers draw nothing. `tile` is the one that its background repeats,
 *   over what props and helpers draw. `filter` is the one to cut its picture with,
 *   when what it is in gives it shadows. `shaded`: a drop-shadow falls from its box, and from nothing in it. `onto`: the
 *   elements that a drop-shadow it is drawn with falls on, by index. `opacity` is the element's own fade. `sides`: its
 *   borders, when they aren't one line around it, each to be a bar of `width` page px.
 * @typedef {{ x: number, y: number, blur: number, ink: Colour }} Drop a drop-shadow, in page px along the element's own
 *   axes
 */

/** Roblox keeps at most 20 keypoints in a sequence. */
const MAX_KEYPOINTS = 20;

/** Rounded to `digits` decimals, never -0. */
const round = (n, digits = 6) => Math.round(n * 10 ** digits) / 10 ** digits + 0;
const enumOf = (type, item) => ({ enum: `Enum.${type}.${item}` });

const hexOf = (rgb) => `#${rgb.map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")).join("").toUpperCase()}`;

/** A computed rgb()/rgba() colour, or null for another form. */
export function parseColor(value) {
  const found = /^rgba?\(([^)]*)\)$/.exec(value.trim());
  const parts = found?.[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  if (!parts || parts.length < 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return { rgb: parts.slice(0, 3), hex: hexOf(parts.slice(0, 3)), alpha: parts[3] ?? 1 };
}

/**
 * A computed shadow of a node, its lengths in page px: "rgb(0, 0, 0) 0px 3px 0px", of a box with a spread and maybe
 * "inset". In a mirrored element it falls the other way.
 */
function parseShadow(value, { zoom, mirror }) {
  const color = /rgba?\([^)]*\)/.exec(value)?.[0] ?? "";
  const [x = 0, y = 0, blur = 0, spread = 0] = value.replace(color, "").replace("inset", "").trim().split(/\s+/).map((n) => px(n) * zoom);
  return { x: mirror[0] ? -x : x, y: mirror[1] ? -y : y, blur, spread, inset: value.includes("inset"), ink: parseColor(color) };
}
const isSeen = ({ ink }) => ink?.alpha > 0;

/** The shadows of a filter that is only drop-shadow()s, null for any other. @returns {Drop[] | null} */
export function dropsOf(node) {
  const { filter } = node.style;
  if (filter === "none") return [];
  const parts = filter.match(/[\w-]+\((?:[^()]|\([^()]*\))*\)/g) ?? [];
  if (!parts.every((part) => part.startsWith("drop-shadow("))) return null;
  return parts.map((part) => parseShadow(part.slice("drop-shadow(".length, -1), node)).filter(isSeen);
}

/** Times made to rise from 0 to 1 with no two the same, as Roblox wants them. */
function rising(times) {
  const ts = times.map((t) => Math.min(1, Math.max(0, t)));
  ts[0] = 0;
  ts[ts.length - 1] = 1;
  for (let k = 1; k < ts.length - 1; k += 1) ts[k] = Math.max(ts[k], ts[k - 1] + 0.001);
  for (let k = ts.length - 2; k > 0; k -= 1) ts[k] = Math.min(ts[k], ts[k + 1] - 0.001);
  return ts.map((t) => round(t, 4));
}

/** The part of a gradient from one place to another: its ends with the colours they have there, and the stops between. */
function partOf(stops, from, to) {
  const at = (k, t) => {
    if (k === 0) return stops[0][1];
    if (k === -1) return stops.at(-1)[1];
    const [[t0, before], [t1, after]] = [stops[k - 1], stops[k]];
    return mix(before, after, (t - t0) / (t1 - t0));
  };
  // On a hard stop it starts with the later colour and ends with the earlier one.
  return [[from, at(stops.findIndex(([t]) => t > from), from)], ...stops.filter(([t]) => t > from && t < to), [to, at(stops.findIndex(([t]) => t >= to), to)]];
}

/** Mixes its colours in another space than sRGB, as CSS does by itself for oklch() and the like. */
const MIXED = /\b(?:oklab|oklch|lab|lch|color)\(|\bin (?!srgb(?![\w-]))/;

/**
 * A linear-gradient()'s angle on the page in CSS degrees and its stops as [t, colour], or null when it can't be read.
 * @param {Node} node the element it is in @param {number[]} box what it runs over, in page px
 */
function parseLinearGradient(layer, { zoom, mirror }, box) {
  const [w, h] = [box[2] / zoom, box[3] / zoom];
  const parts = splitTop(layer.slice("linear-gradient(".length, -1));
  parts[0] = parts[0].replace(/\s*\bin [a-z].*$/, "");
  if (parts[0] === "") parts.shift();
  let angle = angleOf(parts[0], w, h);
  if (angle === null) angle = 180;
  else parts.shift();
  // The gradient line runs |w sin| + |h cos| px.
  const rad = (angle * Math.PI) / 180;
  const length = Math.abs(w * Math.sin(rad)) + Math.abs(h * Math.cos(rad));
  const stops = [];
  for (const part of parts) {
    const found = /^(rgba?\([^)]*\))\s*(.*)$/.exec(part);
    const color = found && parseColor(found[1]);
    if (!color) return null;
    const places = found[2] ? found[2].split(/\s+/) : [null];
    for (const place of places) {
      if (place !== null && !/(%|px)$/.test(place)) return null;
      stops.push({ color, t: place === null ? null : px(place) / (place.endsWith("%") ? 100 : length) });
    }
  }
  if (stops.length < 2) return null;

  // As CSS does: the ends default to 0 and 1, no stop sits before an earlier one, stops without a place share the room.
  stops[0].t ??= 0;
  stops.at(-1).t ??= 1;
  let highest = stops[0].t;
  for (const stop of stops) if (stop.t !== null) highest = stop.t = Math.max(stop.t, highest);
  for (let k = 1; k < stops.length; k += 1) {
    if (stops[k].t !== null) continue;
    let end = k;
    while (stops[end].t === null) end += 1;
    const from = stops[k - 1].t;
    for (let j = k; j < end; j += 1) stops[j].t = from + ((stops[end].t - from) * (j - k + 1)) / (end - k + 1);
  }
  // Roblox wants 0 to 1 with strictly rising times: what shows of it, with hard stops parted.
  const seen = partOf(stops.map(({ t, color }) => [t, color]), 0, 1);
  if (seen.length > MAX_KEYPOINTS) return null;
  const ts = rising(seen.map(([t]) => t));
  if (mirror[0]) angle = 360 - angle;
  if (mirror[1]) angle = (540 - angle) % 360;
  return { angle, stops: seen.map(([, color], k) => [ts[k], color]) };
}

/** Two stop colours mixed at u as CSS mixes them: in sRGB, with premultiplied alpha. */
function mix(from, to, u) {
  const alpha = from.alpha + (to.alpha - from.alpha) * u;
  const rgb = from.rgb.map((n, k) => (alpha > 0 ? (n * from.alpha * (1 - u) + to.rgb[k] * to.alpha * u) / alpha : n));
  return { rgb, hex: hexOf(rgb), alpha };
}

/**
 * Roblox blends a UIGradient in linear light, CSS in sRGB, so a black-to-white middle comes out lighter. Each span
 * between two colours gets the same odd number of keypoints at CSS's colours, as many as Roblox keeps.
 */
function cssBlend(stops) {
  const blends = (k) => stops[k - 1][1].hex !== stops[k][1].hex && stops[k][0] - stops[k - 1][0] >= 0.02;
  const spans = stops.filter((_, k) => k > 0 && blends(k)).length;
  if (spans === 0) return stops;
  const room = Math.floor((MAX_KEYPOINTS - stops.length) / spans);
  const each = room % 2 === 1 ? room : room - 1;
  if (each < 1) return stops;
  return stops.flatMap((stop, k) => {
    if (k === 0 || !blends(k)) return [stop];
    const [[t0, from], [t1, to]] = [stops[k - 1], stop];
    const between = Array.from({ length: each }, (_, j) => [round(t0 + ((t1 - t0) * (j + 1)) / (each + 1), 4), mix(from, to, (j + 1) / (each + 1))]);
    return [...between, stop];
  });
}

/** A gradient's UIGradient. */
const gradientProps = ({ angle, stops }) => {
  const all = cssBlend(stops);
  return {
    Color: { colorseq: all.map(([t, { hex }]) => [t, hex]) },
    Transparency: { numseq: all.map(([t, { alpha }]) => [t, round(1 - alpha, 3)]) },
    Rotation: round(angle - 90, 3),
  };
};

/** The one of 0, 90, 180 and 270 degrees that a gradient's angle is nearest to. */
const uprightOf = (angle) => (((Math.round(angle / 90) * 90) % 360) + 360) % 360;

/**
 * The UIGradient of a label whose letters show a gradient that runs over a larger box: the part of it that is behind the
 * label's box, at the nearest upright angle.
 * @param {NonNullable<TextSpec["gradient"]>} gradient
 * @param {number[]} label the label's box in page px
 */
export function letterGradient({ angle, stops, box }, label) {
  const upright = uprightOf(angle);
  const axis = upright % 180 === 0 ? 1 : 0;
  const share = (at) => (at - box[axis]) / box[axis + 2];
  const [near, far] = [share(label[axis]), share(label[axis] + label[axis + 2])];
  // Up and to the left it starts at the far side.
  const [from, to] = upright === 90 || upright === 180 ? [near, far] : [1 - far, 1 - near];
  const part = partOf(stops, from, to);
  const ts = rising(part.map(([t]) => (t - from) / (to - from)));
  return gradientProps({ angle: upright, stops: part.map(([, color], k) => [ts[k], color]) });
}

const isDrawn = ({ width, style }) => width > 0 && !["none", "hidden"].includes(style);
const outlineOf = (style) => ({ width: px(style["outline-width"]), style: style["outline-style"] });
/** How far the outline reaches past the box, in page px. */
export const rimOf = ({ style, zoom }) => (isDrawn(outlineOf(style)) ? Math.max(0, (px(style["outline-width"]) + px(style["outline-offset"])) * zoom) : 0);
/** Whether it has a border on any side. */
export const hasBorder = (node) => bordersOf(node).some(isDrawn);
/** Whether its borders are one line of a colour all around. */
const isOneLine = (borders) => borders.every((side) => side.style === "solid" && side.width === borders[0].width && side.color === borders[0].color);
/** Whether they are bars that a frame can draw: with a square corner, and one colour where two of them meet. */
const areBars = (node, borders) => cornerOf(node) === 0 && borders.every((side, k) => {
  const next = borders[(k + 1) % 4];
  return !isDrawn(side) || (side.style === "solid" && parseColor(side.color) !== null && (!isDrawn(next) || next.color === side.color));
});

/** The gradient of the element's own box, when it has just one that Roblox can draw. */
export function boxGradient(node) {
  const { style, box } = node;
  const layer = style["background-clip"] === "text" ? "none" : style["background-image"];
  return splitTop(layer).length === 1 && layer.startsWith("linear-gradient(") && !MIXED.test(layer) ? parseLinearGradient(layer, node, box) : null;
}

/** What fills an element's box, as CSS has it without its lengths: each page has its own. */
function fillOf(node) {
  const { "background-clip": clip, "background-color": color, "background-image": image } = node.style;
  if (clip === "text") return "";
  const isCovered = boxGradient(node)?.stops.every(([, { alpha }]) => alpha === 1);
  return [isCovered || parseColor(color)?.alpha === 0 ? "" : color, image === "none" ? "" : image.replace(/-?[\d.]+px/g, "px")].join(" ").trim();
}
/** Its borders as drawn, clockwise from the top, and its outline: how wide in page px, and in what. */
function linesOf(node) {
  const { style, zoom } = node;
  return [...bordersOf(node), { ...outlineOf(style), color: style["outline-color"] }]
    .map((side) => (isDrawn(side) && parseColor(side.color)?.alpha !== 0 ? { width: side.width * zoom, look: `${side.style} ${side.color}` } : { width: 0, look: "" }));
}
/** Its lines that are thicker or thinner there than on the desktop page, by over a px, which isn't seen: how wide each is `built` and `there`. */
export function thickerLines(here, there, [across, down], bars) {
  const theirs = linesOf(there);
  // What makes a line thicker: the left and right ones get wider, the top and bottom ones higher, an outline both.
  const thicker = [[down], [across], [down], [across], [across, down]];
  return linesOf(here).flatMap(({ width }, k) => thicker[k].map((times) => ({ built: bars[k] ?? width * times, there: theirs[k].width }))).filter(({ built, there: page }) => isOff(built, page));
}
/**
 * The number of its box-shadows that is furthest from the desktop page's, null when none has any. One that a page lacks is 0 there.
 * @param {number[]} grown how many times as wide and as high it is built there @param {number[]} soft and its blurs
 * @returns {{ of: "offset" | "spread" | "blur", built: number, there: number } | null}
 */
export function shadowOff(here, there, [across, down], soft) {
  const [mine, theirs] = [here, there].map((node) => {
    const all = splitTop(node.style["box-shadow"]).filter((shadow) => shadow !== "none").map((shadow) => parseShadow(shadow, node)).filter(isSeen);
    return [all.filter(({ inset }) => !inset), all.filter(({ inset }) => inset)];
  });
  const none = { x: 0, y: 0, blur: 0, spread: 0 };
  const off = mine.flatMap((own, kind) => Array.from({ length: Math.max(own.length, theirs[kind].length) }, (_, k) => {
    const [a, b] = [own[k] ?? none, theirs[kind][k] ?? none];
    return [["offset", a.x * across, b.x], ["offset", a.y * down, b.y], ["spread", a.spread * across, b.spread], ["spread", a.spread * down, b.spread], ...soft.map((times) => ["blur", a.blur * times, b.blur])];
  }).flat()).map(([of, built, page]) => ({ of, built, there: page }));
  return off.sort((a, b) => Math.abs(b.built - b.there) - Math.abs(a.built - a.there))[0] ?? null;
}
/** A px more or less isn't seen, nor what a block's whole offsets add to that. */
const isOff = (built, page) => Math.abs(built - page) > 1.05;
/**
 * What of an element's box looks different on the desktop page. What is built has the phone page's look, larger.
 * @param {Node} here @param {Node} there its twin
 * @param {[number, number]} grown how many times as wide and as high as on the phone page its look is built there
 * @param {(number | undefined)[]} bars how wide its borders are there, for those that are frames
 * @returns {string[]}
 */
export function unlike(here, there, grown, bars) {
  const [mine, theirs] = [here, there].map(linesOf);
  const [arcs, arcsThere] = [here, there].map(arcsOf);
  return [
    ["background", fillOf(here) !== fillOf(there)],
    ["corners", drawsBox(here) && drawsBox(there) && arcs.some((arc, k) => arc.some((length, side) => isOff(length * grown[side], arcsThere[k][side])))],
    ["border", mine.some(({ look }, k) => look !== theirs[k].look) || thickerLines(here, there, grown, bars).length > 0],
  ].filter(([, isUnlike]) => isUnlike).map(([kind]) => kind);
}

/** Where each line's letters are: in the middle half of its box. */
export const letterBoxes = ({ rows }) => rows.map(({ box: [x, y, w, h] }) => [x, y + h / 4, w, h / 2]);

/** Whether the element draws all over its box, not only along its edges. */
const isFilled = ({ tag, style }) => ["svg", "canvas", "img"].includes(tag) || style["border-image-source"] !== "none" ||
  (style["background-clip"] !== "text" && (style["background-image"] !== "none" || parseColor(style["background-color"])?.alpha > 0));
/** Whether the element draws anything but its text. */
export const drawsBox = (node) => isFilled(node) || node.style["box-shadow"] !== "none" || [...bordersOf(node), outlineOf(node.style)].some(isDrawn);

/** What is between a box and one in it, as boxes. */
const ring = ([X, Y, W, H], [x, y, w, h]) => (w <= 0 || h <= 0 ? [[X, Y, W, H]]
  : [[X, Y, W, y - Y], [X, y + h, W, Y + H - y - h], [X, y, x - X, h], [x + w, y, X + W - x - w, h]].filter(([, , wide, high]) => wide > 0 && high > 0));

/**
 * Where CSS draws an element of this box, its text aside: `solid` is the box, or its borders when nothing fills it, and
 * `all` has its outline and its shadows too.
 * @returns {{ solid: number[][], all: number[][] }}
 */
export function inkOf(node, box) {
  const { style, zoom } = node;
  const rim = rimOf(node);
  const own = splitTop(style["box-shadow"]).filter((shadow) => shadow !== "none").map((shadow) => parseShadow(shadow, node)).filter(isSeen);
  const thrown = [...own.filter(({ inset }) => !inset), ...(dropsOf(node) ?? []).map((drop) => ({ ...drop, blur: 2 * drop.blur, spread: rim }))];
  const reach = around([box, moved(box, 0, 0, rim), ...thrown.map(({ x, y, blur, spread }) => moved(box, x, y, blur + spread))]);
  if (isFilled(node)) return { solid: [box], all: [reach] };
  const less = ([x, y, w, h], [top, right, bottom, left]) => [x + left, y + top, w - left - right, h - top - bottom];
  const borders = bordersOf(node).map((side) => (isDrawn(side) && parseColor(side.color)?.alpha !== 0 ? side.width * zoom : 0));
  const insets = own.filter(({ inset }) => inset).map(({ x, y, blur, spread }) => [y, -x, -y, x].map((from) => from + blur + spread));
  const inside = less(box, borders);
  return { solid: ring(box, inside), all: ring(reach, less(inside, [0, 1, 2, 3].map((k) => Math.max(0, ...insets.map((sides) => sides[k]))))) };
}

/** Whether an element and all that is in it, `held`, can be one picture: nothing there scrolls, or is for a script. Its own ::before and ::after can have letters. */
export const isOnePicture = (node, held) => node.text === null && node.scroll === null && !held.some((kid) => !(kid.parent === node.i && kid.pseudoOf !== null) &&
  (kid.text !== null || kid.button || kid.live || kid.ui !== null || kid.gui || kid.scroll !== null));

/**
 * Why only a picture can show the element's own drawing, or null.
 * @param {Drop[]} drops the shadows it gets from what it is in
 * @param {boolean} asOne it and all in it can be one picture
 */
export function artReason(node, gradient, drops, asOne) {
  const { tag, style, skewed } = node;
  if (tag === "svg" || tag === "canvas") return tag;
  if (tag === "img") return "image";
  if (style["clip-path"] !== "none") return "clip-path";
  if (style["mask-image"] !== "none" || style["-webkit-mask-image"] !== "none") return "mask";
  // A drop-shadow of what draws nothing falls from what is in it.
  if (style.filter !== "none" && (dropsOf(node) === null || drawsBox(node) || asOne)) return "filter";
  if (skewed) return "skew";
  if (style["border-image-source"] !== "none") return "image";
  if (style["background-clip"] !== "text") {
    const layers = splitTop(style["background-image"]).filter((layer) => layer !== "none");
    if (layers.some((layer) => layer.startsWith("url("))) return "image";
    if (layers.some((layer) => layer.startsWith("repeating-"))) return "pattern";
    if (layers.some((layer) => /^(radial|conic)-/.test(layer))) return "radial";
    if (layers.length > 0 && !["auto", "100% 100%", "cover"].includes(style["background-size"])) return "pattern";
    const under = parseColor(style["background-color"]);
    const seeThrough = gradient?.stops.some(([, color]) => color.alpha < 1) && under?.alpha > 0;
    const isBlended = layers.length === 1 && under?.alpha > 0 && style["background-blend-mode"] !== "normal";
    if (layers.length > 1 || (layers.length === 1 && !gradient) || seeThrough || isBlended) return "gradients";
    // A frame is filled up to its edge, under its border too.
    const isShort = style["background-clip"] !== "border-box" && bordersOf(node).some((side) => isDrawn(side) && parseColor(side.color)?.alpha < 1);
    const isPadded = style["background-clip"] === "content-box" && ["top", "right", "bottom", "left"].some((side) => px(style[`padding-${side}`]) > 0);
    if ((layers.length > 0 || under?.alpha > 0) && (isShort || isPadded)) return "background";
  }
  const borders = bordersOf(node);
  if (borders.some(isDrawn) && !isOneLine(borders) && !areBars(node, borders)) return "border";
  if (cornerOf(node) === null) {
    // Corners matter only where something is drawn up to them.
    const color = parseColor(style["background-color"]);
    if (color?.alpha > 0 || gradient || borders.some(isDrawn) || style["box-shadow"] !== "none") return "corners";
  }
  // A shadow is seen through what isn't solid. A UIShadow isn't.
  const solid = gradient ? gradient.stops.every(([, color]) => color.alpha === 1) : parseColor(style["background-color"])?.alpha === 1;
  if (drops.length > 0 && drawsBox(node) && !solid) return "filter";
  return null;
}
/** What to say of an inline element whose box is on several lines. */
export const overLines = (node, where = "") => [
  `its ${isFilled(node) ? "background" : "border"} runs over ${node.lines} lines${where}, and is built as one box around ${node.lines > 2 ? "all" : "both"}`,
  "give the words of each line an element of their own, or display:inline-block",
];
/** Whether a drop-shadow falls from the element's own drawing, and so from nothing in it. A lean is only passed on. */
export const throwsAll = (node, art) => drawsBox(node) || ![null, "skew"].includes(art);

/** Whether the element's text goes past its box: a line wider than the box, or one below it. */
const runsOut = ({ rows, box: [x, y, w, h] }) => rows.some(({ box: [rx, ry, rw, rh] }) => rx < x - 1 || rx + rw > x + w + 1 || ry + rh / 2 > y + h);

/** What an element draws that isn't read as an element (`pseudo`), and what to do about it. @returns {[string, string]} */
export const lostOf = (which) => ({
  marker: ["its bullet or number", "list-style:none, and write it as an element or in ::before"],
  "first-letter": ["its ::first-letter", "write that letter as an element of its own"],
  "shadow-root": ["what is in its shadow root", "write it as elements of the page"],
}[which] ?? [`its ::${which}`, "write it as an element, with a data-ui name"]);

/** What the element shows that neither Roblox nor a picture of it can: named, with what to do. */
function undrawn(node, art, listed) {
  const { style, text } = node;
  const list = (what, todo) => listed.push({ what, todo });
  if (style["backdrop-filter"] !== "none") list(`backdrop-filter ${style["backdrop-filter"]}`, "Roblox can't blur what is behind a frame: use a darker, less see-through fill");
  if (style["mix-blend-mode"] !== "normal") list(`mix-blend-mode ${style["mix-blend-mode"]}`, "Roblox draws every GUI normally: pick the blended colour");
  if (style.transform.startsWith("matrix3d(") || style.rotate.includes(" ")) list("a 3D transform", "Roblox turns a GUI only in its plane: draw it flat");
  if (style["animation-name"] !== "none") list(`the animation ${style["animation-name"]}`, "built at rest: play it from a script");
  if (["video", "audio", "iframe", "object", "embed", "input", "select", "textarea"].includes(node.tag)) list(`a <${node.tag}>`, "build it by hand");
  if (["progress", "meter"].includes(node.tag)) list(`a <${node.tag}>`, "draw it as a track with a data-live fill");
  if (isDrawn({ width: px(style["column-rule-width"]), style: style["column-rule-style"] })) list("its column-rule", "draw each line as an element");
  if (!art && node.lines > 1) list(...overLines(node));
  const [across, down] = node.scales;
  if (!node.skewed && Math.max(across / down, down / across) > 1.03) {
    const isRound = drawsBox(node) && radiiOf(node).some((radius) => radius > 0);
    const uneven = [text !== null && "letters", !art && (hasBorder(node) || isDrawn(outlineOf(style))) && "border", !art && isRound && "corners"].filter(Boolean);
    if (uneven.length > 0) list(`its ${uneven.join(", ").replace(/, (?=\w+$)/, " and ")} ${uneven.join() === "border" ? "is" : "are"} stretched`, `Roblox can't stretch that: ${text === null ? "" : "use a taller font, or "}scale both ways alike`);
  }
  const outline = outlineOf(style);
  if (!art && isDrawn(outline) && outline.style !== "solid") list(`its ${outline.style} outline`, "drawn solid: make it solid on the page too, or draw it as a border, which can be a picture");
  if (MIXED.test(style["background-image"]) && (art === "gradients" || style["background-clip"] === "text")) {
    list("the colours of its gradient aren't mixed in rgb", `${art === "gradients" ? "it is a picture for that" : "drawn mixed in rgb"}: write its stops in rgb`);
  }
  if (!art) for (const which of node.pseudo) list(...lostOf(which));
  if (text === null) return;
  if (node.skewed) list("its slanted letters", "Roblox draws letters upright: take the lean off, or skew them back in an element of their own");
  if (node.mirror.some(Boolean)) list("its mirrored letters", "Roblox can't mirror a text: mirror them back in an element of their own");
  if (style["writing-mode"] !== "horizontal-tb") list(`writing-mode ${style["writing-mode"]}`, "Roblox writes level: write it level, and turn it with rotate");
  if (runsOut(node) && (style["text-overflow"] === "ellipsis" || style["-webkit-line-clamp"] !== "none")) list("the ... where its text is cut", "Roblox cuts it with no dots: use a shorter text");
  if (px(style["letter-spacing"]) !== 0) list(`letter-spacing ${style["letter-spacing"]}`, "Roblox has none: take it off the page");
  if (px(style["word-spacing"]) !== 0) list(`word-spacing ${style["word-spacing"]}`, "Roblox has none: take it off the page");
  if (style["font-variant-caps"] !== "normal") list(style["font-variant-caps"], "Roblox has none: write it in capitals of one size");
  if (style["text-align"] === "justify" && node.rows.length > 1) list("text-align justify", "Roblox spreads no words: align it to a side");
  if (style["text-decoration-line"] !== "none") list(`text-decoration ${style["text-decoration-line"]}`, "use RichText by hand");
}

/** An element's box inside its borders and padding. */
export function contentBox(node) {
  const [x, y, w, h] = insideOf(node, node.box);
  const [top, right, bottom, left] = ["top", "right", "bottom", "left"].map((side) => px(node.style[`padding-${side}`]) * node.zoom);
  return [x + left, y + top, w - left - right, h - top - bottom];
}
export const isRow = ({ style }) => /flex$/.test(style.display) && style["flex-direction"].startsWith("row");
const isPlaced = ({ style }) => /absolute|fixed/.test(style.position);
/** The side that text-align puts the lines in an element at. */
const alignedAt = ({ style }) => ({ center: "Center", "-webkit-center": "Center", right: "Right", "-webkit-right": "Right", end: "Right" }[style["text-align"]] ?? "Left");

/** The side of an element that something in it is nearest to; null when that is as wide as the element. */
function nearestSide(holder, [x, , w]) {
  const [from, , wide] = contentBox(holder);
  const [free, at] = [wide - w, x - from];
  return free <= 1 ? null : [["Center", free / 2], ["Left", 0], ["Right", free]].sort((a, b) => Math.abs(a[1] - at) - Math.abs(b[1] - at))[0][0];
}

/** What stands before something in a flex row, and what stands after it. */
function besideIn(row, box, nodes, self) {
  const others = nodes.filter((kid) => kid.parent === row.i && kid !== self && !isPlaced(kid) && kid.box[2] > 0);
  const middle = ([x, , w]) => x + w / 2;
  return [others.filter((kid) => middle(kid.box) < middle(box)), others.filter((kid) => middle(kid.box) >= middle(box))];
}

/** The side of a text in a row that is in the middle: a live one with something at one side only has room at the other. */
function openSide(row, box, nodes, self) {
  const [before, after] = besideIn(row, box, nodes, self);
  if (!(self ?? row).live || (before.length > 0) === (after.length > 0)) return "Center";
  return before.length > 0 ? "Left" : "Right";
}

/**
 * The side of a flex row that something in it is at: what has free room at its left alone is at the right. That room is
 * where a margin is auto or a part grows, else where justify-content has it.
 * @param {number[]} box the thing's own, @param {Node} [self] and its element: the row's own text has none
 */
function sideInRow(row, box, nodes, self = undefined) {
  const [before, after] = besideIn(row, box, nodes, self);
  const isAuto = (node, side) => node?.style[`margin-${side}`] === "auto";
  const takesRoom = (kid) => Number(kid.style["flex-grow"]) > 0 || isAuto(kid, "left") || isAuto(kid, "right");
  const [atLeft, atRight] = [isAuto(self, "left") || before.some(takesRoom), isAuto(self, "right") || after.some(takesRoom)];
  if (atLeft || atRight) return atLeft && atRight ? "Center" : atLeft ? "Right" : "Left";
  const [start, end] = row.style["flex-direction"] === "row-reverse" ? ["Right", "Left"] : ["Left", "Right"];
  // Newer Chromes write flex-end as flow-end.
  const justify = row.style["justify-content"].replace(/^(un)?safe /, "").replace("flow-", "flex-");
  if (justify === "center") return openSide(row, box, nodes, self);
  if (justify === "space-between") return before.length + after.length === 0 ? start : before.length === 0 ? "Left" : after.length === 0 ? "Right" : "Center";
  return { "space-around": "Center", "space-evenly": "Center", "flex-end": end, right: "Right", end: "Right", left: "Left", start: "Left" }[justify] ?? start;
}

/** The side that an element's margins put it at, where it has free room: an auto one takes that. */
const sideByMargins = ({ style }) => (style["margin-left"] !== "auto" ? "Left" : style["margin-right"] === "auto" ? "Center" : "Right");

/** The side that an element which is only as wide as its text stays at when that gets longer. */
function pinnedAt(node, nodes) {
  const { style, zoom, box } = node;
  const holder = nodes[node.parent];
  if (isPlaced(node)) {
    const byRight = style.left === "auto" && style.right !== "auto";
    // left: 50% and half its own width back, or right: 50% and half of it on.
    const [, moved = 0] = /^matrix\((?:[^,]+,){4} *([^,]+)/.exec(style.transform) ?? [];
    const half = box[2] / zoom / 2;
    if (Math.abs(Number(moved) + half) <= 1 || style.translate.startsWith("-50%")) return "Center";
    if (byRight && (Math.abs(Number(moved) - half) <= 1 || style.translate.startsWith("50%"))) return "Center";
    return style.left !== "auto" && style.right !== "auto" ? sideByMargins(node) : byRight ? "Right" : "Left";
  }
  if (!holder) return "Left";
  if (isRow(holder)) return holder.hugs ? pinnedIn(holder, box, nodes, node) : sideInRow(holder, box, nodes, node);
  if (/flex|grid/.test(holder.style.display)) return nearestSide(holder, box) ?? pinnedAt(holder, nodes);
  if (holder.hugs) return pinnedAt(holder, nodes);
  if (/^(inline|contents)/.test(style.display)) return alignedAt(holder);
  return sideByMargins(node);
}

/** The same for what is in a row that is only as wide as that. */
function pinnedIn(row, box, nodes, self) {
  const side = pinnedAt(row, nodes);
  return side === "Center" ? openSide(row, box, nodes, self) : side;
}

/**
 * The side that a text is at, and so the one that a longer one doesn't move: from the element's text-align, where that
 * has a say, else from the flex row that places it, else from where it was drawn.
 */
function alignOf(node, nodes) {
  const { style, textBox, rows, hugs } = node;
  // In a flex or grid box text-align has a say only where one text has several lines.
  if (textBox && rows.length === 1 && /flex|grid/.test(style.display)) {
    if (hugs) return isRow(node) ? pinnedIn(node, textBox, nodes) : pinnedAt(node, nodes);
    return isRow(node) ? sideInRow(node, textBox, nodes) : nearestSide(node, textBox) ?? alignedAt(node);
  }
  // In an element that is only as wide as its text it has none, unless it is set right there.
  const holder = nodes[node.parent];
  const isOwn = holder !== undefined && holder.style["text-align"] !== style["text-align"];
  return hugs && rows.length === 1 && !isOwn ? pinnedAt(node, nodes) : alignedAt(node);
}

/**
 * The family whose face the text gets, without quotes: the one that drew most of it, else the first. `absent`: this PC
 * lacks the first one, which is `family` then. `others` drew the rest of it. `unsure`: the font that drew most of it can
 * be any of the families in `could`.
 */
function familyOf({ style, fonts }, { missing = [], web }) {
  const first = nameOf(familiesOf(style["font-family"])[0] ?? "");
  if (missing.includes(first)) return { family: first, absent: true, others: [] };
  const drew = familiesThatDrew(style["font-family"], fonts, web).map((names) => names.map(nameOf));
  const most = drew.findIndex((names) => names.length > 0);
  const family = drew[most]?.[0] ?? first;
  const others = new Set(drew.filter((names) => names.length > 0 && !names.includes(family)).map(([name]) => name));
  return { family, absent: false, others: [...others], ...(drew[most]?.length > 1 && { unsure: fonts[most].family, could: drew[most] }) };
}

/** The letters that only icon fonts have. */
const ICONS = /^[\ue000-\uf8ff\s]+$/;
const COVERS = "its outline covers half of each letter's edge";

/** The gradient in the letters, or the one colour nearest to what is in them. Lists what they lose. */
function letterFill(node, box, listed) {
  const { style, box: own } = node;
  const image = style["background-image"];
  const layers = splitTop(image).filter((layer) => layer !== "none");
  const sizes = splitTop(style["background-size"]);
  // The last one is under the others.
  const last = layers.length - 1;
  const fill = parseColor(style["-webkit-text-fill-color"]);
  if (fill.alpha > 0) listed.push({ what: `its fill ${style["-webkit-text-fill-color"]} over what is in its letters`, todo: "drawn without it: mix it into the background's colours, and make the fill transparent" });
  const gradient = layers[last]?.startsWith("linear-gradient(") && ["auto", "100% 100%", "cover"].includes(sizes[last % sizes.length]) ? parseLinearGradient(layers[last], node, box ?? own) : null;
  // Room for the two ends of the part behind the label.
  if (gradient && gradient.stops.length <= MAX_KEYPOINTS - 2) {
    if (last > 0) listed.push({ what: "the pattern on its letters", todo: "Roblox has one gradient in a text: draw them flat, or make the text a picture" });
    const upright = uprightOf(gradient.angle);
    if (Math.abs(gradient.angle - Math.round(gradient.angle / 90) * 90) > 0.01) listed.push({ what: `the gradient of its letters leans, at ${round(gradient.angle, 1)} degrees`, todo: `drawn at ${upright}: write ${upright}deg on the page too` });
    return { color: parseColor("rgb(255, 255, 255)"), gradient: { ...gradient, box: box ?? own } };
  }
  const colors = [...image.matchAll(/rgba?\([^)]*\)/g)].map(([color]) => parseColor(color));
  const color = { ...(colors[(colors.length - 1) >> 1] ?? parseColor(style["background-color"])), alpha: 1 };
  if (layers.length > 0) listed.push({ what: "gradient text", todo: `drawn in one colour, ${color.hex}: add a UIGradient to the label by hand` });
  return { color, gradient: null };
}

/**
 * The text's shadows, and in `listed` where Roblox draws them otherwise. The radius for a blur is measured: Roblox's is
 * softer than CSS's at the same number.
 * @returns {{ shadows: TextSpec["shadows"], onto: number[] }} `onto`: the elements that those of `drops` that are drawn fall on
 */
function letterShadows(node, drops, { size, stroke, gradient, color }, listed) {
  const { style, zoom } = node;
  const own = splitTop(style["text-shadow"]).filter((shadow) => shadow !== "none").map((shadow) => parseShadow(shadow, node)).filter(isSeen);
  const list = (what, todo) => listed.push({ what, todo });
  if (own.length > 0 && gradient) list(`its text-shadow ${style["text-shadow"]}: the page draws it over the gradient, Roblox behind the letters`, "put it on a copy of the text under this one, or use filter: drop-shadow");
  else if (stroke && own.some(({ ink }) => ink.hex !== stroke.color)) list(`its text-shadow ${style["text-shadow"]}: Roblox draws it behind its outline`, "give it the outline's colour, or use filter: drop-shadow");
  if (drops.length > 1 || (drops.length > 0 && own.length > 0)) list("each of its shadows falls from the letters alone, not from its other shadows too", "use one, and -webkit-text-stroke for an outline");
  // A drop-shadow is as clear as the letters that throw it. Roblox fades none with its text.
  const alphas = gradient ? gradient.stops.map(([, { alpha }]) => alpha) : [color.alpha];
  const seen = alphas.reduce((sum, alpha) => sum + alpha, 0) / alphas.length;
  if (drops.length > 0 && alphas.some((alpha) => alpha !== alphas[0])) list("its letters fade from one end to the other, and its shadow doesn't", "make the letters' gradient solid, or take the shadow off");
  const spec = ({ x, y, ink }, blur, alpha) => ({ x: round(x, 3), y: round(y, 3), blur: round(blur, 3), color: ink.hex, transparency: round(1 - ink.alpha * alpha, 3), outlined: false });
  const shadows = [];
  const onto = [];
  const add = (shadow, soft, radius, alpha = 1) => {
    if (alpha === 0 || (shadow.x === 0 && shadow.y === 0 && shadow.blur === 0)) return;
    if (soft > size / 3) list(`the blur of its shadow is ${round(shadow.blur / zoom, 1)}px, more than Roblox draws as dark at this size`, "use a smaller blur");
    shadows.push(spec(shadow, radius, alpha));
    onto.push(...(shadow.onto ?? []));
  };
  for (const shadow of own) add(shadow, shadow.blur, shadow.blur === 0 ? 0 : shadow.blur <= 8 ? 0.4 * shadow.blur + 0.5 : 0.3 * shadow.blur);
  for (const drop of drops) {
    // The same number is twice as soft in a drop-shadow.
    if (!stroke) add(drop, 2 * drop.blur, (drop.blur <= 6 ? 0.8 : 0.6) * drop.blur, seen);
    else if (round(drop.x, 3) === 0 && round(drop.y, 3) === 0) {
      // A hard copy would be right under the label.
      if (drop.blur > 0) list("its drop-shadow is a glow around its outline, and isn't drawn", "move it down and make it hard, or take the outline off");
    } else {
      if (drop.blur > 0) list("its drop-shadow is drawn without its blur", "make it hard on the page too, or take the outline off");
      shadows.push({ ...spec(drop, 0, 1), outlined: true, letters: round(1 - seen, 3) });
      onto.push(...(drop.onto ?? []));
    }
  }
  return { shadows, onto };
}

/** @returns {{ text: TextSpec | null, onto: number[] }} `onto` as letterShadows has it */
function textOf(node, drops, ctx, listed, errors) {
  const { style, zoom, rows } = node;
  if (ICONS.test(node.text)) {
    errors.push("its text is a letter of an icon font: use an <svg> or <img> icon");
    return { text: null, onto: [] };
  }
  const { families, thai = new Set() } = ctx;
  const { family, absent, others, unsure, could } = familyOf(node, ctx);
  const inThai = hasThai(node.text);
  const found = faceFor(families, family, Number(style["font-weight"]) || 400, style["font-style"] !== "normal", { thai: inThai || thai.has(family) });
  const wrong = absent ? [`the page asks for ${family} and this PC doesn't have it, so the page isn't drawn as designed: add it with @font-face or a Google Fonts link`] : [];
  if (found.error) wrong.push(found.error);
  if (wrong.length > 0) {
    errors.push(wrong.join(". "));
    return { text: null, onto: [] };
  }
  if (unsure) listed.push({ what: `its letters are in ${could.join(" or in ")}: the font's file has another name, ${unsure}`, todo: `built in ${family}: name only its own font in its font-family` });
  for (const other of others) listed.push({ what: `part of its text is in ${other}`, todo: "put it in an element of its own" });
  if (inThai && !drawsThai(family) && !others.some(drawsThai)) {
    // One in the list would have drawn them.
    const lost = node.fonts.length > 0 ? familiesOf(style["font-family"]).map(nameOf).find(drawsThai) : undefined;
    listed.push({ what: `its Thai letters are not in ${family}: Roblox draws them in its own stand-in`, todo: lost ? `${lost} isn't on this PC: add it with @font-face or a Google Fonts link` : "use Kanit or Prompt" });
  }
  if (found.note) listed.push({ what: found.note, todo: "change the page's font, then look at it again" });
  if (!isMeasured(found.face)) listed.push({ what: `the letters of ${family} ${found.face.weight} are not measured`, todo: "compare the text's size with the page in Studio" });
  const fill = parseColor(style["-webkit-text-fill-color"]);
  const isBare = style["background-image"] === "none" && parseColor(style["background-color"])?.alpha === 0;
  const shows = style["background-clip"] === "text" && (fill.alpha === 0 || (fill.alpha < 1 && !isBare));
  const { color, gradient } = shows ? letterFill(node, ctx.gradientBox, listed) : { color: fill, gradient: null };
  const strokeWidth = px(style["-webkit-text-stroke-width"]) * zoom;
  const strokeColor = parseColor(style["-webkit-text-stroke-color"]);
  // CSS centres the stroke on the letter's edge; Roblox's goes as far out, and as far in under the letters.
  const stroke = strokeWidth > 0 && strokeColor?.alpha > 0 ? { color: strokeColor.hex, transparency: round(1 - strokeColor.alpha, 3), thickness: round(strokeWidth / 2, 3) } : null;
  // An outline is drawn over a background in the letters, whatever the order.
  if (stroke && shows) listed.push({ what: COVERS, todo: "put the outline on a copy of the text under this one" });
  else if (stroke && !/^(markers )?stroke/.test(style["paint-order"]) && stroke.color !== color.hex) listed.push({ what: COVERS, todo: "add paint-order: stroke fill" });
  const size = round(px(style["font-size"]) * zoom, 3);
  const { shadows, onto } = letterShadows(node, drops, { size, stroke, gradient, color }, listed);
  return { onto, text: {
    text: node.text, rows, box: node.textBox, lines: rows.length, size,
    lineHeight: style["line-height"] === "normal" ? rows[0]?.box[3] ?? 0 : round(px(style["line-height"]) * zoom, 3),
    face: found.face, align: alignOf(node, ctx.nodes ?? []), color: { hex: color.hex, transparency: round(1 - color.alpha, 3) },
    stroke, shadows, gradient,
  } };
}

/**
 * Two copies of a text, one on the other, as one: the fill of the upper one, the outline and shadows of the lower one. An
 * outline over a gradient is written so on a page. null when they aren't that.
 * @param {Node} upper @param {Node} lower
 * @param {Map<number, Styled>} styled
 * @returns {Styled | null} the upper one's look with the text of both
 */
export function mergeCopies(upper, lower, styled) {
  const [over, under] = [upper, lower].map(({ i }) => styled.get(i));
  if (!over.text || !under.text?.stroke || over.text.stroke) return null;
  const alike = (what) => what(upper, over) === what(lower, under);
  const same = alike((node, { text: { size, face, rows } }) => JSON.stringify([size, face, rows.map((row) => row.text), node.rotation, node.live, node.button, node.shown, node.style.opacity]));
  const near = same && over.text.rows.every(({ box }, k) => box.every((n, side) => Math.abs(n - under.text.rows[k].box[side]) <= 1));
  const bare = [upper, lower].every((node) => !drawsBox(node) && styled.get(node.i).art === null && node.pseudo.length === 0);
  const solid = over.text.color.transparency === 0 && (over.text.gradient?.stops ?? []).every(([, { alpha }]) => alpha === 1);
  if (!near || !bare || !solid || upper.style["text-shadow"] !== "none" || upper.style.filter !== "none") return null;
  // The upper one's letters throw the shadows of what both are in too, and fill them.
  const shadows = under.text.shadows.map((shadow) => (shadow.outlined && over.text.shadows.length > 0 ? { ...shadow, letters: 0 } : shadow));
  return {
    ...over, text: { ...over.text, stroke: under.text.stroke, shadows },
    onto: under.onto,
    // The upper one's fill hides that half of the outline, and the shadows are the lower one's.
    listed: [...over.listed.filter(({ what }) => !what.includes("shadow")), ...under.listed.filter(({ what }) => what !== COVERS)],
  };
}

/** What to do about a background that repeats in more than one layer. */
export const ONE_EACH = "put each repeating layer in an element of its own, or one in ::before and one in ::after";
/** The element without its top background layer. */
function withoutLayer(node) {
  const [layers, sizes, clips] = ["image", "size", "clip"].map((what) => splitTop(node.style[`background-${what}`]));
  const images = layers.slice(1);
  const [theirs, cut] = [sizes, clips].map((values) => images.map((_, k) => values[(k + 1) % values.length]).join(", "));
  // With no layer left, the clip is still that of the colour under it.
  return { ...node, style: { ...node.style, "background-image": images.join(", ") || "none", "background-size": theirs || "auto", "background-clip": cut || clips.at(-1) } };
}

/**
 * @param {Node} node
 * @param {{ families: import("./fonts.mjs").Families, kids: number, pseudos?: number, missing?: string[], web?: string[],
 *   thai?: Set<string>, drops?: (Drop & { onto?: number[] })[], asOne?: boolean, gradientBox?: number[], cutsShadow?: boolean, room?: [number, number], nodes?: Node[] }} ctx
 *   `kids`: how many children it has; `pseudos`: how many of them are its ::before and ::after; `missing` and `web`: the
 *   Snapshot's; `thai`: the fonts that Thai text on the page is in; `drops`: the drop-shadows that fall from its box for
 *   what it is in, or from its text for that and its own filter, each with the elements it falls `onto`; `asOne`: it
 *   and all in it can be one picture; `gradientBox`: what the gradient in its letters runs over, when that isn't its own
 *   box; `cutsShadow`: it cuts what throws a drop-shadow that falls out of it; `room`: how much wider and higher it is when
 *   the fill that it is, or is in, is full; `nodes`: all of its page, which say what places its text
 * @returns {Styled}
 */
export function styleNode(node, ctx) {
  const { style, zoom, mirror, box: [, , w, h] } = node;
  const listed = [];
  const errors = [];
  const short = Math.min(w, h);
  const gradient = boxGradient(node);
  const drops = ctx.drops ?? [];
  const art = artReason(node, gradient, drops, ctx.asOne);
  if (["image", "pattern", "radial", "gradients"].includes(art) && drops.length === 0 && style.filter === "none") {
    // Roblox repeats a tile over what it can draw itself. A shadow of the pattern's own shape takes a picture.
    const [tile, plain] = [tileOf(node, ctx.room), withoutLayer(node)];
    if (tile && artReason(plain, boxGradient(plain), drops, ctx.asOne) === null) return { ...styleNode(plain, ctx), tile };
    const repeats = repeatsIn(node);
    if (repeats > 1 && artReason({ ...node, style: { ...style, "background-image": "none" } }, null, drops, ctx.asOne) === null) listed.push({ what: `${repeats} layers of its background repeat, so it is a picture, not a tile`, todo: ONE_EACH });
  }
  undrawn(node, art, listed);
  const all = throwsAll(node, art);
  const { text, onto } = node.text === null ? { text: null, onto: [] } : textOf(node, all ? [] : ctx.drops ?? dropsOf(node) ?? [], ctx, listed, errors);
  if (all) onto.push(...drops.flatMap((drop) => drop.onto ?? []));
  if (ctx.cutsShadow) listed.push({ what: "cuts the drop-shadow of what is in it, which falls out of it on the page", todo: "give it a fill of its own, so the shadow falls from it, or take its overflow: hidden off" });
  // As CSS has it, along the element's own axes.
  const css = ({ x, y, blur, ink: { rgb, alpha } }) => `drop-shadow(${(mirror[0] ? -x : x) / zoom}px ${(mirror[1] ? -y : y) / zoom}px ${blur / zoom}px rgba(${rgb.join(", ")}, ${alpha}))`;
  const thrown = all ? drops : [];
  const filter = art && thrown.length > 0 ? [...(style.filter === "none" ? [] : [style.filter]), ...thrown.map(css)].join(" ") : null;
  const shaded = all && (thrown.length > 0 || dropsOf(node)?.length > 0);
  const opacity = Number(style.opacity);
  const props = { BackgroundTransparency: 1 };
  const helpers = [];

  // A picture of the element has its ::before and ::after in it.
  const inside = ctx.kids - (art ? ctx.pseudos ?? 0 : 0);
  if ((inside > 0 || runsOut(node)) && cuts(node)) props.ClipsDescendants = true;
  if (art || short <= 0) return { props, helpers, sides: [], text, art, tile: null, filter, shaded, onto, opacity, listed, errors };

  const color = parseColor(style["background-color"]);
  if (gradient) {
    props.BackgroundColor3 = "#FFFFFF";
    props.BackgroundTransparency = 0;
    helpers.push({ class: "UIGradient", props: gradientProps(gradient) });
  } else if (color?.alpha > 0) {
    props.BackgroundColor3 = color.hex;
    props.BackgroundTransparency = round(1 - color.alpha, 3);
  }

  const radius = style["border-top-left-radius"];
  const corner = radius.endsWith("%") ? px(radius) / 100 : (px(radius) * zoom) / short;
  if (corner > 0) helpers.push({ class: "UICorner", props: { CornerRadius: { udim: [round(Math.min(0.5, corner)), 0] } } });

  const stroke = (where, width, value, offset = 0) => {
    const ink = parseColor(value);
    if (!ink || ink.alpha === 0) return;
    helpers.push({ class: "UIStroke", props: {
      ApplyStrokeMode: enumOf("ApplyStrokeMode", "Border"), BorderStrokePosition: enumOf("BorderStrokePosition", where),
      StrokeSizingMode: enumOf("StrokeSizingMode", "ScaledSize"), LineJoinMode: enumOf("LineJoinMode", corner > 0 ? "Round" : "Miter"),
      Thickness: round((width * zoom) / short), Color: ink.hex, Transparency: round(1 - ink.alpha, 3),
      ...(offset === 0 ? {} : { BorderOffset: { udim: [round((offset * zoom) / short), 0] } }),
    } });
  };
  const borders = bordersOf(node);
  const oneLine = isOneLine(borders);
  if (oneLine && isDrawn(borders[0])) stroke("Inner", borders[0].width, borders[0].color);
  const sides = oneLine ? [] : borders.flatMap((side, k) => {
    const { hex, alpha } = parseColor(side.color) ?? { alpha: 0 };
    return isDrawn(side) && alpha > 0 ? [{ side: ["Top", "Right", "Bottom", "Left"][k], width: round(side.width * zoom, 3), color: hex, transparency: round(1 - alpha, 3) }] : [];
  });
  const outline = outlineOf(style);
  if (isDrawn(outline)) stroke("Outer", outline.width, style["outline-color"], px(style["outline-offset"]));

  const own = splitTop(style["box-shadow"]).filter((shadow) => shadow !== "none").map((shadow) => parseShadow(shadow, node));
  if (thrown.length > 1 || (thrown.length > 0 && own.some((shadow) => isSeen(shadow) && !shadow.inset))) listed.push({ what: "each of its shadows falls from its box alone, not from its other shadows too", todo: "use one" });
  // A drop-shadow is under the others and twice as soft, and falls from the outline too.
  const shadows = [...own, ...thrown.map((drop) => ({ ...drop, blur: 2 * drop.blur, spread: rimOf(node), inset: false }))];
  shadows.forEach((shadow, k) => {
    if (!isSeen(shadow)) return;
    const { x, y, blur, spread, inset, ink } = shadow;
    // Spread is the growth of the whole size, both sides together. CSS starts an inset shadow inside the border.
    const [top, right, bottom, left] = borders.map(({ width }) => (inset ? width * zoom : 0));
    // Studio draws one with no blur in steps along a round corner. Half a px makes it as smooth as on the page, with no halo yet.
    const soft = blur === 0 && !inset && corner > 0 ? 0.5 : blur;
    helpers.push({ class: "UIShadow", props: {
      Color: ink.hex, Transparency: round(1 - ink.alpha, 3), Offset: { udim2: [round((x + (left - right) / 2) / w), 0, round((y + (top - bottom) / 2) / h), 0] },
      BlurRadius: { udim: [round(soft / short), 0] }, Spread: { udim2: [round((2 * spread + left + right) / w), 0, round((2 * spread + top + bottom) / h), 0] },
      Inset: inset, ShowBehindParent: false, ZIndex: shadows.length - k,
    } });
  });
  return { props, helpers, sides, text, art, tile: null, filter, shaded, onto, opacity, listed, errors };
}

/** Every element's look, by its index. */
export function styleAll({ nodes, missing = [], web }, families) {
  const kids = new Map();
  const pseudos = new Map();
  for (const { parent, pseudoOf } of nodes) for (const count of pseudoOf ? [kids, pseudos] : [kids]) count.set(parent, (count.get(parent) ?? 0) + 1);
  const thai = new Set(nodes.filter((node) => !node.mock && node.text !== null && hasThai(node.text)).map((node) => familyOf(node, { missing, web }).family));
  const { drops, cutters, asOne } = dropsOn(nodes);
  /** The box of the outermost element with the gradient that is in its letters: the reader gives it to all in that one. */
  const gradientBox = (node) => {
    let at = node;
    const { "background-clip": clip, "background-image": image } = node.style;
    while (clip === "text" && nodes[at.parent]?.style["background-clip"] === "text" && nodes[at.parent].style["background-image"] === image) at = nodes[at.parent];
    return at === node ? undefined : at.box;
  };
  const roomOf = (node) => {
    const grows = node.style["background-image"] === "none" ? null : growsWith(node, nodes);
    return grows ? (grows.start[0] === 0.5 ? [0, grows.room] : [grows.room, 0]) : undefined;
  };
  return new Map(nodes.map((node) => [node.i, styleNode(node, {
    nodes, families, kids: kids.get(node.i) ?? 0, pseudos: pseudos.get(node.i), missing, web, thai, drops: drops.get(node.i), asOne: asOne.has(node.i), gradientBox: gradientBox(node), cutsShadow: cutters.has(node.i), room: roomOf(node),
  })]));
}
