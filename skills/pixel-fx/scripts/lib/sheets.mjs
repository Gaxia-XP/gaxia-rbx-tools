// Sprite-sheet and flipbook assembly for the pixel-fx toolkit. Pure apart from hashing.
import { createHash } from "node:crypto";
import { encodePng, Canvas } from "../../../../server/lib/studio/png.mjs";
import { spriteLayout, gridScale, SHEET_SIDES, MAX_SIDE } from "./layout.mjs";
import { unionBox, crop, padToCenter, upscale, bleed, isEmpty } from "./pixels.mjs";

/**
 * Trim a render to the union box of its frames and locate the pivot inside it.
 * `render` is fxlib's renderFrames shape: { w, h, fps, n, frames: [{ clear }] }.
 * A one-shot's empty last frame is dropped unless `keepLast` (the caller already cut the frames).
 */
export function prepareFrames(render, { loop, origin, anchor, keepLast = false }) {
  let list = render.frames.map((f) => f.clear);
  if (!loop && !keepLast && list.length > 1 && isEmpty(list[list.length - 1])) list = list.slice(0, -1);
  const box = unionBox(list, render.w, render.h);
  if (!box) throw new Error("effect draws nothing");
  let frames = list.map((f) => crop(f, render.w, render.h, box));
  let w = box.w, h = box.h;
  let pivotX = origin[0] - box.x, pivotY = origin[1] - box.y;
  if (anchor === "center") {
    const padded = frames.map((f) => padToCenter(f, w, h, pivotX, pivotY));
    frames = padded.map((p) => p.rgba);
    ({ w, h, px: pivotX, py: pivotY } = padded[0]);
  }
  return { frames, w, h, pivotX, pivotY };
}

function paste(dst, dw, src, sw, sh, ox, oy) {
  for (let y = 0; y < sh; y++) {
    dst.set(src.subarray(y * sw * 4, (y + 1) * sw * 4), ((oy + y) * dw + ox) * 4);
  }
}

/** Lay frames out 1 art px = 1 image px, row-major, in pages of at most 1024 px. */
export function buildSprite(prepared, { fps, loop }) {
  const { frames, w, h, pivotX, pivotY } = prepared;
  const lay = spriteLayout(w, h, frames.length);
  const pages = [];
  for (let p = 0; p < lay.pages; p++) {
    const first = p * lay.framesPerPage;
    const count = Math.min(lay.framesPerPage, frames.length - first);
    const ph = p === lay.pages - 1 ? lay.lastPageH : lay.pageH;
    const rgba = new Uint8ClampedArray(lay.pageW * ph * 4);
    for (let i = 0; i < count; i++) {
      paste(rgba, lay.pageW, frames[first + i], w, h, (i % lay.cols) * w, Math.floor(i / lay.cols) * h);
    }
    pages.push({ rgba: bleed(rgba, lay.pageW, ph), w: lay.pageW, h: ph });
  }
  const geometry = { cellW: w, cellH: h, cols: lay.cols, rows: lay.rows, frames: frames.length, framesPerPage: lay.framesPerPage, fps, loop, pivotX, pivotY };
  return { pages, geometry, warnings: lay.warnings };
}

/** Scale art by the largest crisp k for the plan's grid and centre it in each square cell. */
export function buildFlipbook(prepared, plan) {
  const { frames, w, h } = prepared;
  const side = Math.max(w, h);
  const k = gridScale(plan.grid, side);
  if (k < 1) throw new Error(`art ${w}x${h} is too big for a flipbook (a ${plan.grid}x${plan.grid} grid cannot hold it in ${MAX_SIDE} px)`);
  if (k < 2 && !plan.soft) throw new Error(`art ${w}x${h} is too big for a crisp flipbook: export as sprite, or pass --allow-soft`);
  const sheet = SHEET_SIDES.find((s) => plan.grid * (k * side + 2) <= s) ?? MAX_SIDE;
  const cellPx = sheet / plan.grid;
  const rgba = new Uint8ClampedArray(sheet * sheet * 4);
  const ox = ((cellPx - k * w) / 2) | 0;
  const oy = ((cellPx - k * h) / 2) | 0;
  const n = Math.min(frames.length, plan.grid * plan.grid);
  for (let i = 0; i < n; i++) {
    const big = upscale(frames[i], w, h, k);
    paste(rgba, sheet, big, k * w, k * h, (i % plan.grid) * cellPx + ox, Math.floor(i / plan.grid) * cellPx + oy);
  }
  return {
    page: { rgba: bleed(rgba, sheet, sheet), w: sheet, h: sheet },
    geometry: { grid: plan.grid, cells: plan.cells, k, sheet, cellPx, artW: k * w, artH: k * h },
  };
}

/** 16 distinct light opaque colours, one per calibration cell. */
export const CAL_COLORS = [
  [255, 99, 99, 255], [255, 159, 64, 255], [255, 214, 64, 255], [190, 230, 70, 255],
  [90, 215, 110, 255], [70, 215, 180, 255], [70, 200, 240, 255], [90, 150, 255, 255],
  [140, 120, 255, 255], [190, 110, 240, 255], [240, 110, 210, 255], [255, 120, 160, 255],
  [200, 170, 130, 255], [170, 170, 170, 255], [235, 235, 235, 255], [130, 200, 160, 255],
];

/** A grid x grid sheet of numbered, coloured cells (cell i row-major from top-left shows i + 1). */
export function calibrationSheet(grid = 4, side = 512) {
  const canvas = new Canvas(side, side, [0, 0, 0, 255]);
  const cell = side / grid;
  const size = cell / 2;
  const dot = Math.max(1, Math.round(size / 7));
  for (let i = 0; i < grid * grid; i++) {
    const cx = (i % grid) * cell, cy = Math.floor(i / grid) * cell;
    canvas.fillRect(cx, cy, cell, cell, CAL_COLORS[i % CAL_COLORS.length]);
    const label = String(i + 1);
    const tw = label.length * 6 * dot - dot;
    canvas.text(cx + Math.floor((cell - tw) / 2), cy + Math.floor((cell - 7 * dot) / 2), label, size, [0, 0, 0, 255]);
  }
  return { rgba: new Uint8ClampedArray(canvas.data), w: side, h: side };
}

/** Encode a page as PNG with its sha256. */
export function encodePage(page) {
  const png = encodePng(page.w, page.h, page.rgba);
  return { png, sha256: createHash("sha256").update(png).digest("hex") };
}
