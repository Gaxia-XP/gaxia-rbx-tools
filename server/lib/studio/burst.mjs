/**
 * server/lib/studio/burst.mjs
 * view screenshot with `frames` > 1: the plugin takes a quick burst of PNG
 * frames, and this turns them into
 *  - a contact sheet: every frame in one grid image, each labelled with its
 *    time from the first frame, for the agent (an agent sees only a GIF's first
 *    frame), and
 *  - an animated GIF for the person to watch or share.
 * Pure JS, no dependencies: a small PNG decoder (8-bit RGB/RGBA, what Studio
 * writes), and a GIF89a encoder with one shared palette and LZW.
 */
import { inflateSync } from "node:zlib";
import { Canvas } from "./png.mjs";

// ── PNG decode ─────────────────────────────────────────────────────────────

const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Decode an 8-bit, non-interlaced PNG (gray, RGB, gray+alpha, RGBA, or palette) to RGBA. It refuses a gray or RGB one with a clear colour (tRNS). */
export function decodePng(buf) {
  if (!Buffer.isBuffer(buf)) buf = Buffer.from(buf);
  if (buf.length < 33 || !buf.subarray(0, 8).equals(SIG)) throw new Error("not a PNG");
  let off = 8;
  let width = 0, height = 0, depth = 0, color = 0, interlace = 0;
  let palette = null, trns = null;
  const idat = [];
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("latin1", off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    off += 12 + len;
    if (type === "IHDR") {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      depth = data[8]; color = data[9]; interlace = data[12];
    } else if (type === "PLTE") palette = data;
    else if (type === "tRNS") trns = data;
    else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
  }
  if (!width || !height) throw new Error("PNG has no size");
  if (depth !== 8 || interlace !== 0) throw new Error(`PNG kind not supported (depth ${depth}, interlace ${interlace})`);
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color];
  if (!channels) throw new Error(`PNG color type ${color} not supported`);
  if (trns && (color === 0 || color === 2)) throw new Error("PNG with a clear colour (tRNS) not supported");
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  if (raw.length < (stride + 1) * height) throw new Error("PNG data is short");
  const px = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const v = raw[src + x];
      const a = x >= channels ? px[dst + x - channels] : 0;
      const b = y > 0 ? px[dst - stride + x] : 0;
      const c = x >= channels && y > 0 ? px[dst - stride + x - channels] : 0;
      let p;
      switch (filter) {
        case 0: p = v; break;
        case 1: p = v + a; break;
        case 2: p = v + b; break;
        case 3: p = v + ((a + b) >> 1); break;
        case 4: {
          const q = a + b - c;
          const pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c);
          p = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
          break;
        }
        default: throw new Error(`PNG filter ${filter} not supported`);
      }
      px[dst + x] = p & 255;
    }
  }
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0, j = 0; i < width * height; i++, j += channels) {
    const o = i * 4;
    if (color === 6) { rgba[o] = px[j]; rgba[o + 1] = px[j + 1]; rgba[o + 2] = px[j + 2]; rgba[o + 3] = px[j + 3]; }
    else if (color === 2) { rgba[o] = px[j]; rgba[o + 1] = px[j + 1]; rgba[o + 2] = px[j + 2]; rgba[o + 3] = 255; }
    else if (color === 0) { rgba[o] = rgba[o + 1] = rgba[o + 2] = px[j]; rgba[o + 3] = 255; }
    else if (color === 4) { rgba[o] = rgba[o + 1] = rgba[o + 2] = px[j]; rgba[o + 3] = px[j + 1]; }
    else {
      const k = px[j];
      rgba[o] = palette?.[k * 3] ?? 0; rgba[o + 1] = palette?.[k * 3 + 1] ?? 0; rgba[o + 2] = palette?.[k * 3 + 2] ?? 0;
      rgba[o + 3] = trns && k < trns.length ? trns[k] : 255;
    }
  }
  return { width, height, data: rgba };
}

/** Nearest-neighbour resize of an RGBA image. */
export function resizeRgba(img, width, height) {
  if (img.width === width && img.height === height) return img;
  const out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const sy = Math.min(img.height - 1, Math.floor(((y + 0.5) * img.height) / height));
    for (let x = 0; x < width; x++) {
      const sx = Math.min(img.width - 1, Math.floor(((x + 0.5) * img.width) / width));
      out.set(img.data.subarray((sy * img.width + sx) * 4, (sy * img.width + sx) * 4 + 4), (y * width + x) * 4);
    }
  }
  return { width, height, data: out };
}

// ── contact sheet ──────────────────────────────────────────────────────────

const fmtTime = (t) => `+${(Math.round((Number(t) || 0) * 100) / 100).toFixed(2)}S`;

/**
 * All frames in one grid, each with "#n +0.25S" on a dark band above it.
 * frames: [{ width, height, data: RGBA, t }]. Returns a Canvas.
 */
export function contactSheet(frames, { cols, maxWidth = 1600 } = {}) {
  if (!frames.length) throw new Error("no frames");
  const n = frames.length;
  const c = Math.max(1, Math.min(n, cols ?? (n <= 4 ? n : n <= 9 ? 3 : 4)));
  const rows = Math.ceil(n / c);
  const gap = 4, band = 20;
  let cellW = frames[0].width, cellH = frames[0].height;
  const fit = Math.floor((maxWidth - gap * (c + 1)) / c);
  if (cellW > fit) { cellH = Math.max(1, Math.round((cellH * fit) / cellW)); cellW = fit; }
  const sheet = new Canvas(gap + c * (cellW + gap), gap + rows * (cellH + band + gap), [24, 24, 28, 255]);
  frames.forEach((f, i) => {
    const x0 = gap + (i % c) * (cellW + gap);
    const y0 = gap + Math.floor(i / c) * (cellH + band + gap);
    sheet.text(x0 + 3, y0 + 3, `#${i + 1} ${fmtTime(f.t)}`, 14, [255, 230, 120, 255]);
    const img = resizeRgba(f, cellW, cellH);
    for (let y = 0; y < cellH; y++) {
      sheet.data.set(img.data.subarray(y * cellW * 4, (y + 1) * cellW * 4), ((y0 + band + y) * sheet.width + x0) * 4);
    }
  });
  return sheet;
}

// ── GIF encode ─────────────────────────────────────────────────────────────

/** One 256-colour palette for all frames: the most common 15-bit colours, averaged. */
function buildPalette(frames) {
  const count = new Uint32Array(32768);
  const sum = new Float64Array(32768 * 3);
  for (const f of frames) {
    const d = f.data;
    const step = Math.max(1, Math.floor((f.width * f.height) / 60000));
    for (let i = 0; i < f.width * f.height; i += step) {
      const o = i * 4;
      const k = ((d[o] >> 3) << 10) | ((d[o + 1] >> 3) << 5) | (d[o + 2] >> 3);
      count[k]++; sum[k * 3] += d[o]; sum[k * 3 + 1] += d[o + 1]; sum[k * 3 + 2] += d[o + 2];
    }
  }
  const used = [];
  for (let k = 0; k < 32768; k++) if (count[k]) used.push(k);
  used.sort((a, b) => count[b] - count[a]);
  const top = used.slice(0, 256);
  const pal = top.map((k) => [sum[k * 3] / count[k], sum[k * 3 + 1] / count[k], sum[k * 3 + 2] / count[k]].map(Math.round));
  while (pal.length < 2) pal.push([0, 0, 0]);
  // every 15-bit colour -> its nearest palette entry
  const map = new Uint8Array(32768);
  for (let k = 0; k < 32768; k++) {
    const r = ((k >> 10) << 3) + 4, g = (((k >> 5) & 31) << 3) + 4, b = ((k & 31) << 3) + 4;
    let best = 0, bd = Infinity;
    for (let p = 0; p < pal.length; p++) {
      const dr = pal[p][0] - r, dg = pal[p][1] - g, db = pal[p][2] - b;
      const dist = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
      if (dist < bd) { bd = dist; best = p; if (dist === 0) break; }
    }
    map[k] = best;
  }
  return { pal, map };
}

function lzw(indices, minCode) {
  const out = [];
  let cur = 0, bits = 0;
  const clear = 1 << minCode, eoi = clear + 1;
  let size = minCode + 1;
  let next = eoi + 1;
  let dict = new Map();
  const emit = (code) => {
    cur |= code << bits; bits += size;
    while (bits >= 8) { out.push(cur & 255); cur >>>= 8; bits -= 8; }
  };
  emit(clear);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = prefix * 256 + k;
    const hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    emit(prefix);
    if (next < 4096) {
      dict.set(key, next++);
      if (next > 1 << size && size < 12) size++;
    } else {
      emit(clear);
      dict = new Map(); size = minCode + 1; next = eoi + 1;
    }
    prefix = k;
  }
  emit(prefix);
  emit(eoi);
  if (bits > 0) out.push(cur & 255);
  return Buffer.from(out);
}

/**
 * Animated GIF from same-size RGBA frames. delaysMs: per-frame display time.
 * Loops forever. Returns a Buffer.
 */
export function encodeGif(frames, delaysMs) {
  if (!frames.length) throw new Error("no frames");
  const { width, height } = frames[0];
  const { pal, map } = buildPalette(frames);
  let bitsPer = 1;
  while (1 << bitsPer < pal.length) bitsPer++;
  const tableSize = 1 << bitsPer;
  const parts = [];
  const head = Buffer.alloc(13);
  head.write("GIF89a", 0, "latin1");
  head.writeUInt16LE(width, 6); head.writeUInt16LE(height, 8);
  head[10] = 0x80 | ((bitsPer - 1) << 4) | (bitsPer - 1);
  parts.push(head);
  const table = Buffer.alloc(tableSize * 3);
  pal.forEach((c, i) => { table[i * 3] = c[0]; table[i * 3 + 1] = c[1]; table[i * 3 + 2] = c[2]; });
  parts.push(table);
  parts.push(Buffer.from([0x21, 0xff, 0x0b, ...Buffer.from("NETSCAPE2.0", "latin1"), 0x03, 0x01, 0x00, 0x00, 0x00]));
  const minCode = Math.max(2, bitsPer);
  frames.forEach((f0, i) => {
    const f = resizeRgba(f0, width, height);
    const cs = Math.max(2, Math.round((delaysMs[i] ?? 100) / 10));
    parts.push(Buffer.from([0x21, 0xf9, 0x04, 0x04, cs & 255, cs >> 8, 0x00, 0x00]));
    const desc = Buffer.alloc(10);
    desc[0] = 0x2c; desc.writeUInt16LE(width, 5); desc.writeUInt16LE(height, 7);
    parts.push(desc);
    const idx = new Uint8Array(width * height);
    const d = f.data;
    for (let p = 0; p < idx.length; p++) {
      const o = p * 4;
      idx[p] = map[((d[o] >> 3) << 10) | ((d[o + 1] >> 3) << 5) | (d[o + 2] >> 3)];
    }
    const data = lzw(idx, minCode);
    parts.push(Buffer.from([minCode]));
    for (let o = 0; o < data.length; o += 255) {
      const chunk = data.subarray(o, o + 255);
      parts.push(Buffer.from([chunk.length]), chunk);
    }
    parts.push(Buffer.from([0]));
  });
  parts.push(Buffer.from([0x3b]));
  return Buffer.concat(parts);
}

/**
 * Plugin frames (base64 PNG, with t seconds) -> { sheetPng, gif, timing }.
 * Each GIF frame shows until the next frame's time (the last one as long as
 * the average gap), so the GIF plays at real speed.
 */
export function buildBurst(pluginFrames) {
  const frames = pluginFrames.map((f, i) => ({ ...decodePng(Buffer.from(f.data, "base64")), t: Number(f.t ?? i * 0.25) || 0 }));
  const times = frames.map((f) => f.t);
  const gaps = times.slice(1).map((t, i) => Math.max(0.02, t - times[i]));
  const avg = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 0.25;
  const delaysMs = frames.map((_, i) => Math.round((gaps[i] ?? avg) * 1000));
  const sheet = contactSheet(frames);
  const gif = encodeGif(frames, delaysMs);
  const capture = pluginFrames.map((f) => Number(f.capture_ms)).filter(Number.isFinite);
  return {
    sheetPng: sheet.toPng(),
    sheet: { width: sheet.width, height: sheet.height },
    gif,
    timing: {
      frames: frames.length,
      times: times.map((t) => Math.round(t * 1000) / 1000),
      span_s: Math.round((times[times.length - 1] - times[0]) * 1000) / 1000,
      avg_gap_s: Math.round(avg * 1000) / 1000,
      capture_ms_avg: capture.length ? Math.round(capture.reduce((a, b) => a + b, 0) / capture.length) : undefined,
    },
  };
}
