import { common, cornerOf, cuts, isInRound, pointsIn, px } from "./clip.mjs";
import { drawnBox, moved, turned } from "./fit.mjs";
import { familiesOf, nameOf } from "./fonts.mjs";
import { drawOrder } from "./order.mjs";
import { artReason, boxGradient, drawsBox, dropsOf, isOnePicture, letterBoxes, parseColor, rimOf, throwsAll } from "./styles.mjs";

/**
 * Which parts a drop-shadow falls from, and on which. CSS draws the shadow of a filter once, behind all that is in the
 * element; Roblox draws one a part. Pure. styles.mjs and this file use each other, only once both are loaded.
 *
 * @typedef {import("./read.mjs").Node} Node
 */

/** Whether one element is drawn over another in the GUI: siblings by their order, and what is in an element over its text. */
function isOver(one, other, nodes) {
  const pathOf = (node) => {
    const path = [];
    for (let at = node; at; at = nodes[at.parent]) path.unshift(at);
    return path;
  };
  const [mine, theirs] = [pathOf(one), pathOf(other)];
  let k = 0;
  while (mine[k] && mine[k] === theirs[k]) k += 1;
  const [[z, i], [y, j]] = [mine[k], theirs[k]].map((node) => (node ? [drawOrder(node, nodes), node.i] : [1, -1]));
  return z === y ? i > j : z > y;
}

/** The element and what it is in, up to `top`. */
function upTo(node, top, nodes) {
  const path = [];
  for (let at = node; at.i !== top.i; at = nodes[at.parent]) path.push(at);
  return path;
}

/**
 * What throws the shadow of the filter on `top`: the element's box, or its letters. `boxes` as they are in `top`, with
 * their corners' `radius`. `solid`: no part of them is clear, for letters the letters themselves.
 */
function throwerOf(node, isBox, top, nodes) {
  const path = upTo(node, top, nodes);
  const { style, zoom } = node;
  const outline = parseColor(style["-webkit-text-stroke-color"])?.alpha > 0 ? (px(style["-webkit-text-stroke-width"]) * zoom) / 2 : 0;
  const boxes = (isBox ? [moved(node.box, 0, 0, rimOf(node))] : letterBoxes(node).map((box) => moved(box, 0, 0, outline)))
    .map((box) => path.reduce((at, one) => (one.rotation === 0 ? at : turned(at, drawnBox(one, nodes), one.rotation)), box));
  const upright = path.every(({ rotation }) => rotation === 0);
  const whole = upright && !node.skewed && path.every((at) => Number(at.style.opacity) === 1 && at.style["mix-blend-mode"] === "normal" && dropsOf(at) !== null &&
    ["clip-path", "mask-image", "-webkit-mask-image"].every((prop) => at.style[prop] === "none") && (at === node || !cuts(at)));
  const isFull = (value) => parseColor(value)?.alpha === 1;
  const inLetters = style["background-clip"] === "text" ? [...style["background-image"].matchAll(/rgba?\([^)]*\)/g)].map(([color]) => color) : [];
  const filled = isBox
    ? !["svg", "canvas", "img"].includes(node.tag) && style["background-clip"] === "border-box" && (isFull(style["background-color"]) || boxGradient(node)?.stops.every(([, { alpha }]) => alpha === 1))
    : isFull(style["-webkit-text-fill-color"]) || (inLetters.length > 0 && inLetters.every(isFull));
  const radius = isBox ? cornerOf(node) : 0;
  return { node, isBox, boxes, radius: upright ? radius ?? 0 : 0, solid: Boolean(whole && filled && radius !== null), outline };
}

/** How far a drop-shadow's blur is seen, times its number: past that it is under 7 % as dark. */
const REACH = 1.5;

/** Fonts whose one weight is as thick as others' 900. */
const THICK = ["Fredoka One", "Luckiest Guy", "Bangers"];
/** How thick the stems of a text's letters are, as a share of their size. */
function stemOf({ style }) {
  const weight = THICK.includes(nameOf(familiesOf(style["font-family"])[0])) ? 900 : Number(style["font-weight"]);
  return weight < 600 ? 1 / 14 : weight < 900 ? 1 / 9 : 1 / 6;
}

/** Whether `under` and the shadow it throws hide all of the shadow that `over` throws, but what `over` itself hides. */
function hides(under, over, { x, y, blur }) {
  if (!under.solid) return false;
  const reach = REACH * blur;
  if (under.isBox) {
    // A px either way doesn't show.
    const isIn = (point, { boxes: [box], radius }, dx, dy, room) => isInRound(point, moved(box, dx, dy, room), radius === 0 ? 0 : radius + room);
    return over.boxes.every((box) => {
      const shadow = moved(box, x, y, reach);
      for (const point of pointsIn(shadow)) {
        const isHidden = !isInRound(point, shadow, over.radius === 0 ? 0 : over.radius + reach) || isIn(point, under, 0, 0, 1) ||
          isIn(point, under, x, y, reach + 1) || (over.isBox && over.solid && isIn(point, over, 0, 0, 1));
        if (!isHidden) return false;
      }
      return true;
    });
  }
  // Letters hide those of a copy of them: its shadow is between them and their own shadow, with no gap in a thick stem.
  const looks = ({ node }) => JSON.stringify([node.rows.map((row) => row.text), px(node.style["font-size"]) * node.zoom, ...["font-family", "font-weight", "font-style"].map((prop) => node.style[prop])]);
  if (over.isBox || !over.boxes.length || looks(under) !== looks(over) || under.outline < over.outline || over.node.rotation !== 0) return false;
  const [[dx, dy], ...others] = under.node.rows.map(({ box }, k) => [box[0] - over.node.rows[k].box[0], box[1] - over.node.rows[k].box[1]]);
  const length = Math.hypot(x, y);
  const along = length === 0 ? 0 : Math.min(1, Math.max(0, ((x - dx) * x + (y - dy) * y) / length ** 2));
  return others.every(([ex, ey]) => Math.hypot(ex - dx, ey - dy) <= 0.5) && Math.hypot(dx + along * x - x, dy + along * y - y) <= 1 &&
    length <= px(under.node.style["font-size"]) * under.node.zoom * stemOf(under.node) + 2 * under.outline;
}

/** Whether the shadow that `over` throws touches `under` where `over` itself doesn't hide it. */
const fallsOn = (under, over, { x, y, blur }) => over.boxes.some((box) => under.boxes.some(([ux, uy, uw, uh]) => {
  const [sx, sy, sw, sh] = moved(box, x, y, REACH * blur);
  const [left, top, right, bottom] = [Math.max(sx, ux), Math.max(sy, uy), Math.min(sx + sw, ux + uw), Math.min(sy + sh, uy + uh)];
  if (right - left <= 0.5 || bottom - top <= 0.5) return false;
  return !(over.isBox && over.solid && [[left, top], [right, top], [left, bottom], [right, bottom]].every((point) => isInRound(point, box, over.radius)));
}));

/**
 * The elements that cut what throws a shadow, and out of which that shadow falls: CSS puts the filter's shadow around what
 * is left of it, and Roblox cuts the shadow too.
 */
const cuttersOf = ({ node, boxes }, { top, x, y, blur }, nodes) => [...upTo(node, top, nodes).slice(1), ...(node.i === top.i ? [] : [top])].filter((cutter) => {
  if (!cuts(cutter)) return false;
  const edge = upTo(cutter, top, nodes).reduce((at, one) => turned(at, drawnBox(one, nodes), one.rotation), cutter.box);
  return boxes.some((box) => {
    const left = common(box, edge);
    if (!left) return false;
    const shadow = moved(left, x, y, REACH * blur);
    const within = common(shadow, edge);
    return !within || shadow[2] - within[2] > 0.5 || shadow[3] - within[3] > 0.5;
  });
});

/**
 * The drop-shadows that fall from each element, by its index, for its own filter and those of what it is in: from the box
 * of the first that draws one, else from its text. CSS draws the shadow of a filter behind all that throws it; Roblox
 * draws each part's behind that part, over the parts before it. One that those hide is left out, and another has the
 * elements it falls on in `onto`. `cutters` has the elements that cut such a shadow off. `asOne` has the elements whose
 * filter one picture of all in them can have.
 */
export function dropsOn(nodes) {
  const asOne = new Set();
  /** What an element passes on to its children, each with its `source`: as it is on the filter's element `top`, and what throws it. */
  const passed = new Map();
  const falling = new Map();
  const reason = (node, falls, one) => artReason(node, boxGradient(node), falls, one);
  for (const node of nodes) {
    if (node.mock) continue;
    const own = (dropsOf(node) ?? []).map((drop) => ({ ...drop, source: { ...drop, top: node, thrown: [] } }));
    if (own.length > 0 && !drawsBox(node)) {
      const inside = nodes.filter((kid) => {
        for (let at = nodes[kid.parent]; at; at = nodes[at.parent]) if (at.i === node.i) return true;
        return false;
      });
      const drawn = inside.filter((kid) => kid.shown && !kid.mock && drawsBox(kid));
      if (drawn.length > 0 && drawn.every((kid) => reason(kid, [], false) !== null) && isOnePicture(node, inside)) asOne.add(node.i);
    }
    // A shadow falls as the page has it, whatever the tilt of what throws it.
    const angle = (-node.rotation * Math.PI) / 180;
    const falls = (passed.get(node.parent) ?? []).map((drop) => ({ ...drop, x: drop.x * Math.cos(angle) - drop.y * Math.sin(angle), y: drop.x * Math.sin(angle) + drop.y * Math.cos(angle) }));
    const isBox = throwsAll(node, reason(node, falls, asOne.has(node.i)));
    const all = isBox ? falls : [...own, ...falls];
    passed.set(node.i, isBox ? [] : all);
    if (!isBox && node.text === null) continue;
    falling.set(node.i, all.map((drop) => ({ drop, by: throwerOf(node, isBox, drop.source.top, nodes) })));
    if (node.shown) for (const { drop, by } of falling.get(node.i)) drop.source.thrown.push(by);
  }

  const drops = new Map();
  const cutters = new Set();
  for (const [i, all] of falling) {
    const kept = all.flatMap(({ drop, by }) => {
      const under = drop.source.thrown.filter(({ node }) => node.i !== i && isOver(by.node, node, nodes));
      if (under.some((one) => hides(one, by, drop.source))) return [];
      return [{ drop: { ...drop, onto: under.filter((one) => fallsOn(one, by, drop.source)).map(({ node }) => node.i) }, by }];
    });
    drops.set(i, kept.map(({ drop }) => drop));
    if (nodes[i].shown) for (const { drop, by } of kept) for (const cutter of cuttersOf(by, drop.source, nodes)) cutters.add(cutter.i);
  }
  return { drops, cutters, asOne };
}
