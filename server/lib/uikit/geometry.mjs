/**
 * server/lib/uikit/geometry.mjs
 * Pure geometry for the UI Kit: rects as drawn, colour contrast, and how big a
 * world GUI looks from a camera. No Studio, no I/O.
 *
 * Rects are {l, t, r, b} in px. A camera is {pos:[x,y,z], look:[x,y,z], fov, w, h}:
 * fov is Roblox's vertical FieldOfView in degrees, w x h the screen in px.
 */

export const FOV = 70;

export const rect = (x, y, w, h) => ({ l: x, t: y, r: x + w, b: y + h });

/** Edge-to-edge distance of two rects; negative when they overlap by that much. */
export function gap(a, b) {
  return Math.max(a.l - b.r, b.l - a.r, a.t - b.b, b.t - a.b);
}

/** Does `a` contain `b` (1 px of rounding allowed)? */
export function contains(a, b) {
  return a.l <= b.l + 1 && a.t <= b.t + 1 && a.r >= b.r - 1 && a.b >= b.b - 1;
}

export function union(a, b) {
  if (!a || !b) return a || b;
  return { l: Math.min(a.l, b.l), t: Math.min(a.t, b.t), r: Math.max(a.r, b.r), b: Math.max(a.b, b.b) };
}

export function grow(r, by) {
  return { l: r.l - by, t: r.t - by, r: r.r + by, b: r.b + by };
}

/** "#RRGGBB" -> [r, g, b] in 0..1. */
export function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`not a #RRGGBB colour: ${hex}`);
  const n = parseInt(m[1], 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function luminance(hex) {
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = hexToRgb(hex).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.x contrast ratio of two colours (1 to 21). */
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The smallest drawn gap on a screen `screenH` px tall: 12 px at 1080, never under 4 px. */
export function minGap(screenH) {
  return Math.max(4, (12 * screenH) / 1080);
}

const tanHalf = (fov) => Math.tan(((fov / 2) * Math.PI) / 180);

/** On-screen height in px of something `heightStuds` tall seen from `distance` studs. */
export function textPx(heightStuds, distance, screenH, fov = FOV) {
  return (heightStuds * screenH) / (2 * distance * tanHalf(fov));
}

/** The farthest distance at which `heightStuds` still shows at least `minPx`. */
export function legibleDistance(heightStuds, minPx, screenH, fov = FOV) {
  return (heightStuds * screenH) / (2 * minPx * tanHalf(fov));
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => {
  const n = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / n, a[1] / n, a[2] / n];
};

/** Screen position {x, y, depth} of world point `p`, or null when it is behind the camera. */
export function project(cam, p) {
  const forward = unit(sub(cam.look, cam.pos));
  const right = unit(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  const v = sub(p, cam.pos);
  const depth = dot(v, forward);
  if (depth <= 0.01) return null;
  const f = cam.h / 2 / tanHalf(cam.fov ?? FOV);
  return { x: cam.w / 2 + (f * dot(v, right)) / depth, y: cam.h / 2 - (f * dot(v, up)) / depth, depth };
}

/** Cameras around `target`: every distance x `directions` evenly spaced, `pitch` degrees above, looking at it. */
export function sampleCameras(target, { distances = [10, 20, 40], directions = 8, pitch = 15 } = {}) {
  const out = [];
  const p = (pitch * Math.PI) / 180;
  for (const d of distances) {
    for (let k = 0; k < directions; k++) {
      const a = (2 * Math.PI * k) / directions;
      out.push({
        pos: [target[0] + d * Math.cos(p) * Math.sin(a), target[1] + d * Math.sin(p), target[2] + d * Math.cos(p) * Math.cos(a)],
        look: [...target],
      });
    }
  }
  return out;
}

/** Where a pixel-sized BillboardGui (`size` [w, h]) anchored at `anchor` draws on the screen, or null. */
export function screenRectOfBillboard(cam, anchor, size) {
  const c = project(cam, anchor);
  if (!c) return null;
  return { l: c.x - size[0] / 2, t: c.y - size[1] / 2, r: c.x + size[0] / 2, b: c.y + size[1] / 2 };
}
