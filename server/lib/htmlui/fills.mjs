import { insideOf } from "./clip.mjs";
import { drawnBox } from "./fit.mjs";

/**
 * The fills of bars, which a script sizes: data-live elements with a background and no text. Pure.
 *
 * @typedef {import("./read.mjs").Node} Node
 */

/**
 * Where a fill that a script sizes starts, as its AnchorPoint: at the nearer end of its track along the way it is
 * shorter than that, at the left or the bottom when it is full. The track is what is inside its border, as in CSS.
 * null for any other element.
 * @param {Node} node @param {Node[]} nodes
 * @returns {[number, number] | null}
 */
export function startOf(node, nodes) {
  const { style } = node;
  const isFill = node.live && node.text === null && node.parent !== -1 && !["svg", "img", "canvas"].includes(node.tag) &&
    (style["background-image"] !== "none" || !/^rgba\(.*, 0\)$/.test(style["background-color"]));
  if (!isFill) return null;
  const [x, y, w, h] = drawnBox(node, nodes);
  const track = nodes[node.parent];
  const [X, Y, W, H] = insideOf(track, drawnBox(track, nodes));
  const gaps = [[x - X, X + W - x - w], [y - Y, Y + H - y - h]];
  const [free, uneven] = [gaps.map(([a, b]) => a + b), gaps.map(([a, b]) => Math.abs(a - b))];
  // It doesn't grow the way it is full. In a track that is no bar by its shape, nor the way it has the same small gap at
  // both ends while the other way has more room at one.
  const isBar = Math.max(W, H) >= 2 * Math.min(W, H);
  const [fillsX, fillsY] = [0, 1].map((k) => free[k] <= 1 || (!isBar && uneven[k] <= 0.5 && uneven[1 - k] > free[k]));
  const upright = fillsX === fillsY ? H > W : fillsX;
  const [near, far] = gaps[Number(upright)];
  const start = Math.abs(near - far) <= 0.5 ? Number(upright) : Number(near > far);
  return upright ? [0.5, start] : [start, 0.5];
}

/** The free room of a box in its track, left and right, then above and below; half a px is none. */
const gapsIn = (own, track) => [0, 1].map((k) => [own[k] - track[k], track[k] + track[k + 2] - own[k] - own[k + 2]].map((gap) => (gap > 0.5 ? gap : 0)));

/**
 * Whether a script sizes a live element, as far as the page shows it: a guess, only for what is said of it. A lamp, a
 * knob and the marks in a row are live too, and keep their size.
 * @param {Node} node @param {Node[]} nodes
 */
export function isSized(node, nodes) {
  const start = startOf(node, nodes);
  if (!start) return false;
  const track = nodes[node.parent];
  const hole = insideOf(track, drawnBox(track, nodes));
  const own = drawnBox(node, nodes);
  const [along, side] = start[0] === 0.5 ? [1, 0] : [0, 1];
  const isSquare = ([, , w, h]) => Math.abs(w - h) <= 1;
  const isLamp = (box) => isSquare(box) && !isSquare(hole);
  if (isLamp(own)) return false;
  // Fills that start at one end lie over each other, as health and what was just lost of it. Marks stand in a row.
  const isApart = (a, b, k) => a[k] + a[k + 2] - b[k] <= 0.5 || b[k] + b[k + 2] - a[k] <= 0.5;
  const row = nodes.filter((kid) => kid.parent === node.parent && startOf(kid, nodes)).map((kid) => ({ from: startOf(kid, nodes).join(), box: drawnBox(kid, nodes) }))
    .filter(({ box }) => !isLamp(box) && !isApart(box, own, side));
  if (row.some((one, n) => row.slice(n + 1).some((other) => one.from === other.from && isApart(one.box, other.box, along)))) return false;
  const gaps = gapsIn(own, hole);
  const isEven = gaps[side].every((gap) => Math.abs(gap - gaps[along][start[along]]) <= 0.5);
  const isThick = hole[along + 2] >= 2 * hole[side + 2] && own[side + 2] >= hole[side + 2] / 2;
  const isLine = own[along + 2] >= 2 * own[side + 2] && !nodes.some((kid) => kid.parent === node.i && kid.pseudoOf === null);
  return isEven || isThick || isLine;
}

/**
 * How long a fill is when it is full. Nothing on the page says where it ends then: it is as far from there as at the side
 * that it is nearest to.
 * @param {number[]} own its box @param {number[]} track the box it is in @param {[number, number]} start as startOf has it
 */
export function fullIn(own, track, start) {
  const k = Number(start[0] === 0.5);
  const gaps = gapsIn(own, track);
  return track[k + 2] - gaps[k][start[k]] - Math.min(...gaps.flat());
}

/**
 * The fill that an element gets longer and shorter with: itself, or the one it is in and reaches both ends of.
 * @param {Node} node @param {Node[]} nodes
 * @returns {{ start: [number, number], room: number, share: number } | null} `start`: where the fill does. `room`: how
 *   many page px longer it is when it is full. `share`: how many times as long
 */
export function growsWith(node, nodes) {
  const box = drawnBox(node, nodes);
  for (let at = node; at; at = nodes[at.parent]) {
    const start = startOf(at, nodes);
    if (!start) continue;
    const k = start[0] === 0.5 ? 1 : 0;
    const own = drawnBox(at, nodes);
    const hole = insideOf(at, own);
    if (at !== node && (box[k] > hole[k] + 0.5 || box[k] + box[k + 2] < hole[k] + hole[k + 2] - 0.5)) return null;
    const track = nodes[at.parent];
    const long = Math.max(own[k + 2], insideOf(track, drawnBox(track, nodes))[k + 2]);
    return { start, room: long - own[k + 2], share: long / own[k + 2] };
  }
  return null;
}
