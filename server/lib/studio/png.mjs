/**
 * server/lib/studio/png.mjs
 * Zero-dependency PNG encoder, a small RGBA canvas (rects, rounded rects,
 * circles, ellipses, thick lines, polygons, 5x7 bitmap text), and pixel-art
 * rendering. Used by the design tool's `sketch` action so the model can draw
 * wireframes, silhouettes, palettes, and pixel sprites without an image library.
 */
import { deflateSync } from "node:zlib";

// ── PNG encoding ────────────────────────────────────────────────────────────

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/**
 * Encode RGBA pixels as a PNG.
 * @param {number} width
 * @param {number} height
 * @param {Uint8Array|Buffer} rgba  width*height*4 bytes
 * @returns {Buffer}
 */
export function encodePng(width, height, rgba) {
  if (rgba.length !== width * height * 4) throw new Error("rgba length doesn't match width*height*4");
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Width/height of a PNG, JPEG, GIF, or WEBP buffer, or null. */
export function imageSize(buf) {
  if (!buf || buf.length < 24) return null;
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  // GIF
  if (buf.toString("ascii", 0, 3) === "GIF") return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  // WEBP (VP8 / VP8L / VP8X)
  if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    const kind = buf.toString("ascii", 12, 16);
    if (kind === "VP8X") return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
    if (kind === "VP8L") {
      const b = buf.readUInt32LE(21);
      return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
    }
    if (kind === "VP8 ") return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  }
  // JPEG: walk the segments to the first SOF marker.
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      const len = buf.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
      }
      i += 2 + len;
    }
  }
  return null;
}

/** Sniff an image MIME type from its bytes. */
export function sniffImageType(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.toString("ascii", 0, 3) === "GIF") return "image/gif";
  if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  const head = buf.toString("utf8", 0, 256).trimStart().toLowerCase();
  if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) return "image/svg+xml";
  if (buf.toString("ascii", 4, 12).includes("ftypavif")) return "image/avif";
  if (buf[0] === 0x42 && buf[1] === 0x4d) return "image/bmp";
  return null;
}

// ── colors ─────────────────────────────────────────────────────────────────

const NAMED = {
  white: "#ffffff", black: "#000000", red: "#e53935", green: "#43a047", blue: "#1e88e5",
  yellow: "#fdd835", orange: "#fb8c00", purple: "#8e24aa", pink: "#ec407a", brown: "#6d4c41",
  gray: "#9e9e9e", grey: "#9e9e9e", cyan: "#00acc1", magenta: "#d81b60", transparent: "#00000000",
};

/**
 * Parse "#rgb", "#rrggbb", "#rrggbbaa", a named color, or [r,g,b(,a)] (0-255)
 * into [r,g,b,a] bytes. Returns null when it can't.
 */
export function parseColor(input) {
  if (Array.isArray(input)) {
    const nums = input.map(Number);
    if (nums.length < 3 || nums.slice(0, 3).some((n) => !Number.isFinite(n))) return null;
    // All of r,g,b <= 1 means 0-1 floats; otherwise 0-255.
    const unit = nums.slice(0, 3).every((n) => n <= 1);
    const rgb = nums.slice(0, 3).map((n) => (unit ? n * 255 : n));
    const a = nums.length > 3 && Number.isFinite(nums[3]) ? (nums[3] <= 1 ? nums[3] * 255 : nums[3]) : 255;
    return [...rgb, a].map((n) => Math.max(0, Math.min(255, Math.round(n))));
  }
  if (typeof input !== "string") return null;
  let s = input.trim().toLowerCase();
  if (NAMED[s]) s = NAMED[s];
  const m = s.match(/^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/);
  if (!m) return null;
  let hex = m[1];
  if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
  const v = [0, 2, 4, 6].map((i) => (i < hex.length ? parseInt(hex.slice(i, i + 2), 16) : 255));
  return v;
}

// ── 5x7 bitmap font (ASCII; lowercase renders as uppercase) ─────────────────

const GLYPHS = {
  " ": [0, 0, 0, 0, 0, 0, 0], "!": [4, 4, 4, 4, 4, 0, 4], '"': [10, 10, 0, 0, 0, 0, 0],
  "#": [10, 10, 31, 10, 31, 10, 10], "$": [4, 15, 20, 14, 5, 30, 4], "%": [24, 25, 2, 4, 8, 19, 3],
  "&": [12, 18, 20, 8, 21, 18, 13], "'": [4, 4, 0, 0, 0, 0, 0], "(": [2, 4, 8, 8, 8, 4, 2],
  ")": [8, 4, 2, 2, 2, 4, 8], "*": [0, 4, 21, 14, 21, 4, 0], "+": [0, 4, 4, 31, 4, 4, 0],
  ",": [0, 0, 0, 0, 12, 4, 8], "-": [0, 0, 0, 31, 0, 0, 0], ".": [0, 0, 0, 0, 0, 12, 12],
  "/": [0, 1, 2, 4, 8, 16, 0], "0": [14, 17, 19, 21, 25, 17, 14], "1": [4, 12, 4, 4, 4, 4, 14],
  "2": [14, 17, 1, 2, 4, 8, 31], "3": [31, 2, 4, 2, 1, 17, 14], "4": [2, 6, 10, 18, 31, 2, 2],
  "5": [31, 16, 30, 1, 1, 17, 14], "6": [6, 8, 16, 30, 17, 17, 14], "7": [31, 1, 2, 4, 8, 8, 8],
  "8": [14, 17, 17, 14, 17, 17, 14], "9": [14, 17, 17, 15, 1, 2, 12], ":": [0, 12, 12, 0, 12, 12, 0],
  ";": [0, 12, 12, 0, 12, 4, 8], "<": [2, 4, 8, 16, 8, 4, 2], "=": [0, 0, 31, 0, 31, 0, 0],
  ">": [8, 4, 2, 1, 2, 4, 8], "?": [14, 17, 1, 2, 4, 0, 4], "@": [14, 17, 1, 13, 21, 21, 14],
  A: [14, 17, 17, 17, 31, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14],
  D: [28, 18, 17, 17, 17, 18, 28], E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 15], H: [17, 17, 17, 31, 17, 17, 17], I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 2, 18, 12], K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17], N: [17, 17, 25, 21, 19, 17, 17], O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16], Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4], U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4], W: [17, 17, 17, 21, 21, 21, 10], X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 17, 10, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31], "[": [14, 8, 8, 8, 8, 8, 14],
  "\\": [0, 16, 8, 4, 2, 1, 0], "]": [14, 2, 2, 2, 2, 2, 14], "^": [4, 10, 17, 0, 0, 0, 0],
  _: [0, 0, 0, 0, 0, 0, 31], "`": [8, 4, 0, 0, 0, 0, 0], "{": [2, 4, 4, 8, 4, 4, 2],
  "|": [4, 4, 4, 4, 4, 4, 4], "}": [8, 4, 4, 2, 4, 4, 8], "~": [0, 0, 8, 21, 2, 0, 0],
};
const UNKNOWN_GLYPH = [31, 17, 17, 17, 17, 17, 31];

// ── canvas ─────────────────────────────────────────────────────────────────

export class Canvas {
  constructor(width, height, background = [255, 255, 255, 255]) {
    if (!(width > 0 && height > 0)) throw new Error("canvas size must be positive");
    if (width * height > 4096 * 4096) throw new Error("canvas too large (max 4096x4096)");
    this.width = Math.round(width);
    this.height = Math.round(height);
    this.data = new Uint8Array(this.width * this.height * 4);
    const bg = background || [0, 0, 0, 0];
    for (let i = 0; i < this.data.length; i += 4) this.data.set(bg, i);
  }

  // Alpha-composite `color` over the pixel at (x, y).
  blend(x, y, color) {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (y * this.width + x) * 4;
    const a = color[3] / 255;
    if (a >= 1) { this.data.set(color, i); return; }
    if (a <= 0) return;
    const d = this.data;
    const da = d[i + 3] / 255;
    const oa = a + da * (1 - a);
    for (let c = 0; c < 3; c++) {
      d[i + c] = Math.round((color[c] * a + d[i + c] * da * (1 - a)) / (oa || 1));
    }
    d[i + 3] = Math.round(oa * 255);
  }

  fillRect(x, y, w, h, color, radius = 0) {
    const x0 = Math.max(0, Math.floor(x)), y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.ceil(x + w)), y1 = Math.min(this.height, Math.ceil(y + h));
    const r = Math.max(0, Math.min(radius, w / 2, h / 2));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        if (r > 0) {
          const cx = px + 0.5, cy = py + 0.5;
          const dx = cx < x + r ? x + r - cx : cx > x + w - r ? cx - (x + w - r) : 0;
          const dy = cy < y + r ? y + r - cy : cy > y + h - r ? cy - (y + h - r) : 0;
          if (dx * dx + dy * dy > r * r) continue;
        }
        this.blend(px, py, color);
      }
    }
  }

  strokeRect(x, y, w, h, color, width = 1, radius = 0) {
    if (radius > 0) {
      // Rounded outline: fill the ring between the outer and inner rounded rects.
      const inner = { x: x + width, y: y + width, w: w - 2 * width, h: h - 2 * width, r: Math.max(0, radius - width) };
      for (let py = Math.floor(y); py < Math.ceil(y + h); py++) {
        for (let px = Math.floor(x); px < Math.ceil(x + w); px++) {
          if (inRoundRect(px + 0.5, py + 0.5, x, y, w, h, radius) &&
              !inRoundRect(px + 0.5, py + 0.5, inner.x, inner.y, inner.w, inner.h, inner.r)) {
            this.blend(px, py, color);
          }
        }
      }
      return;
    }
    this.fillRect(x, y, w, width, color);
    this.fillRect(x, y + h - width, w, width, color);
    this.fillRect(x, y + width, width, h - 2 * width, color);
    this.fillRect(x + w - width, y + width, width, h - 2 * width, color);
  }

  fillEllipse(cx, cy, rx, ry, color) {
    for (let py = Math.floor(cy - ry); py <= Math.ceil(cy + ry); py++) {
      for (let px = Math.floor(cx - rx); px <= Math.ceil(cx + rx); px++) {
        const dx = (px + 0.5 - cx) / rx, dy = (py + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.blend(px, py, color);
      }
    }
  }

  strokeEllipse(cx, cy, rx, ry, color, width = 1) {
    const irx = Math.max(0, rx - width), iry = Math.max(0, ry - width);
    for (let py = Math.floor(cy - ry); py <= Math.ceil(cy + ry); py++) {
      for (let px = Math.floor(cx - rx); px <= Math.ceil(cx + rx); px++) {
        const fx = px + 0.5 - cx, fy = py + 0.5 - cy;
        const outer = (fx / rx) ** 2 + (fy / ry) ** 2 <= 1;
        const inner = irx > 0 && iry > 0 && (fx / irx) ** 2 + (fy / iry) ** 2 <= 1;
        if (outer && !inner) this.blend(px, py, color);
      }
    }
  }

  line(x1, y1, x2, y2, color, width = 1) {
    const r = Math.max(0.5, width / 2);
    const minX = Math.floor(Math.min(x1, x2) - r), maxX = Math.ceil(Math.max(x1, x2) + r);
    const minY = Math.floor(Math.min(y1, y2) - r), maxY = Math.ceil(Math.max(y1, y2) + r);
    const vx = x2 - x1, vy = y2 - y1;
    const len2 = vx * vx + vy * vy || 1;
    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        const cx = px + 0.5, cy = py + 0.5;
        const t = Math.max(0, Math.min(1, ((cx - x1) * vx + (cy - y1) * vy) / len2));
        const dx = cx - (x1 + t * vx), dy = cy - (y1 + t * vy);
        if (dx * dx + dy * dy <= r * r) this.blend(px, py, color);
      }
    }
  }

  fillPolygon(points, color) {
    if (!Array.isArray(points) || points.length < 3) return;
    const ys = points.map((p) => p[1]);
    const y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(this.height - 1, Math.ceil(Math.max(...ys)));
    for (let py = y0; py <= y1; py++) {
      const cy = py + 0.5;
      const xs = [];
      for (let i = 0; i < points.length; i++) {
        const [ax, ay] = points[i];
        const [bx, by] = points[(i + 1) % points.length];
        if ((ay <= cy && by > cy) || (by <= cy && ay > cy)) xs.push(ax + ((cy - ay) / (by - ay)) * (bx - ax));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (let px = Math.ceil(xs[k] - 0.5); px <= Math.floor(xs[k + 1] - 0.5); px++) this.blend(px, py, color);
      }
    }
  }

  strokePolygon(points, color, width = 1, closed = true) {
    if (!Array.isArray(points) || points.length < 2) return;
    const n = closed ? points.length : points.length - 1;
    for (let i = 0; i < n; i++) {
      const [ax, ay] = points[i];
      const [bx, by] = points[(i + 1) % points.length];
      this.line(ax, ay, bx, by, color, width);
    }
  }

  // 5x7 glyphs scaled to `size` pixels tall (rounded to whole pixels per dot).
  text(x, y, str, size, color) {
    const dot = Math.max(1, Math.round((size || 14) / 7));
    let cx = x;
    for (const ch of String(str)) {
      if (ch === "\n") { y += 9 * dot; cx = x; continue; }
      const g = GLYPHS[ch] || GLYPHS[ch.toUpperCase()] || UNKNOWN_GLYPH;
      for (let row = 0; row < 7; row++) {
        for (let col = 0; col < 5; col++) {
          if (g[row] & (16 >> col)) this.fillRect(cx + col * dot, y + row * dot, dot, dot, color);
        }
      }
      cx += 6 * dot;
    }
  }

  toPng() {
    return encodePng(this.width, this.height, this.data);
  }
}

function inRoundRect(px, py, x, y, w, h, r) {
  if (px < x || py < y || px > x + w || py > y + h) return false;
  if (r <= 0) return true;
  const dx = px < x + r ? x + r - px : px > x + w - r ? px - (x + w - r) : 0;
  const dy = py < y + r ? y + r - py : py > y + h - r ? py - (y + h - r) : 0;
  return dx * dx + dy * dy <= r * r;
}

// ── high-level renderers ───────────────────────────────────────────────────

/**
 * Pixel art: rows of palette characters → PNG scaled by `scale`.
 * ' ' and '.' are transparent unless the palette defines them.
 */
export function renderPixels(rows, palette = {}, scale = 16, background = null) {
  if (!Array.isArray(rows) || rows.length === 0) throw new Error("pixels must be a non-empty list of rows");
  const h = rows.length;
  const w = Math.max(...rows.map((r) => [...String(r)].length));
  if (w === 0) throw new Error("pixel rows are empty");
  const s = Math.max(1, Math.min(64, Math.round(scale)));
  if (w * s > 4096 || h * s > 4096) throw new Error(`${w}x${h} at scale ${s} exceeds 4096 px; lower scale`);
  const colors = {};
  const unknown = new Set();
  for (const [k, v] of Object.entries(palette || {})) {
    const c = parseColor(v);
    if (c) colors[k] = c;
  }
  const canvas = new Canvas(w * s, h * s, background ? parseColor(background) || [0, 0, 0, 0] : [0, 0, 0, 0]);
  rows.forEach((row, y) => {
    [...String(row)].forEach((ch, x) => {
      const c = colors[ch];
      if (!c) {
        if (ch !== " " && ch !== ".") unknown.add(ch);
        return;
      }
      canvas.fillRect(x * s, y * s, s, s, c);
    });
  });
  return { png: canvas.toPng(), width: w * s, height: h * s, grid: { width: w, height: h }, unknown: [...unknown] };
}

/** Vector sketch: shapes drawn in order on a width×height canvas. */
export function renderShapes(shapes, { width = 512, height = 512, background = "white" } = {}) {
  const bg = background === "transparent" ? [0, 0, 0, 0] : parseColor(background) || [255, 255, 255, 255];
  const canvas = new Canvas(width, height, bg);
  const problems = [];
  (shapes || []).forEach((s, i) => {
    const fill = s.fill !== undefined ? parseColor(s.fill) : null;
    const stroke = s.stroke !== undefined ? parseColor(s.stroke) : null;
    const lw = Number(s.width) > 0 ? Number(s.width) : 2; // stroke width
    try {
      switch (s.type) {
        case "rect": {
          const r = Number(s.r) || 0;
          if (fill) canvas.fillRect(s.x, s.y, s.w, s.h, fill, r);
          if (stroke) canvas.strokeRect(s.x, s.y, s.w, s.h, stroke, lw, r);
          if (!fill && !stroke) canvas.strokeRect(s.x, s.y, s.w, s.h, [0, 0, 0, 255], lw, r);
          break;
        }
        case "circle":
          if (fill) canvas.fillEllipse(s.x, s.y, s.r, s.r, fill);
          if (stroke || !fill) canvas.strokeEllipse(s.x, s.y, s.r, s.r, stroke || [0, 0, 0, 255], lw);
          break;
        case "ellipse":
          if (fill) canvas.fillEllipse(s.x, s.y, s.rx, s.ry, fill);
          if (stroke || !fill) canvas.strokeEllipse(s.x, s.y, s.rx, s.ry, stroke || [0, 0, 0, 255], lw);
          break;
        case "line":
          canvas.line(s.x, s.y, s.x2, s.y2, stroke || fill || [0, 0, 0, 255], lw);
          break;
        case "polygon":
          if (fill) canvas.fillPolygon(s.points, fill);
          if (stroke || !fill) canvas.strokePolygon(s.points, stroke || [0, 0, 0, 255], lw, s.closed !== false);
          break;
        case "text":
          canvas.text(s.x, s.y, s.text ?? "", s.size ?? 14, fill || stroke || [0, 0, 0, 255]);
          break;
        default:
          problems.push(`shape ${i}: unknown type ${s.type}`);
      }
    } catch (e) {
      problems.push(`shape ${i}: ${e.message}`);
    }
  });
  return { png: canvas.toPng(), width: canvas.width, height: canvas.height, problems };
}
