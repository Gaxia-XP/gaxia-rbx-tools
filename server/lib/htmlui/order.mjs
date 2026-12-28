/**
 * What is drawn over what: CSS's painting order, and the ZIndex that gives siblings the same one in Roblox. There a part
 * is drawn whole, with all that is in it, before or after its sibling; CSS lifts a positioned element out of a parent
 * that is no stacking context, so a card's badge can lie over the next card while the card itself lies under it. Pure.
 *
 * @typedef {import("./read.mjs").Node} Node
 * @typedef {import("./read.mjs").Box} Box
 * @typedef {{ i: number, letters?: boolean, solid: Box[], all: Box[] }} Drawn what one element draws: its box, or its
 *   `letters`; `all` with the shadows and outer strokes
 * @typedef {{ over: number, letters?: boolean, under: number, shade: boolean }} Wrong two elements that lie the other way
 *   round than on the page. `letters`: those of `over` alone. `shade`: only where a shadow or an outer stroke of theirs is.
 */

/** Whether an element can have a z-index: it is positioned, or in a flex or grid box. */
const takesZ = ({ parent, style }, nodes) => style.position !== "static" || (parent !== -1 && /flex|grid/.test(nodes[parent].style.display));
/** The z-index that CSS uses, null for none. */
export const cssZ = (node, nodes) => (!takesZ(node, nodes) || node.style["z-index"] === "auto" ? null : Number(node.style["z-index"]));

/** Properties that make a stacking context when they aren't `none`: these on every element, those not on an inline one. */
const LOOKS = ["filter", "backdrop-filter", "clip-path", "mask-image"];
const BOX_LOOKS = ["transform", "translate", "rotate", "scale", "perspective"];
/** What does so in a will-change. */
const WILL = ["opacity", "filter", "backdrop-filter"];
const BOX_WILL = [...BOX_LOOKS, "clip-path", "mask-image", "mask", "mix-blend-mode", "transform-style", "isolation", "contain", "position"];

/** What does so while an animation of it is in effect, on an inline one too, whatever it ends at. Not all that will-change has. */
const MOVES = ["opacity", "transform", "translate", "rotate", "scale", "filter", "backdrop-filter", "clip-path"];

/** Whether an element is a stacking context: what is in it is painted as one with it. All of it checked in Chrome. */
export function isContext(node, nodes) {
  const { style, tag } = node;
  const isLine = style.display === "inline" && !["img", "svg", "canvas"].includes(tag);
  const will = style["will-change"].split(", ");
  return cssZ(node, nodes) !== null || /fixed|sticky/.test(style.position) || Number(style.opacity) < 1 || style["mix-blend-mode"] !== "normal" ||
    style.isolation === "isolate" || LOOKS.some((prop) => style[prop] !== "none") || will.some((prop) => WILL.includes(prop)) ||
    node.animated.some((prop) => MOVES.includes(prop)) ||
    (will.includes("z-index") && takesZ(node, nodes)) ||
    (!isLine && (BOX_LOOKS.some((prop) => style[prop] !== "none") || style["transform-style"] === "preserve-3d" ||
      /layout|paint|strict|content/.test(style.contain) || will.some((prop) => BOX_WILL.includes(prop))));
}
/** Whether it is painted after what isn't positioned beside it. */
const isLifted = (node, nodes) => node.style.position !== "static" || isContext(node, nodes);

/**
 * An element's ZIndex among its siblings, by itself. CSS paints a z-index below 0 first, then what isn't positioned (1, as
 * a label), then what is, by z-index. A stacking context counts as positioned.
 */
export function drawOrder(node, nodes) {
  const z = cssZ(node, nodes);
  if (z !== null) return z < 0 ? z + 1 : z + 2;
  return isLifted(node, nodes) ? 2 : 1;
}

/** What the paintOrder has an element's letters under. */
export const lettersOf = (i) => `${i}/Text`;
/**
 * When CSS paints each element, by its index, and its letters: a higher number is on top. The letters come with what is
 * in a line, after the blocks around them. A float counts as a block.
 * @param {Node[]} nodes
 * @returns {Map<number | string, number>}
 */
export function paintOrder(nodes) {
  const kids = new Map(nodes.map((node) => [node.parent, []]));
  for (const node of nodes) kids.get(node.parent).push(node);
  const newFlow = () => ({ blocks: [], lines: [] });
  /**
   * Sorts what is in an element: painted with it, its blocks first and then what is in a line or in a flex or grid box,
   * each of those as one; or lifted to the stacking context it is in.
   */
  const sort = (i, flow, lifted) => {
    const inside = kids.get(i) ?? [];
    const hasText = i !== -1 && nodes[i].text !== null;
    if (hasText && inside[0]?.pseudoOf !== "before") flow.lines.push({ textOf: i });
    for (const node of inside) {
      const own = newFlow();
      if (isLifted(node, nodes)) {
        if (!isContext(node, nodes)) sort(node.i, own, lifted);
        lifted.push({ node, z: cssZ(node, nodes) ?? 0, own });
      } else if (node.style.display.startsWith("inline") || /flex|grid/.test(nodes[node.parent]?.style.display)) {
        flow.lines.push({ node, own });
        sort(node.i, own, lifted);
      } else {
        flow.blocks.push(node);
        sort(node.i, flow, lifted);
      }
      if (hasText && node === inside[0] && node.pseudoOf === "before") flow.lines.push({ textOf: i });
    }
  };
  const order = new Map();
  const paint = (node) => order.set(node.i, order.size);
  const paintFlow = ({ blocks, lines }) => {
    blocks.forEach(paint);
    for (const { textOf, node, own } of lines) {
      if (node) {
        paint(node);
        paintFlow(own);
      } else order.set(lettersOf(textOf), order.size);
    }
  };
  (function context(i) {
    const [flow, lifted] = [newFlow(), []];
    sort(i, flow, lifted);
    lifted.sort((a, b) => a.z - b.z || a.node.i - b.node.i);
    const lift = ({ node, own }) => {
      paint(node);
      if (isContext(node, nodes)) context(node.i);
      else paintFlow(own);
    };
    lifted.filter(({ z }) => z < 0).forEach(lift);
    paintFlow(flow);
    lifted.filter(({ z }) => z >= 0).forEach(lift);
  })(-1);
  return order;
}

const overlap = ([x, y, w, h], [ox, oy, ow, oh]) => Math.min(x + w, ox + ow) - Math.max(x, ox) > 0.5 && Math.min(y + h, oy + oh) - Math.max(y, oy) > 0.5;
/** The parts of `below` that the page has over a part of `above` that they meet, in their boxes or in `all`: each with the first. */
const wrongIn = (below, above, which, paint) => {
  const at = ({ i, letters }) => paint.get(letters ? lettersOf(i) : i);
  return below.flatMap((one) => {
    const other = above.find((its) => at(one) > at(its) && one[which].some((box) => its[which].some((there) => overlap(box, there))));
    return other ? [{ over: one.i, ...(one.letters && { letters: true }), under: other.i, shade: which === "all" }] : [];
  });
};
/** What is the other way round than on the page when all of `above` is drawn over all of `below`. @returns {Wrong[]} */
export function wrongWay(below, above, paint) {
  const wrong = [...wrongIn(below, above, "solid", paint), ...wrongIn(below, above, "all", paint)];
  return wrong.filter(({ over }, k) => wrong.findIndex((one) => one.over === over) === k);
}

/**
 * The ZIndex of siblings: each its own `z`, and more where what is in one is over a later one. Two that can't be right
 * either way keep their own order. A shadow gives way to a box.
 * @param {{ z: number, parts: Drawn[] }[]} siblings in the order they are built in
 * @param {Map<number, number>} paint
 * @returns {{ z: number[], order: number[] }} `order`: the siblings from the lowest up
 */
export function sortSiblings(siblings, paint) {
  const own = siblings.map((_, k) => k).sort((a, b) => siblings[a].z - siblings[b].z || a - b);
  /** For each, those that have to be under it. */
  const under = new Map(own.map((k) => [k, new Set()]));
  own.forEach((low, k) => {
    for (const high of own.slice(k + 1)) {
      const [below, above] = [siblings[low].parts, siblings[high].parts];
      for (const which of ["solid", "all"]) {
        const [wrong, right] = [wrongIn(below, above, which, paint), wrongIn(above, below, which, paint)].map((all) => all.length > 0);
        if (!wrong && !right) continue;
        if (wrong && !right) under.get(low).add(high);
        else under.get(high).add(low);
        break;
      }
    }
  });
  const left = [...own];
  const order = [];
  while (left.length > 0) {
    const free = left.findIndex((k) => left.every((other) => !under.get(k).has(other)));
    order.push(...left.splice(Math.max(0, free), 1));
  }
  // Of two with the same ZIndex the later one is on top.
  const z = [];
  order.forEach((k, at) => {
    const before = order[at - 1];
    z[k] = at === 0 ? siblings[k].z : Math.max(siblings[k].z, z[before] + Number(k < before));
  });
  return { z, order };
}
