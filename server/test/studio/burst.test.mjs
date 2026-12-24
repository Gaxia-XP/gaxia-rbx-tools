// view screenshot bursts: PNG frames from the plugin become a labelled contact
// sheet (for the agent) and an animated GIF (for the person).
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { encodePng } from "../../lib/studio/png.mjs";
import { decodePng, encodeGif, buildBurst, contactSheet } from "../../lib/studio/burst.mjs";
import { captureViewport, BURST_MAX } from "../../lib/studio/viewport-capture.mjs";

function frame(w, h, f) {
  const d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4;
    d.set([(x * 255 / w) | 0, (y * 255 / h) | 0, (f * 30) & 255, 255], o);
  }
  return d;
}

test("decodePng reads what encodePng wrote, filters and all", () => {
  const d = frame(37, 11, 3);
  const back = decodePng(encodePng(37, 11, d));
  assert.equal(back.width, 37);
  assert.deepEqual(Buffer.from(back.data), Buffer.from(d));
});

test("decodePng handles every row filter and RGB input", () => {
  // 3x5 RGB rows, one per filter type 0-4, each row's bytes chosen so the filter matters
  const w = 3, h = 5, rows = [];
  const want = [];
  let prev = new Uint8Array(w * 3);
  for (let y = 0; y < h; y++) {
    const cur = Uint8Array.from({ length: w * 3 }, (_, i) => (y * 40 + i * 17) & 255);
    const out = new Uint8Array(w * 3);
    for (let i = 0; i < w * 3; i++) {
      const a = i >= 3 ? cur[i - 3] : 0, b = prev[i], c = i >= 3 ? prev[i - 3] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][y];
      out[i] = (cur[i] - pred) & 255;
    }
    rows.push(Buffer.from([y]), Buffer.from(out));
    for (let x = 0; x < w; x++) want.push(cur[x * 3], cur[x * 3 + 1], cur[x * 3 + 2], 255);
    prev = cur;
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    return Buffer.concat([len, Buffer.from(type, "latin1"), data, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
  assert.deepEqual([...decodePng(png).data], want);
  assert.throws(() => decodePng(Buffer.from("nope")), /not a PNG/);
});

test("encodeGif writes a looping GIF89a with one image per frame", () => {
  const frames = [0, 1, 2].map((f) => ({ width: 20, height: 10, data: frame(20, 10, f) }));
  const gif = encodeGif(frames, [100, 100, 250]);
  assert.equal(gif.toString("latin1", 0, 6), "GIF89a");
  assert.equal(gif.readUInt16LE(6), 20);
  assert.equal(gif[gif.length - 1], 0x3b);
  assert.ok(gif.includes(Buffer.from("NETSCAPE2.0", "latin1")));
  let images = 0;
  for (let i = 0; i < gif.length - 3; i++) if (gif[i] === 0x21 && gif[i + 1] === 0xf9 && gif[i + 2] === 0x04) images++;
  assert.equal(images, 3);
});

test("buildBurst: sheet has every frame; GIF delays follow the real times", () => {
  const pf = [0, 0.2, 0.45].map((t, i) => ({ width: 40, height: 20, t, capture_ms: 30 + i, data: encodePng(40, 20, frame(40, 20, i)).toString("base64") }));
  const b = buildBurst(pf);
  assert.equal(b.timing.frames, 3);
  assert.deepEqual(b.timing.times, [0, 0.2, 0.45]);
  assert.equal(b.timing.capture_ms_avg, 31);
  assert.equal(b.sheetPng.toString("latin1", 1, 4), "PNG");
  assert.ok(b.sheet.width > 3 * 40);
  const sheet = contactSheet(pf.map((f, i) => ({ width: 40, height: 20, data: frame(40, 20, i), t: f.t })), { cols: 2 });
  assert.equal(sheet.width, 4 + 2 * 44);
});

test("screenshot with frames asks for a burst and returns a sheet and a GIF", async () => {
  const calls = [];
  const send = async (command, payload) => {
    calls.push({ command, payload });
    const frames = Array.from({ length: payload.frames }, (_, i) => ({ width: 16, height: 8, t: i * 0.3, capture_ms: 20, data: encodePng(16, 8, frame(16, 8, i)).toString("base64") }));
    return { ok: true, format: "png", frames, source_width: 800, source_height: 400, place: "P" };
  };
  let saved = null;
  const r = await captureViewport(send, { frames: 99, interval: 0.3 }, { saveGif: (buf) => { saved = buf; return { file: "x.gif" }; } });
  assert.equal(calls[0].payload.frames, BURST_MAX);
  assert.equal(calls[0].payload.interval, 0.3);
  assert.equal(calls[0].payload.max_width, 400);
  assert.deepEqual(r.content.slice(1).map((c) => c.mimeType), ["image/png", "image/gif"]);
  const info = JSON.parse(r.content[0].text);
  assert.equal(info.burst.frames, BURST_MAX);
  assert.deepEqual(info.gif, { file: "x.gif" });
  assert.equal(saved.toString("latin1", 0, 3), "GIF");
  // one frame stays a plain screenshot
  const one = await captureViewport(async () => ({ ok: true, frames: [{ width: 1, height: 1, data: "AA==" }] }), { frames: 1 });
  assert.equal(one.content.length, 2);
});
