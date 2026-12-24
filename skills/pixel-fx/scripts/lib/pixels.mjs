// Pixel operations for the pixel-fx toolkit. All images are RGBA Uint8ClampedArray,
// row-major, 4 bytes per pixel, straight (non-premultiplied) alpha. No I/O.

/** Bounding box of alpha > 0 over all frames, grown 1 px each side (not clamped), or null if all empty. */
export function unionBox(frames, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (const f of frames) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (f[(y * w + x) * 4 + 3] > 0) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
  }
  if (x1 < 0) return null;
  return { x: x0 - 1, y: y0 - 1, w: x1 - x0 + 3, h: y1 - y0 + 3 };
}

/** Copy the box out of the source; anything outside the source is transparent. */
export function crop(rgba, w, h, box) {
  const out = new Uint8ClampedArray(box.w * box.h * 4);
  for (let y = 0; y < box.h; y++) {
    const sy = box.y + y;
    if (sy < 0 || sy >= h) continue;
    for (let x = 0; x < box.w; x++) {
      const sx = box.x + x;
      if (sx < 0 || sx >= w) continue;
      const s = (sy * w + sx) * 4;
      out.set(rgba.subarray(s, s + 4), (y * box.w + x) * 4);
    }
  }
  return out;
}

/** Pad so the pivot (px, py) sits at the centre: w' = 2*max(px, w-px), h' likewise. */
export function padToCenter(rgba, w, h, px, py) {
  const nw = 2 * Math.max(px, w - px);
  const nh = 2 * Math.max(py, h - py);
  const dx = nw / 2 - px;
  const dy = nh / 2 - py;
  const out = crop(rgba, w, h, { x: -dx, y: -dy, w: nw, h: nh });
  return { rgba: out, w: nw, h: nh, px: nw / 2, py: nh / 2 };
}

/** Nearest-neighbour upscale by an integer factor. */
export function upscale(rgba, w, h, k) {
  const out = new Uint8ClampedArray(w * k * h * k * 4);
  const src = new Uint32Array(rgba.buffer, rgba.byteOffset, w * h);
  const dst = new Uint32Array(out.buffer);
  const ow = w * k;
  for (let y = 0; y < h * k; y++) {
    const sy = Math.floor(y / k) * w;
    for (let x = 0; x < ow; x++) dst[y * ow + x] = src[sy + Math.floor(x / k)];
  }
  return out;
}

/**
 * Give transparent pixels the RGB of the nearest opaque pixel (multi-source BFS, 4-neighbour)
 * so bilinear sampling at the edge does not pull in black. Alpha is unchanged. Returns a new array.
 */
export function bleed(rgba, w, h) {
  const out = new Uint8ClampedArray(rgba);
  const seen = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0, tail = 0;
  for (let i = 0; i < w * h; i++) {
    if (rgba[i * 4 + 3] > 0) { seen[i] = 1; queue[tail++] = i; }
  }
  while (head < tail) {
    const i = queue[head++];
    const x = i % w, y = (i - x) / w;
    const visit = (j) => {
      if (seen[j]) return;
      seen[j] = 1;
      out[j * 4] = out[i * 4]; out[j * 4 + 1] = out[i * 4 + 1]; out[j * 4 + 2] = out[i * 4 + 2];
      queue[tail++] = j;
    };
    if (x > 0) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (y > 0) visit(i - w);
    if (y < h - 1) visit(i + w);
  }
  return out;
}

/** True when no pixel has alpha > 0. */
export function isEmpty(rgba) {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] > 0) return false;
  return true;
}
