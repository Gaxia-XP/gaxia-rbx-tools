// Layout maths for the pixel-fx toolkit: sprite-sheet pages and flipbook grids.
// Pure functions, no I/O. Roblox's maximum texture side is 1024.

export const MAX_SIDE = 1024;
export const SHEET_SIDES = [256, 512, 1024];
export const CELL_COUNTS = [4, 16, 64];
export const FRAMERATE_CAP = 30;

const MAX_K = 8;
const WARN_PAGES = 4;

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Pack `frames` cells of cellW x cellH into pages no larger than maxSide.
 * Prefers the most frames per page, then the smallest page area, then the
 * squarer page, then fewer columns.
 */
export function spriteLayout(cellW, cellH, frames, maxSide = MAX_SIDE) {
  if (cellW > maxSide || cellH > maxSide) {
    throw new Error(`cell ${cellW}x${cellH} is over ${maxSide} px on a side`);
  }
  const rowsMax = Math.floor(maxSide / cellH);
  const maxCols = Math.floor(maxSide / cellW);
  let best = null;
  for (let cols = 1; cols <= maxCols; cols++) {
    const framesPerPage = Math.min(frames, cols * rowsMax);
    const rows = Math.ceil(framesPerPage / cols);
    const pageW = cols * cellW;
    const pageH = rows * cellH;
    const cand = { cols, rows, framesPerPage, pageW, pageH };
    if (!best) { best = cand; continue; }
    const a = [-cand.framesPerPage, pageW * pageH, Math.max(pageW, pageH), cols];
    const b = [-best.framesPerPage, best.pageW * best.pageH, Math.max(best.pageW, best.pageH), best.cols];
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) { if (a[i] < b[i]) best = cand; break; }
    }
  }
  const pages = Math.ceil(frames / best.framesPerPage);
  const lastFrames = frames - (pages - 1) * best.framesPerPage;
  const lastPageH = Math.ceil(lastFrames / best.cols) * cellH;
  const warnings = [];
  if (pages > WARN_PAGES) {
    warnings.push(`${pages} pages for ${frames} frames; lower the frame count with --fps`);
  }
  return { cols: best.cols, rows: best.rows, framesPerPage: best.framesPerPage, pages, pageW: best.pageW, pageH: best.pageH, lastPageH, warnings };
}

/** Largest nearest-neighbour scale k (0..8) at which a grid x grid flipbook of `side`-px art fits maxSide. */
export function gridScale(grid, side, maxSide = MAX_SIDE) {
  return Math.max(0, Math.min(MAX_K, Math.floor((maxSide / grid - 2) / side)));
}

/**
 * Choose flipbook cells, scale and sheet size for art of w x h px.
 * Throws when the art does not fit (crisp, or at all with allowSoft).
 */
export function flipbookPlan({ w, h, duration, loop, naturalFrames, frames, allowSoft = false }) {
  const side = Math.max(w, h);
  const warnings = [];
  if (frames !== undefined && !CELL_COUNTS.includes(frames)) {
    throw new Error(`--frames must be one of ${CELL_COUNTS.join(", ")}`);
  }
  const candidates = frames ? [frames] : [...CELL_COUNTS].reverse().filter((n) => n <= Math.max(naturalFrames, 4));

  const fitK = (grid) => gridScale(grid, side);
  const overCap = (n) => loop && n / duration > FRAMERATE_CAP;

  const pick = (minK) => {
    for (const n of candidates) {
      if (overCap(n)) {
        if (frames) {
          const ok = [...CELL_COUNTS].reverse().find((c) => !overCap(c));
          throw new Error(`${n} frames over ${duration} s is ${round2(n / duration)} fps, over the ${FRAMERATE_CAP} fps cap` +
            (ok ? `; use --frames ${ok}` : "; lengthen the duration"));
        }
        if (minK === MAX_K + 1) continue;
        const msg = `${n} cells would need ${round2(n / duration)} fps, over the ${FRAMERATE_CAP} fps cap; trying fewer`;
        if (!warnings.includes(msg)) warnings.push(msg);
        continue;
      }
      const grid = Math.sqrt(n);
      const k = fitK(grid);
      if (k >= minK) return { n, grid, k };
    }
    return null;
  };

  let found = pick(2);
  let soft = false;
  if (!found && allowSoft) { found = pick(1); soft = found !== null; }
  if (!found) {
    const anyFits = candidates.some((n) => !overCap(n) && fitK(Math.sqrt(n)) >= 1);
    if (!anyFits && candidates.every((n) => !overCap(n))) {
      throw new Error(`art ${w}x${h} is too big for a flipbook (a 4-cell grid cannot hold it in ${MAX_SIDE} px)`);
    }
    if (!anyFits) throw new Error(`no flipbook fits: ${duration} s is too short for a loop at ${FRAMERATE_CAP} fps`);
    throw new Error(`art ${w}x${h} is too big for a crisp flipbook: export as sprite, or pass --allow-soft`);
  }

  const { n, grid, k } = found;
  const fps = n / duration;
  const sheet = SHEET_SIDES.find((s) => grid * (k * side + 2) <= s) ?? MAX_SIDE;
  return { grid, cells: n, k, sheet, cellPx: sheet / grid, fps, framerate: round2(Math.min(fps, FRAMERATE_CAP)), soft, warnings };
}
