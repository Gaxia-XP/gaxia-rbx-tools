/**
 * server/lib/viewport-capture.mjs
 * view screenshot / diff through the plugin (StudioCaptureService): the image
 * comes from the Studio the call is routed to, so it works the same on the
 * local server and the cloud server, and never grabs another Studio window.
 *
 * `send(command, payload, timeoutMs)` reaches one Studio's plugin.
 */
import { encodePng } from "./png.mjs";
import { sanitizeRegion, toInt } from "./helpers.mjs";

// The first capture may wait for the user to allow screenshots in Studio.
export const CAPTURE_TIMEOUT_MS = 90_000;
const DIFF_WIDTH = 400;

const text = (t) => ({ type: "text", text: typeof t === "string" ? t : JSON.stringify(t) });
const fail = (r) => ({ isError: true, content: [text(r)] });

/** A plugin result that means "this plugin has no capture" (older plugin or Studio). */
export function captureUnsupported(r) {
  if (!r || !r.error) return false;
  if (r.code === "NO_CAPTURE_SERVICE") return true;
  return /unknown command|no handler|capture_viewport/i.test(String(r.error));
}

function regionPayload(region) {
  const r = sanitizeRegion(region);
  if (!r || r.width <= 0 || r.height <= 0) return undefined;
  return { x: Math.max(0, r.x), y: Math.max(0, r.y), width: r.width, height: r.height };
}

/** Ask the plugin for frames; returns the plugin's result (ok + frames, or error). */
export async function requestFrames(send, payload) {
  const r = await send("capture_viewport", payload, CAPTURE_TIMEOUT_MS);
  if (!r || r.error) return r || { error: "no answer from the plugin" };
  if (!Array.isArray(r.frames) || r.frames.length === 0) return { error: "the plugin returned no image" };
  return r;
}

/** view screenshot. Resolves to an MCP result, or { unsupported, error } when the plugin can't capture. */
export async function captureViewport(send, a = {}) {
  const maxWidth = toInt(a.max_width, 1280, { min: 16, max: 4096 });
  const r = await requestFrames(send, { format: "png", max_width: maxWidth, region: regionPayload(a.region) });
  if (r.error) return captureUnsupported(r) ? { unsupported: true, error: r.error } : fail(r);
  const f = r.frames[0];
  const info = {
    source: "plugin",
    studio: r.studio_label || undefined,
    place: r.place,
    image_width: f.width,
    image_height: f.height,
    viewport: r.source_width ? { width: r.source_width, height: r.source_height } : undefined,
    note: "Studio's 3D view only (no Explorer or toolbars), taken by the plugin in the routed Studio.",
  };
  if (a.format === "jpeg") info.format_note = "returned as PNG (Studio captures PNG)";
  return { content: [text(info), { type: "image", data: f.data, mimeType: "image/png" }] };
}

/**
 * Percent of pixels whose RGB delta (sum of |dr|+|dg|+|db|) is above threshold.
 * @param {Buffer} a RGBA
 * @param {Buffer} b RGBA
 */
export function rgbaDiff(a, b, threshold) {
  const n = Math.min(a.length, b.length) >> 2;
  let changed = 0;
  for (let i = 0; i < n; i++) {
    const o = i << 2;
    const d = Math.abs(a[o] - b[o]) + Math.abs(a[o + 1] - b[o + 1]) + Math.abs(a[o + 2] - b[o + 2]);
    if (d > threshold) changed++;
  }
  return { changed, pixels: n, percent: n ? +((changed / n) * 100).toFixed(2) : 0 };
}

/** view diff: two frames `delay_seconds` apart from the plugin, compared here. */
export async function diffViewport(send, a = {}) {
  const threshold = toInt(a.threshold, 10, { min: 0, max: 765 });
  const delay = Math.min(60, Math.max(0, Number(a.delay_seconds ?? 1) || 0));
  const r = await requestFrames(send, { format: "rgba", max_width: DIFF_WIDTH, frames: 2, delay_seconds: delay });
  if (r.error) return captureUnsupported(r) ? { unsupported: true, error: r.error } : fail(r);
  if (r.frames.length < 2) return fail({ error: "the plugin returned one frame; diff needs two" });
  const [f1, f2] = r.frames;
  const b1 = Buffer.from(f1.data, "base64");
  const b2 = Buffer.from(f2.data, "base64");
  if (f1.width !== f2.width || f1.height !== f2.height || b1.length !== f1.width * f1.height * 4 || b2.length !== b1.length) {
    return fail({ error: `frames differ in size (${f1.width}x${f1.height} vs ${f2.width}x${f2.height}); was the view resized?` });
  }
  const d = rgbaDiff(b1, b2, threshold);
  const label = r.studio_label ? ` Studio: ${r.studio_label}.` : "";
  return {
    content: [
      text(`Diff: ${d.percent}% of ${d.pixels} pixels changed over ${Math.round(delay * 1000)} ms (threshold ${threshold}, ${f1.width}x${f1.height}, Studio's 3D view).${label} Images: before, after.`),
      { type: "image", data: encodePng(f1.width, f1.height, b1).toString("base64"), mimeType: "image/png" },
      { type: "image", data: encodePng(f2.width, f2.height, b2).toString("base64"), mimeType: "image/png" },
    ],
  };
}
