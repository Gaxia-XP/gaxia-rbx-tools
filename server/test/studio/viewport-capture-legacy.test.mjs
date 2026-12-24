import { test } from "node:test";
import assert from "node:assert/strict";
import { zstdCompressSync } from "node:zlib";
import { requestFrames } from "../../lib/studio/viewport-capture.mjs";

// The plugin's older route sends zstd-packed RGBA frames.
const frame = (w, h, fill) => {
  const raw = Buffer.alloc(w * h * 4, fill);
  return { width: w, height: h, encoding: "rgba-zstd", data: zstdCompressSync(raw).toString("base64"), t: 0, capture_ms: 5 };
};

test("legacy capture frames are unpacked to PNG", async () => {
  const send = async () => ({ ok: true, format: "rgba-zstd", frames: [frame(4, 3, 200)] });
  const r = await requestFrames(send, { format: "png" });
  assert.equal(r.format, "png");
  const png = Buffer.from(r.frames[0].data, "base64");
  assert.deepEqual([...png.subarray(1, 4)], [0x50, 0x4e, 0x47]);
  assert.equal(r.frames[0].width, 4);
});

test("legacy capture frames are unpacked to raw RGBA for diff", async () => {
  const send = async () => ({ ok: true, format: "rgba-zstd", frames: [frame(2, 2, 7), frame(2, 2, 9)] });
  const r = await requestFrames(send, { format: "rgba" });
  assert.equal(Buffer.from(r.frames[1].data, "base64").length, 16);
  assert.equal(Buffer.from(r.frames[1].data, "base64")[0], 9);
});

test("a frame whose pixels don't match its size is refused", async () => {
  const bad = { ...frame(2, 2, 1), width: 3 };
  const r = await requestFrames(async () => ({ ok: true, format: "rgba-zstd", frames: [bad] }), { format: "png" });
  assert.match(r.error, /doesn't match/);
});
