/**
 * Two measured boxes, one on the phone page and one on the desktop page, as one Size and Position that pass through
 * both. Between and past the two pages every axis is a straight line: scale * parent + offset. Pure.
 *
 * @typedef {import("./read.mjs").Box} Box
 * @typedef {{ box: Box, parent: [number, number] }} Placed a box relative to its parent, and the parent's size
 * @typedef {{ Size: [number, number, number, number], Position: [number, number, number, number],
 *   AnchorPoint: [number, number], aspect: number | null, min: [number, number] | null,
 *   max: [number, number] | null, block: boolean }} Fit
 *   Size and Position are [x scale, x offset, y scale, y offset]. `min` and `max`: its smallest and largest size.
 *   `block`: it keeps its shape on both pages, so what is inside can be a Scale of it.
 */

const round = (n, digits) => Math.round(n * 10 ** digits) / 10 ** digits + 0;

/** Two shapes within this share of each other are the same. */
export const SAME_SHAPE = 0.03;
/** The phone page's own screen, its .safe box. */
export const PHONE_PAGE = [750, 369];
/** A block's smallest size, as a share of its phone size: the 640 px phone against the page's 750. */
export const SMALLEST = 640 / PHONE_PAGE[0];
/** The largest one of a block that only the phone page places, as a share of its phone size. */
export const LARGEST = 1.6;

/** How far off a length may be on the desktop page. */
const NEAR = 0.5;
/** From how many px on that a length changes for each px of its parent it doesn't go with that. */
const STEEP = 2;
/** From how many on no line is drawn: a Scale's 6 digits build a parent up to 0.0004 px off, and more times that shows. */
const STEEPEST = 100;

/** How far a length that is a share of its parent is off on the desktop page. */
const offAsShare = (p, d, P, D) => (p / P) * D - d;

/**
 * Whether a length changes between two parents of the same size, or as good as: these may differ only by the rounding that
 * they are built with, and a line through both could give the desktop page's length on the phone too.
 */
export const isTooSteep = (p, d, P, D) => Math.abs(d - p) > STEEPEST * Math.abs(D - P);

/**
 * The scale and offset of a length that is `p` in a parent of `P` and `d` in one of `D`. An offset is whole px, so it is
 * `p` exactly and `d` within a pixel: the nearest to it, or with `isLeast` the nearest that is no smaller. No offset where
 * that is `near`: what is as large as its parent stays that. None either where the line is too steep: it is the phone page's share.
 */
export function line(p, d, P, D, isLeast = false, near = NEAR) {
  const exact = p - ((d - p) / (D - P)) * P;
  const off = offAsShare(p, d, P, D);
  const isShare = isTooSteep(p, d, P, D) || (off <= near && off >= (isLeast ? -1e-6 : -near));
  const offset = isShare ? 0 : !isLeast ? Math.round(exact) : D > P ? Math.floor(exact + 1e-6) : Math.ceil(exact - 1e-6);
  return [round((p - offset) / P, 6), offset + 0];
}

/** How many px a length changes for each px of its parent. */
const slopeOf = (p, d, P, D) => (Math.abs(offAsShare(p, d, P, D)) <= NEAR ? 0 : Math.abs((d - p) / (D - P)));

/** The side a block is pinned to: the near one while its centre is in the first or last 40 %, else the middle. */
const anchorOf = (start, size, parent) => {
  const centre = (start + size / 2) / parent;
  return centre <= 0.4 ? 0 : centre >= 0.6 ? 1 : 0.5;
};

/**
 * @param {Placed} phone @param {Placed} desktop
 * @param {[number, number] | null} anchor of a fill that a script sizes: where it starts. Nothing holds it to a shape.
 * @returns {Fit}
 */
export function fitBlock(phone, desktop, anchor = null) {
  const [px, py, pw, ph] = phone.box;
  const [dx, dy, dw, dh] = desktop.box;
  if (anchor !== null || Math.abs(pw / ph / (dw / dh) - 1) > SAME_SHAPE) return fitLines(phone, desktop, anchor);
  const [P, Q] = phone.parent;
  const [R, S] = desktop.parent;
  const [ax, ay] = [anchorOf(px, pw, P), anchorOf(py, ph, Q)];
  // The aspect ratio makes one side from the other, so a part of a px on the shorter one is many on the longer. The longer
  // one says how large it is there, and the shorter one is never too small for that.
  const isWide = pw >= ph;
  const [w, h] = isWide ? [dw, (dw * ph) / pw] : [(dh * pw) / ph, dh];
  // In an element that has about the same width on both pages, or height, a line through both is so steep that any other
  // size of it gives a wrong one. That side is the larger of its two shares instead. This is right on one page and too large
  // on the other, where the line of the other side decides: exact there, and never too small here.
  const sides = [[pw, w, P, R], [ph, h, Q, S]];
  const [across, down] = sides.map((side) => slopeOf(...side));
  const flat = Math.max(across, down) <= STEEP ? null : Number(down > across);
  const lineOf = (k) => {
    const [p, d, from, to] = sides[k];
    if (flat === null) return line(p, d, from, to, isWide === (k === 1));
    const [here, there] = [sides[flat][0] / sides[flat][2], sides[flat][1] / sides[flat][3]];
    if (k === flat) return [round(Math.max(here, there), 6), 0];
    return here < there || isTooSteep(p, d, from, to) ? line(p, d, from, to, true) : line(d, p, to, from, true);
  };
  const size = {
    Size: [...lineOf(0), ...lineOf(1)], Position: [0, 0, 0, 0], AnchorPoint: [ax, ay],
    aspect: round(pw / ph, 6), min: [round(pw * SMALLEST, 1), round(ph * SMALLEST, 1)], max: null, block: true,
  };
  // Its place there is for the size that the whole offsets give it.
  const [, , bw, bh] = predict(size, desktop.parent);
  return { ...size, Position: [...line(px + ax * pw, dx + ax * (dw - w + bw), P, R), ...line(py + ay * ph, dy + ay * (dh - h + bh), Q, S)] };
}

/**
 * The smallest size of a part that has one line for each side. A line can go down to a stub or to nothing: in a smaller parent
 * when its offset is below 0 (the part is much larger on the desktop page), in a larger one when its Scale is (its parent or the
 * part is smaller there). Such a side stops at a block's smallest size, or at the desktop page's own if that is smaller. 0 for
 * a side whose line goes down no faster than its parent, or by less than half a px.
 */
function leastOf(Size, small, large) {
  const least = [0, 1].map((k) => {
    const [scale, offset] = Size.slice(2 * k, 2 * k + 2);
    const goesDown = Math.min(scale, offset) < 0 && Math.abs(offset) * (1 - SMALLEST) > NEAR;
    return goesDown ? round(Math.min(small[k] * SMALLEST, large[k]), 1) : 0;
  });
  return least.some((side) => side > 0) ? least : null;
}

/** The same for a part that nothing holds to its shape: each side has the size of both pages. A fill gets as short as its script says. @returns {Fit} */
export function fitLines(phone, desktop, anchor = null) {
  const [px, py, pw, ph] = phone.box;
  const [dx, dy, dw, dh] = desktop.box;
  const [P, Q] = phone.parent;
  const [R, S] = desktop.parent;
  const AnchorPoint = anchor ?? [anchorOf(px, pw, P), anchorOf(py, ph, Q)];
  const [ax, ay] = AnchorPoint;
  const Size = [...line(pw, dw, P, R), ...line(ph, dh, Q, S)];
  return {
    Size,
    Position: [...line(px + ax * pw, dx + ax * dw, P, R), ...line(py + ay * ph, dy + ay * dh, Q, S)],
    AnchorPoint, aspect: null, min: anchor ? null : leastOf(Size, [pw, ph], [dw, dh]), max: null, block: false,
  };
}

/** A box inside a block: Scale only, around its centre or from its `anchor`. A tilt turns it around its centre anyway. @returns {Fit} */
export function fitInside([x, y, w, h], [px, py, pw, ph], anchor = [0.5, 0.5]) {
  return {
    Size: [round(w / pw, 6), 0, round(h / ph, 6), 0],
    Position: [round((x + anchor[0] * w - px) / pw, 6), 0, round((y + anchor[1] * h - py) / ph, 6), 0],
    AnchorPoint: anchor, aspect: null, min: null, max: null, block: false,
  };
}

/**
 * A block that only the phone page places: it keeps its shape, grows by the smaller of its parent's two axes, up to
 * LARGEST, and stays at the side it is near.
 * @param {Box} box @param {[number, number]} screen its parent's size: the screen, or what is as large as that
 * @param {[number, number]} anchor
 * @returns {Fit}
 */
export function fitPhone(box, screen, anchor = [anchorOf(box[0], box[2], screen[0]), anchorOf(box[1], box[3], screen[1])]) {
  const [, , w, h] = box;
  const [min, max] = [SMALLEST, LARGEST].map((share) => [round(w * share, 1), round(h * share, 1)]);
  return { ...fitInside(box, [0, 0, ...screen], anchor), aspect: round(w / h, 6), min, max, block: true };
}

/** Where Studio draws it in a parent of `w` x `h`: the smallest and largest size first, then the shape fitted inside. @returns {Box} */
export function predict({ Size, Position, AnchorPoint, aspect, min, max }, [w, h]) {
  let width = Math.min(Math.max(Size[0] * w + Size[1], min?.[0] ?? 0), max?.[0] ?? Infinity);
  let height = Math.min(Math.max(Size[2] * h + Size[3], min?.[1] ?? 0), max?.[1] ?? Infinity);
  if (aspect !== null) {
    if (width / height > aspect) width = height * aspect;
    else height = width / aspect;
  }
  return [Position[0] * w + Position[1] - AnchorPoint[0] * width, Position[2] * h + Position[3] - AnchorPoint[1] * height, width, height];
}

/** The box that a fit gives in a parent, where the page has that. @param {Fit} fit @param {Box} parent @returns {Box} */
export function builtIn(fit, [X, Y, W, H]) {
  const [x, y, w, h] = predict(fit, [W, H]);
  return [X + x, Y + y, w, h];
}

/**
 * The box an element covers: its own, or, when that has no area, the one around its text and what it holds that shows,
 * or, when nothing does, around what it holds. A data-gui in it is no part of it.
 * @param {import("./read.mjs").Node} node
 * @param {import("./read.mjs").Node[]} nodes
 * @returns {Box}
 */
export function drawnBox(node, nodes) {
  if (node.box[2] > 0 && node.box[3] > 0) return node.box;
  const kids = nodes.filter((kid) => kid.parent === node.i && !kid.mock && !kid.gui);
  const boxesOf = (some) => some.map((kid) => drawnBox(kid, nodes)).filter(([, , w, h]) => w > 0 && h > 0);
  const shown = [...boxesOf(kids.filter((kid) => kid.shown)), ...(node.textBox ? [node.textBox] : [])];
  const boxes = shown.length > 0 ? shown : boxesOf(kids);
  return boxes.length === 0 ? node.box : around(boxes);
}

/** A box moved, with room on every side. @returns {Box} */
export const moved = ([x, y, w, h], dx, dy, across = 0, down = across) => [x + dx - across, y + dy - down, w + 2 * across, h + 2 * down];

/** A box as it covers the page when it is turned around the middle of `about`. @returns {Box} */
export function turned([x, y, w, h], [ax, ay, aw, ah], degrees) {
  const angle = (degrees * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [cx, cy] = [ax + aw / 2, ay + ah / 2];
  return around([[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map(([px, py]) => [cx + (px - cx) * cos - (py - cy) * sin, cy + (px - cx) * sin + (py - cy) * cos, 0, 0]));
}

/** The box around some boxes. @param {Box[]} boxes @returns {Box} */
export function around(boxes) {
  const left = Math.min(...boxes.map(([x]) => x));
  const top = Math.min(...boxes.map(([, y]) => y));
  return [left, top, Math.max(...boxes.map(([x, , w]) => x + w)) - left, Math.max(...boxes.map(([, y, , h]) => y + h)) - top];
}
