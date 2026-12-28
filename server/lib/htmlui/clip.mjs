import { turned } from "./fit.mjs";

/**
 * Where an element cuts what is in it: at the inside of its borders, round where its corners are. Pure.
 *
 * @typedef {import("./read.mjs").Node} Node
 */

const SIDES = ["top", "right", "bottom", "left"];
const CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"];
/** The number a CSS length starts with. */
export const px = (value) => Number.parseFloat(value) || 0;

/** The borders at the top, right, bottom and left of the box as the page draws it, in the element's own px. */
export function bordersOf({ style, mirror }) {
  const [top, right, bottom, left] = SIDES.map((side) => ({ width: px(style[`border-${side}-width`]), style: style[`border-${side}-style`], color: style[`border-${side}-color`] }));
  return [mirror[1] ? bottom : top, mirror[0] ? left : right, mirror[1] ? top : bottom, mirror[0] ? right : left];
}

/** A box inside an element's borders, on one of the pages. */
export function insideOf(node, [x, y, w, h]) {
  const [top, right, bottom, left] = bordersOf(node).map(({ width }) => width * node.zoom);
  const inside = [x + left, y + top, w - left - right, h - top - bottom];
  return inside[2] > 0 && inside[3] > 0 ? inside : [x, y, w, h];
}

/** The radius of a box's corners in page px, or null when they aren't four alike and round. */
export function cornerOf({ style, zoom, box: [, , w, h] }) {
  const radii = CORNERS.map((corner) => style[`border-${corner}-radius`]);
  if (radii.some((radius) => radius !== radii[0] || /\s/.test(radius) || (radius.endsWith("%") && px(radius) > 0 && Math.abs(w - h) > 0.5))) return null;
  return Math.min(w / 2, h / 2, radii[0].endsWith("%") ? (px(radii[0]) / 100) * w : px(radii[0]) * zoom);
}

/** The CSS radius of each corner as drawn, clockwise from the top left. */
const drawnRadii = ({ style, mirror }) => CORNERS.map((_, k) => {
  const across = mirror[0] ? k ^ 1 : k;
  return style[`border-${CORNERS[mirror[1] ? 3 - across : across]}-radius`];
});
const lengthOf = (radius, side, zoom) => (radius.endsWith("%") ? (px(radius) / 100) * side : px(radius) * zoom);

/** How round a box is at each corner as drawn, in page px. */
export function radiiOf(node) {
  const { zoom, box: [, , w, h] } = node;
  return drawnRadii(node).map((radius) => Math.min(w / 2, h / 2, lengthOf(radius, w, zoom)));
}

/** How wide and how high the arc of each corner is as drawn, in page px: an oval's differ. */
export function arcsOf(node) {
  const { zoom, box: [, , w, h] } = node;
  const arcs = drawnRadii(node).map((radius) => {
    const [x, y = x] = radius.split(" ");
    return [lengthOf(x, w, zoom), lengthOf(y, h, zoom)];
  });
  // CSS makes all of them smaller alike when two don't fit on one side.
  const [[a, d], [b, e], [c, f], [g, i]] = arcs;
  const share = Math.min(1, w / (a + b), w / (c + g), h / (d + i), h / (e + f));
  return arcs.map((arc) => arc.map((length) => length * share));
}

/** How round the padding box is at each corner as drawn, where it cuts what is inside: as the box, less the border. In page px. */
export function cutCorners(node) {
  const [top, right, bottom, left] = bordersOf(node).map(({ width }) => width * node.zoom);
  const rims = [Math.max(top, left), Math.max(top, right), Math.max(bottom, right), Math.max(bottom, left)];
  return radiiOf(node).map((radius, k) => Math.max(0, radius - rims[k]));
}

/** Whether what is in it is cut at its box. */
export const cuts = ({ style }) => [style["overflow-x"], style["overflow-y"]].some((value) => value !== "visible");

/** What makes an element hold its absolute children, when it isn't `none` or is in its will-change; the first two on an inline one too. */
const HOLDS = ["filter", "backdrop-filter", "transform", "translate", "rotate", "scale", "perspective"];
/**
 * Whether what is `position: absolute` in an element is placed in it, so that it cuts and scrolls that. All of it checked
 * in Chrome.
 */
export function holdsAbsolute({ style, tag, animated }) {
  const isLine = style.display === "inline" && !["img", "svg", "canvas"].includes(tag);
  const will = style["will-change"].split(", ");
  return style.position !== "static" || will.includes("position") ||
    HOLDS.slice(0, isLine ? 2 : HOLDS.length).some((prop) => style[prop] !== "none" || will.includes(prop) || animated.includes(prop)) ||
    (!isLine && (style["transform-style"] === "preserve-3d" || /layout|paint|strict|content/.test(style.contain) || will.some((prop) => ["transform-style", "contain"].includes(prop))));
}

/** The part of a box that is in another, or null. */
export function common([x, y, w, h], [ox, oy, ow, oh]) {
  const [left, top] = [Math.max(x, ox), Math.max(y, oy)];
  const [width, height] = [Math.min(x + w, ox + ow) - left, Math.min(y + h, oy + oh) - top];
  return width > 0 && height > 0 ? [left, top, width, height] : null;
}

/** Whether a point is in a box with round corners. */
export const isInRound = ([px, py], [x, y, w, h], radius) => {
  if (px < x || py < y || px > x + w || py > y + h) return false;
  const [dx, dy] = [Math.max(x + radius - px, px - x - w + radius), Math.max(y + radius - py, py - y - h + radius)];
  return dx <= 0 || dy <= 0 || Math.hypot(dx, dy) <= radius;
};
/** Points all over a box, a px apart, or 65 a side: one at a time, as the first few often decide. */
export function* pointsIn([x, y, w, h]) {
  const [across, down] = [w, h].map((size) => Math.min(64, Math.max(1, Math.ceil(size))));
  for (let k = 0; k <= across; k += 1) for (let j = 0; j <= down; j += 1) yield [x + (w * k) / across, y + (h * j) / down];
}

/**
 * Whether what is in an element is drawn where the round corners of its padding box cut: past the arc, by over half a px.
 * @param {number[]} inside its padding box
 * @param {{ box: number[], radius: number, turns: { about: number[], degrees: number }[] }[]} shapes what is drawn in it
 */
export function reachesCorner(node, [x, y, w, h], shapes) {
  return cutCorners(node).some((radius, k) => {
    if (radius === 0) return false;
    const [right, low] = [k === 1 || k === 2, k > 1];
    const square = [right ? x + w - radius : x, low ? y + h - radius : y, radius, radius];
    const [cx, cy] = [right ? x + w - radius : x + radius, low ? y + h - radius : y + radius];
    const past = [...pointsIn(square)].filter(([px, py]) => Math.hypot(px - cx, py - cy) > radius + 0.5);
    return shapes.some(({ box, radius: round, turns }) => past.some((point) => {
      const [px, py] = turns.reduceRight((at, { about, degrees }) => (degrees === 0 ? at : turned([...at, 0, 0], about, -degrees)), point);
      return isInRound([px, py], box, round);
    }));
  });
}
