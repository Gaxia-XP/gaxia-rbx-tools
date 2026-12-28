import { decodePng } from "../studio/burst.mjs";

/** Roblox keeps at most this many px a side. */
export const LARGEST_PICTURE = 1024;
/** From this alpha up a pixel's own colour counts. In fainter ones it is rounding noise, up to 125 of 255 off at alpha 1. */
const VISIBLE = 8;

const mostOpaque = (rgba) => {
  let most = 0;
  for (let k = 3; k < rgba.length; k += 4) most = Math.max(most, rgba[k]);
  return most;
};
/** The alpha from which a picture's pixels are visible; where all is faint, that of the most opaque ones. */
const visibleFrom = (rgba) => Math.min(VISIBLE, mostOpaque(rgba));

/**
 * Gives every pixel too faint to see the colour of the nearest visible one, in place: when Roblox scales a picture,
 * the colour under its clear pixels shows at the edge. Alpha stays.
 * @param {Uint8Array} rgba
 * @returns {boolean} whether anything changed
 */
export function bleed(rgba, width, height) {
  const from = visibleFrom(rgba);
  if (from === 0) return false;
  // Breadth first, from all visible pixels at once.
  const queue = new Uint32Array(width * height);
  const reached = new Uint8Array(width * height);
  let end = 0;
  for (let i = 0; i < reached.length; i += 1) {
    if (rgba[i * 4 + 3] < from) continue;
    reached[i] = 1;
    queue[end++] = i;
  }
  let changed = false;
  const spread = (i, to) => {
    if (reached[to]) return;
    reached[to] = 1;
    queue[end++] = to;
    for (let c = 0; c < 3; c += 1) {
      if (rgba[to * 4 + c] === rgba[i * 4 + c]) continue;
      rgba[to * 4 + c] = rgba[i * 4 + c];
      changed = true;
    }
  };
  for (let at = 0; at < end; at += 1) {
    const i = queue[at];
    const x = i % width;
    if (x > 0) spread(i, i - 1);
    if (x < width - 1) spread(i, i + 1);
    if (i >= width) spread(i, i - width);
    if (i < width * (height - 1)) spread(i, i + width);
  }
  return changed;
}

/** How much of a channel a pixel shows, 0 to 255: its colour times its alpha. */
const seenAt = (rgba, i, c) => (rgba[i * 4 + c] * rgba[i * 4 + 3]) / 255;

/**
 * The one colour of a picture, #RRGGBB: that of its most opaque pixel, when no pixel is seen more than `spread` of 255 away
 * from it. null for a picture of more colours, and for one with nothing in it.
 */
export function oneColour(rgba, width, height, spread = 2) {
  const most = mostOpaque(rgba);
  if (most === 0) return null;
  let first = 0;
  while (rgba[first * 4 + 3] !== most) first += 1;
  const colour = rgba.slice(first * 4, first * 4 + 3);
  for (let i = 0; i < width * height; i += 1) {
    for (let c = 0; c < 3; c += 1) if ((Math.abs(rgba[i * 4 + c] - colour[c]) * rgba[i * 4 + 3]) / 255 > spread) return null;
  }
  return `#${[...colour].map((n) => n.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

/** Whether a picture still has the one colour that an earlier render had: each pixel can be a level off, as it is seen. */
export function hasColour(rgba, width, height, colour) {
  const now = oneColour(rgba, width, height, 3);
  if (now === null) return false;
  const [one, two] = [now, colour].map((hex) => [1, 3, 5].map((k) => Math.round((parseInt(hex.slice(k, k + 2), 16) * mostOpaque(rgba)) / 255)));
  return one.every((n, c) => Math.abs(n - two[c]) <= 1);
}

/** Makes every pixel white, in place: an ImageColor3 gives the picture its colour. Returns whether anything changed. */
export function whiten(rgba) {
  let changed = false;
  for (let k = 0; k < rgba.length; k += 1) {
    if (k % 4 === 3 || rgba[k] === 255) continue;
    rgba[k] = 255;
    changed = true;
  }
  return changed;
}

/** The top left `w` x `h` px of a picture. */
export function cropped(rgba, width, [w, h]) {
  const part = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y += 1) part.set(rgba.subarray(y * width * 4, (y * width + w) * 4), y * w * 4);
  return part;
}

/** How many columns the middle of a sliced picture has. */
const MIDDLE = 16;

/**
 * Whether a column is seen as the one before, a level more or less. Chrome puts a level of noise in a gradient, up or down,
 * so there one pixel can be 3 off when the columns as a whole are 1. `more`: how many levels more there can be.
 */
function isLikeLast(rgba, width, height, x, more = 0) {
  const off = [0, 0, 0];
  for (let y = 0; y < height; y += 1) {
    const i = y * width + x;
    if (Math.abs(rgba[i * 4 + 3] - rgba[i * 4 - 1]) > 1 + more) return false;
    for (let c = 0; c < 3; c += 1) {
      const by = seenAt(rgba, i, c) - seenAt(rgba, i - 1, c);
      if (Math.abs(by) > 3 + more) return false;
      off[c] += by;
    }
  }
  return off.every((by) => Math.abs(by) <= height * (1 + more));
}

/**
 * How many columns there are before and after the middle of a picture, which can be stretched: the longest run of columns
 * that are each like the one before. null when that is under a third of the width.
 * @returns {{ left: number, right: number } | null}
 */
export function middleOf(rgba, width, height) {
  let [best, from] = [[0, 0], 0];
  for (let x = 1; x <= width; x += 1) {
    if (x < width && isLikeLast(rgba, width, height, x)) continue;
    if (x - from > best[1] - best[0]) best = [from, x];
    from = x;
  }
  return best[1] - best[0] < width / 3 ? null : { left: best[0], right: width - best[1] };
}

/** Whether the middle that an earlier render had is still one, each column a level off. */
export function stretches(rgba, width, height, { left, right }) {
  for (let x = left + 1; x < width - right; x += 1) if (!isLikeLast(rgba, width, height, x, 2)) return false;
  return width - left - right > 1;
}

/** The picture with 16 columns for its middle, taken from all along it, so a gradient stays one. A shorter middle stays. */
export function squeezed(rgba, width, height, { left, right }) {
  const long = width - left - right;
  if (long <= MIDDLE) return { data: rgba, width };
  const columns = [
    ...Array.from({ length: left }, (_, x) => x), ...Array.from({ length: MIDDLE }, (_, k) => left + Math.floor(((k + 0.5) * long) / MIDDLE)),
    ...Array.from({ length: right }, (_, x) => width - right + x),
  ];
  const data = new Uint8Array(columns.length * height * 4);
  for (let y = 0; y < height; y += 1) {
    columns.forEach((x, k) => data.set(rgba.subarray((y * width + x) * 4, (y * width + x) * 4 + 4), (y * columns.length + k) * 4));
  }
  return { data, width: columns.length };
}

/**
 * Whether two finished pictures, as PNGs, are one: the same size, and no channel more than 1 of 255 apart as seen. In a
 * pixel that is too faint in one of them only its alpha counts: `bleed` gave it a colour from beside it, and one level in
 * the page's own pixels decides from where. A PNG that decodePng can't read is no finished picture.
 */
export function samePicture(a, b) {
  if (a.equals(b)) return true;
  // The width and the height in their headers.
  if (!a.subarray(16, 24).equals(b.subarray(16, 24))) return false;
  let one, two;
  try {
    [one, two] = [a, b].map(decodePng);
  } catch {
    return false;
  }
  const [from, to] = [one, two].map(({ data }) => visibleFrom(data));
  const seen = ({ data }, i, c) => Math.round(seenAt(data, i, c));
  for (let i = 0; i < one.width * one.height; i += 1) {
    const [mine, theirs] = [one.data[i * 4 + 3], two.data[i * 4 + 3]];
    if (Math.abs(mine - theirs) > 1) return false;
    if (mine < from || theirs < to) continue;
    for (let c = 0; c < 3; c += 1) if (Math.abs(seen(one, i, c) - seen(two, i, c)) > 1) return false;
  }
  return true;
}

/** In the page: whether two PNGs have the same size and no channel, as seen, more than 1 of 255 apart. */
async function sameInPage(a, b) {
  const [one, two] = await Promise.all([a, b].map(async (png) => {
    const img = new Image();
    img.src = `data:image/png;base64,${png}`;
    await img.decode();
    const context = new OffscreenCanvas(img.width, img.height).getContext("2d");
    context.drawImage(img, 0, 0);
    return context.getImageData(0, 0, img.width, img.height);
  }));
  // The canvas holds colour times alpha; divided again, one level in a faint pixel reads as up to 255.
  const seen = (data, k) => (k % 4 === 3 ? data[k] : Math.round((data[k] * data[k | 3]) / 255));
  return one.width === two.width && one.height === two.height && one.data.every((_, k) => Math.abs(seen(one.data, k) - seen(two.data, k)) <= 1);
}

/** Chrome doesn't draw the same page the same way each time: a few bytes come out one level off. */
export const sameImage = async (page, a, b) => a.equals(b) || page.eval(`(${sameInPage})("${a.toString("base64")}", "${b.toString("base64")}")`);
