import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { decodePng } from "../studio/burst.mjs";
import { encodePng } from "../studio/png.mjs";
import { drawnTile } from "./background.mjs";
import { growsWith } from "./fills.mjs";
import { SAME_SHAPE, drawnBox } from "./fit.mjs";
import { LARGEST_PICTURE, bleed, cropped, hasColour, middleOf, oneColour, sameImage, samePicture, squeezed, stretches, whiten } from "./pixels.mjs";
import { nameNodes } from "./read.mjs";
import { isOnePicture } from "./styles.mjs";
import { pairTwins } from "./twins.mjs";

/**
 * Pictures of what Roblox can't draw, cut out of the page as readPage left it: upright, with data-node on each element.
 *
 * @typedef {import("./read.mjs").Snapshot} Snapshot
 * @typedef {{ name: string, root: number, whole: boolean, file: string | null, parts: number[], filter: string | null, width: number,
 *   tile: (import("./background.mjs").Tile & { from: [number, number] }) | null, slice: boolean }} ArtGroup
 *   `whole`: the element and all inside it are one picture; else the picture is only what the element draws itself, its
 *   ::before and ::after included. `file`: the url of a PNG that is the whole picture. `parts`: the elements in the picture.
 *   `filter`: the element's filter with the shadows that what it is in gives it, null when there are none of those.
 *   `width`: the element's, in page px. `tile`: the picture is that one of its background, and starts `from` there, in page
 *   px from the corner of its padding box. `slice`: its width changes, and its height doesn't, or not as much.
 * @typedef {{ png: Buffer, outset: [number, number, number, number], scale: number }} Cut
 *   `outset`: how far, in page px, the picture reaches past the element's box (left, top, right, bottom).
 * @typedef {{ picture: string, outset: number[], whole: boolean, tint: string | null, tile: [number, number] | null,
 *   slice: { left: number, right: number } | null, size: [number, number], isFile: boolean }} Art
 *   `tint`: the picture is white, and this is its colour. `tile`: how far it is from one to the next, in page px. `slice`:
 *   the picture's px at each end that don't stretch, as what is between them does. `size`: the picture's, in its own px.
 *   `isFile`: it is the page's own file, not cut out of the page.
 * @typedef {Pick<Art, "outset" | "tint" | "slice"> & { png: Buffer }} Earlier
 *   What an earlier conversion made of an element. Chrome doesn't draw a page the same way each time, so these are kept
 *   while the page still gives that picture, to a level.
 */

const SCALE = 3;

/** Whether an <img> shows just its file: nothing around it, not cropped, and no part of it cut or mirrored. */
function isPlainImage(node, nodes) {
  const { style, tag, src } = node;
  if (tag !== "img" || !src || !(src.startsWith("data:image/png;base64,") || /^file:.*\.png$/i.test(src))) return false;
  const plain = { "clip-path": "none", "mask-image": "none", "-webkit-mask-image": "none", filter: "none", "box-shadow": "none", "background-image": "none", "object-fit": "fill", "border-top-left-radius": "0px", "outline-style": "none", "padding-top": "0px", "padding-right": "0px", "padding-bottom": "0px", "padding-left": "0px" };
  if (Object.entries(plain).some(([prop, value]) => style[prop] !== value)) return false;
  if (!/^rgba\(.*, 0\)$/.test(style["background-color"]) || ["top", "right", "bottom", "left"].some((side) => style[`border-${side}-style`] !== "none")) return false;
  for (let at = node; at; at = nodes[at.parent]) {
    const [a, b, c, d] = /^matrix\(([^)]*)\)$/.exec(at.style.transform)?.[1].split(",").map(Number) ?? [1, 0, 0, 1];
    if (a * d - b * c < 0) return false;
  }
  return true;
}

/**
 * The pictures a page needs, in page order.
 * @param {Snapshot} snapshot
 * @param {Map<number, import("./styles.mjs").Styled>} styled
 * @param {Snapshot | null} [desktop]
 * @returns {ArtGroup[]}
 */
export function artGroups(phone, styled, desktop = null) {
  const { nodes } = phone;
  const names = nameNodes(nodes);
  const { twins } = pairTwins(phone, desktop);
  /** Whether an element gets wider or narrower than its shape: with a script, or on the desktop page. */
  const changes = (node) => {
    const grows = growsWith(node, nodes);
    if (grows) return grows.start[0] !== 0.5;
    const twin = twins.get(node.i);
    if (!twin) return false;
    const [mine, theirs] = [drawnBox(node, nodes), drawnBox(twin, desktop.nodes)].map(([, , w, h]) => w / h);
    return Math.abs(mine / theirs - 1) > SAME_SHAPE;
  };
  const inside = (i) => nodes.filter((node) => {
    for (let at = nodes[node.parent]; at; at = nodes[at.parent]) if (at.i === i) return true;
    return false;
  });
  const covered = new Set();
  const groups = [];
  for (const node of nodes) {
    const { art, tile, filter } = styled.get(node.i);
    if (node.mock || !node.shown || covered.has(node.i) || !(art || tile)) continue;
    const about = { name: names[node.i], root: node.i, width: node.box[2] };
    if (tile) {
      // In a fill the tiles are laid from the end that it starts at, as far as its track is long.
      const { start, room } = growsWith(node, nodes) ?? { start: [0, 0], room: 0 };
      groups.push({ ...about, whole: false, file: null, parts: [node.i], filter: null, tile: { ...tile, from: start.map((at) => (at === 1 ? -room : 0)) }, slice: false });
      continue;
    }
    const held = inside(node.i);
    // Its own ::before and ::after are in the picture either way, their letters too.
    const own = held.filter((kid) => kid.parent === node.i && kid.pseudoOf !== null);
    // A picture can't scroll, so what a list holds is built beside the picture of the list's own shape.
    const whole = isOnePicture(node, held);
    const drawn = whole ? held : own.flatMap((kid) => [kid, ...inside(kid.i)]);
    for (const kid of drawn) covered.add(kid.i);
    const parts = [node, ...drawn].filter((part) => part.shown && !part.mock).map((part) => part.i);
    const file = filter === null && isPlainImage(node, nodes) ? node.src : null;
    groups.push({ ...about, whole, file, parts, filter, tile: null, slice: file === null && changes(node) });
  }
  return groups;
}

const STYLE = `
[data-cut="off"], [data-cut="off"]::before, [data-cut="off"]::after { visibility: hidden !important; }
[data-cut="on"] { visibility: visible !important; }
[data-cut-around] { opacity: 1 !important; filter: none !important; overflow: visible !important; clip-path: none !important;
  mask: none !important; -webkit-mask: none !important; backdrop-filter: none !important; mix-blend-mode: normal !important; }
[data-cut-root] { opacity: 1 !important; mix-blend-mode: normal !important; }
[data-cut-root="shape"] { -webkit-text-fill-color: transparent !important; -webkit-text-stroke-color: transparent !important; text-shadow: none !important;
  text-decoration-color: transparent !important; }
html, body { background: transparent !important; }
html { transform: none !important; }`;

/**
 * In the page: leaves only the group's parts to see, each with its own tilt but the root, whose tilt is the GUI's.
 * The page moves by whole px until the root is at one spot, away from the corner, so shadows have room: elsewhere Chrome
 * draws the same thing a little otherwise.
 */
function isolate(root, parts, whole, filter, css) {
  const el = document.querySelector(`[data-node="${root}"]`);
  const sheet = document.createElement("style");
  sheet.id = "data-cut-style";
  sheet.textContent = css;
  document.head.append(sheet);
  const on = new Set(parts.map((i) => document.querySelector(`[data-node="${i}"]`)));
  for (const part of document.querySelectorAll("body, body *")) {
    // What is inside an <svg> goes with it.
    const owner = part.closest("[data-node]");
    if (on.has(part)) part.dataset.cut = "on";
    else if (!(owner && owner !== part && on.has(owner) && !part.dataset.node && owner.tagName.toLowerCase() === "svg")) part.dataset.cut = "off";
    if (on.has(part) && part !== el && part.dataset.asWritten !== undefined) {
      part.dataset.upright = part.getAttribute("style");
      part.setAttribute("style", part.dataset.asWritten);
    }
  }
  el.dataset.cutRoot = whole ? "whole" : "shape";
  if (filter !== null) {
    el.dataset.upright = el.getAttribute("style") ?? "";
    el.style.setProperty("filter", filter, "important");
  }
  for (let around = el.parentElement; around; around = around.parentElement) around.dataset.cutAround = "";
  // What stands in for a ::before has its styles inline and !important, which no sheet beats: it gets these inline too.
  for (const copy of document.querySelectorAll("[data-pseudo]")) {
    copy.dataset.upright ??= copy.getAttribute("style");
    for (const { selectorText, style } of sheet.sheet.cssRules) if (copy.matches(selectorText)) for (const prop of style) copy.style.setProperty(prop, style.getPropertyValue(prop), "important");
  }
  const from = el.getBoundingClientRect();
  sheet.sheet.insertRule(`html { transform: translate(${512 - Math.round(from.x)}px, ${512 - Math.round(from.y)}px) !important; }`, sheet.sheet.cssRules.length);
  const { x, y, width, height } = el.getBoundingClientRect();
  return [x, y, width, height];
}

/** In the page: whether these elements are still there. */
const areThere = (parts) => parts.every((i) => document.querySelector(`[data-node="${i}"]`) !== null);

/** In the page: takes all that away again. */
function restore() {
  document.getElementById("data-cut-style")?.remove();
  for (const el of document.querySelectorAll("[data-upright]")) {
    el.setAttribute("style", el.dataset.upright);
    delete el.dataset.upright;
  }
  for (const el of document.querySelectorAll("[data-cut], [data-cut-around], [data-cut-root]")) for (const name of ["cut", "cutAround", "cutRoot"]) delete el.dataset[name];
}

/**
 * In the page: the box around the pixels that aren't clear, as [left, top, right, bottom], or null. `sure`: around those
 * with an alpha over 1; a fainter one can be clear in the next render.
 */
async function inkOf(png) {
  const img = new Image();
  img.src = `data:image/png;base64,${png}`;
  await img.decode();
  const canvas = new OffscreenCanvas(img.width, img.height);
  const context = canvas.getContext("2d");
  context.drawImage(img, 0, 0);
  const { data, width, height } = context.getImageData(0, 0, img.width, img.height);
  const [ink, sure] = [0, 1].map((faint) => {
    let [left, top, right, bottom] = [width, height, 0, 0];
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (data[(y * width + x) * 4 + 3] <= faint) continue;
        left = Math.min(left, x);
        right = Math.max(right, x + 1);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y + 1);
      }
    }
    return right === 0 ? null : [left, top, right, bottom];
  });
  return ink && { ink, sure, size: [width, height] };
}

/** In the page: the picture drawn again, as a plain 8-bit PNG; null when Chrome can't read it either. */
async function redraw(png) {
  const img = new Image();
  img.src = `data:image/png;base64,${png}`;
  if (!(await img.decode().then(() => true, () => false))) return null;
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [img.width, img.height];
  canvas.getContext("2d").drawImage(img, 0, 0);
  return canvas.toDataURL("image/png").split(",")[1];
}

const inPage = (page, fn, ...args) => page.eval(`(${fn})(${args.map((arg) => JSON.stringify(arg)).join(", ")})`);

const shoot = async (page, [x, y, w, h]) =>
  Buffer.from((await page.send("Page.captureScreenshot", { format: "png", clip: { x, y, width: w, height: h, scale: 1 }, captureBeyondViewport: true })).data, "base64");

/** Runs `cut` on a page with a clear ground, and puts the page back with `after`, unless it doesn't answer any more. */
async function onClear(page, cut, after) {
  const back = async () => {
    await inPage(page, after);
    await page.send("Emulation.setDefaultBackgroundColorOverride", {});
    await page.zoom(1);
  };
  let made;
  try {
    await page.zoom(SCALE);
    await page.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
    made = await cut();
  } catch (error) {
    if (!error.late) await back();
    throw error;
  }
  await back();
  return made;
}

/**
 * Cuts one group out of the page, on transparent. null when it draws nothing.
 * @param {ArtGroup} group
 * @param {number[]} [outset] of an earlier picture: that one's frame is used again when all that is sure is in it
 * @returns {Promise<Cut | null>}
 */
export function cutArt(page, group, outset) {
  const check = async () => {
    if (!(await inPage(page, areThere, group.parts))) throw new Error("a script of the page took its element away, or built it anew, while the pictures were cut: let it build the page once, before it has loaded");
  };
  return onClear(page, async () => {
    await check();
    const [x, y, w, h] = await inPage(page, isolate, group.root, group.parts, group.whole, group.filter, STYLE);
    // The box of a fill that leans is less wide than what it draws.
    const lean = (w - group.width) / 2;
    // Where the drawing is: with room for shadows, and more room while it touches the edge.
    let [drawn, sure] = [null, null];
    for (const room of [48, 160, 480]) {
      const from = [Math.floor(x - room), Math.floor(y - room)];
      const size = [Math.ceil(x + w + room) - from[0], Math.ceil(y + h + room) - from[1]];
      const found = await inPage(page, inkOf, (await shoot(page, [...from, ...size])).toString("base64"));
      if (!found) {
        await check();
        return null;
      }
      const [left, top, right, bottom] = found.ink;
      drawn = [from[0] + left / SCALE, from[1] + top / SCALE, (right - left) / SCALE, (bottom - top) / SCALE];
      sure = found.sure?.map((n, k) => from[k % 2] + n / SCALE);
      if (left > 0 && top > 0 && right < found.size[0] && bottom < found.size[1]) break;
    }
    if (outset && sure) {
      const [left, top, right, bottom] = [x + lean - outset[0], y - outset[1], x + w - lean + outset[2], y + h + outset[3]].map((n) => Math.round(n * SCALE) / SCALE);
      if (Math.max(left - sure[0], top - sure[1], sure[2] - right, sure[3] - bottom) < 0.5 / SCALE) drawn = [left, top, right - left, bottom - top];
    }
    const scale = Math.min(SCALE, LARGEST_PICTURE / Math.max(drawn[2], drawn[3]));
    if (scale !== SCALE) await page.zoom(scale);
    let png = await shoot(page, drawn);
    for (let tries = 0; !(await sameImage(page, png, await shoot(page, drawn))); tries += 1) {
      await check();
      if (tries === 1) throw new Error("doesn't draw the same twice: is it animated?");
      await new Promise((resolve) => setTimeout(resolve, 200));
      png = await shoot(page, drawn);
    }
    await check();
    const past = [x + lean - drawn[0], y - drawn[1], drawn[0] + drawn[2] - x - w + lean, drawn[1] + drawn[3] - y - h];
    return { png, outset: past.map((n) => Math.round(n * 1000) / 1000 + 0), scale };
  }, restore);
}

/** In the page: leaves only a box with one background to see, its pictures drawn as in the element `root`. Returns where that is. */
async function lay(background, [w, h], zoom, root) {
  const sheet = document.createElement("style");
  sheet.id = "data-cut-style";
  sheet.textContent = "html, body { background: transparent !important; } body { opacity: 0 !important; }";
  document.head.append(sheet);
  const box = document.createElement("div");
  box.id = "data-cut-tile";
  box.style.cssText = `all: initial; position: fixed; left: 0; top: 0; width: ${w}px; height: ${h}px; zoom: ${zoom / document.documentElement.currentCSSZoom};`;
  box.style.background = background;
  box.style.imageRendering = getComputedStyle(document.querySelector(`[data-node="${root}"]`)).imageRendering;
  for (const [, url] of box.style.backgroundImage.matchAll(/url\("((?:[^"\\]|\\.)*)"\)/g)) {
    const img = new Image();
    img.src = url.replace(/\\(.)/g, "$1");
    await img.decode();
  }
  document.documentElement.append(box);
  const { x, y } = box.getBoundingClientRect();
  return [x, y];
}
/** In the page: takes that away again. */
function unlay() {
  for (const id of ["data-cut-style", "data-cut-tile"]) document.getElementById(id)?.remove();
}

/**
 * Draws one tile in whole px, each side rounded on its own: it is shown at its exact size, so no seam is seen.
 * @returns {Promise<Cut & { size: [number, number] }>} `size`: the px of the picture, from its top left corner, that are the tile
 */
function cutTile(page, { tile, root }) {
  const scale = Math.min(SCALE, LARGEST_PICTURE / Math.max(...tile.size));
  const size = tile.size.map((n) => Math.max(1, Math.round(n * scale)));
  return onClear(page, async () => {
    await page.zoom(scale);
    const own = size.map((n) => n / scale / tile.zoom);
    // Larger than the tile, so no edge of it is in the picture, and whole page px: Chrome lays a gradient over those.
    const over = own.map((n) => (Math.ceil(n * tile.zoom) + 4) / tile.zoom);
    const at = await inPage(page, lay, drawnTile(tile, own, over, tile.from), over, tile.zoom, root);
    return { png: await shoot(page, [...at, ...size.map((n) => n / scale)]), outset: [0, 0, 0, 0], scale, size };
  }, unlay);
}

/** The pixels of a PNG, also of a page's own one that decodePng refuses: 16 bit, interlaced, or with a clear colour. */
async function pixelsOf(page, png) {
  try {
    return decodePng(png);
  } catch {
    // Chrome reads more of them.
  }
  const again = await inPage(page, redraw, png.toString("base64"));
  if (again === null) throw new Error("its PNG can't be read: save it again as a PNG");
  return decodePng(Buffer.from(again, "base64"));
}

/**
 * A group's picture as it is uploaded: one tile of it, white when it has one colour, with a colour under its clear pixels,
 * and with a short middle when that can be stretched.
 * @param {ArtGroup} group
 * @param {Earlier} [earlier] its frame, tint and middle are used again where they fit
 * @returns {Promise<Omit<Art, "picture"> & { png: Buffer } | null>}
 */
async function finished(page, group, earlier) {
  const cut = group.file ? { png: group.file.startsWith("data:") ? Buffer.from(group.file.split(",")[1], "base64") : readFileSync(fileURLToPath(group.file)), outset: [0, 0, 0, 0] }
    : group.tile ? await cutTile(page, group) : await cutArt(page, group, earlier?.outset);
  if (!cut) return null;
  let { data, width, height } = await pixelsOf(page, cut.png);
  const isLarger = Boolean(cut.size) && (width > cut.size[0] || height > cut.size[1]);
  if (isLarger) [data, width, height] = [cropped(data, width, cut.size), ...cut.size];
  const isAsBefore = earlier && (earlier.tint === null || hasColour(data, width, height, earlier.tint));
  const tint = isAsBefore ? earlier.tint : oneColour(data, width, height);
  const isWhitened = tint !== null && whiten(data);
  const hasBled = bleed(data, width, height);
  const slice = !group.slice ? null : earlier?.slice && stretches(data, width, height, earlier.slice) ? earlier.slice : middleOf(data, width, height);
  const drawn = slice ? squeezed(data, width, height, slice) : { data, width };
  const isChanged = isLarger || isWhitened || hasBled || drawn.width !== width;
  return {
    png: isChanged ? encodePng(drawn.width, height, drawn.data) : cut.png, outset: cut.outset, whole: group.whole,
    tint, tile: group.tile?.size ?? null, slice, size: [drawn.width, height], isFile: group.file !== null,
  };
}

/** A group's picture, and the earlier one with all that was found of it when they look the same. */
async function madeOf(page, group, earlier) {
  if (earlier) {
    const again = await finished(page, group, earlier);
    if (again && samePicture(earlier.png, again.png)) return { ...again, png: earlier.png };
  }
  return finished(page, group);
}

/**
 * Every group's picture; groups that look the same share the first one's. It stops at a picture that the page doesn't
 * answer for.
 * @param {ArtGroup[]} groups
 * @param {Map<string, Earlier>} keep what an earlier conversion made, by the group's name
 * @returns {Promise<{ pictures: { name: string, png: Buffer }[], art: Map<number, Art>, errors: string[] }>} `art` by element
 */
export async function cutAll(page, groups, keep) {
  const pictures = [];
  const art = new Map();
  const errors = [];
  for (const group of groups) {
    let made;
    try {
      made = await madeOf(page, group, keep.get(group.name));
    } catch (error) {
      errors.push(`${group.name}: ${error.message}${error.late ? " while its picture was cut, so no picture after it was: take out the script that keeps the page busy" : ""}`);
      if (error.late) break;
      continue;
    }
    if (!made) continue;
    const { png, ...about } = made;
    let picture = pictures.find((earlier) => samePicture(earlier.png, png));
    if (!picture) pictures.push((picture = { name: group.name, png }));
    art.set(group.root, { picture: picture.name, ...about });
  }
  return { pictures, art, errors };
}

export const sha256 = (png) => createHash("sha256").update(png).digest("hex");
