/**
 * server/lib/studio/viewport-capture.mjs
 * view screenshot / diff through the plugin (StudioCaptureService): the image
 * comes from the Studio the call is routed to, so it works the same on the
 * local server and the cloud server, and never grabs another Studio window.
 *
 * `send(command, payload, timeoutMs)` reaches one Studio's plugin.
 */
import { zstdDecompressSync } from "node:zlib";
import { encodePng } from "./png.mjs";
import { buildBurst } from "./burst.mjs";
import { sanitizeRegion, toInt } from "../helpers.mjs";

// The first capture may wait for the user to allow screenshots in Studio.
export const CAPTURE_TIMEOUT_MS = 90_000;
const DIFF_WIDTH = 400;
export const BURST_MAX = 16;
export const BURST_INTERVAL = 0.25; // seconds between frame starts, by default
const BURST_WIDTH = 400; // small frames keep the upload and the sheet light

const text = (t) => ({ type: "text", text: typeof t === "string" ? t : JSON.stringify(t) });
const fail = (r) => ({ isError: true, content: [text(r)] });

/** A plugin result that means "this plugin has no capture" (older plugin or Studio). */
export function captureUnsupported(r) {
  if (!r || !r.error) return false;
  if (r.code === "NO_CAPTURE_SERVICE") return true;
  return /unknown command|no handler|capture_viewport/i.test(String(r.error));
}

/**
 * The result for a failed capture. While a play test runs, some Studio versions give
 * plugins no view (CAPTURE_IN_PLAY): `opts.inPlay()`, if given, resolves to another
 * capture (the local server's window capture) and is used instead.
 */
async function captureProblem(r, opts) {
  if (captureUnsupported(r)) return { unsupported: true, error: r.error };
  if (r.code !== "CAPTURE_IN_PLAY" || typeof opts.inPlay !== "function") return fail(r);
  try { return await opts.inPlay(); } catch (e) { return fail({ ...r, window_error: e.message }); }
}

/** What the window capture that stands in for a play test's view must say about itself. */
export function inPlayNote(a = {}) {
  const lost = [a.frames > 1 && "one still instead of the burst", a.region && "without `region`, which is in game-view pixels"].filter(Boolean);
  return "This is the whole Studio window (source \"window\"), not the game view alone: this Studio gives plugins no view while a play test runs."
    + (lost.length ? ` It is ${lost.join(" and ")}.` : "")
    + " Tell the user which capture you used. Its pixels are not the game view's: aim playtest input with `gui`, not with x/y read off this picture.";
}

function regionPayload(region) {
  const r = sanitizeRegion(region);
  if (!r || r.width <= 0 || r.height <= 0) return undefined;
  return { x: Math.max(0, r.x), y: Math.max(0, r.y), width: r.width, height: r.height };
}

/** Ask the plugin for frames; returns the plugin's result (ok + frames, or error). Any command that answers with frames will do. */
export async function requestFrames(send, payload, { command = "capture_viewport", timeoutMs = CAPTURE_TIMEOUT_MS } = {}) {
  const r = await send(command, payload, timeoutMs);
  if (!r || r.error) return r || { error: "no answer from the plugin" };
  if (!Array.isArray(r.frames) || r.frames.length === 0) return { error: "the plugin returned no image" };
  if (r.format === "rgba-zstd") return unpackFrames(r, payload.format === "rgba" ? "rgba" : "png");
  return r;
}

/**
 * The plugin's older route (CaptureService + EditableImage) sends zstd-packed
 * RGBA; turn each frame into what the caller asked for (PNG or raw RGBA).
 */
export function unpackFrames(r, want) {
  if (typeof zstdDecompressSync !== "function") return { error: "this server's Node can't unpack the screenshot (needs zstd, Node 22.15+)" };
  const frames = [];
  for (const f of r.frames) {
    let raw;
    try { raw = zstdDecompressSync(Buffer.from(String(f.data || ""), "base64")); } catch (e) {
      return { error: `could not unpack the screenshot: ${e.message}` };
    }
    if (raw.length !== f.width * f.height * 4) return { error: "the screenshot's size doesn't match its pixels" };
    const data = want === "rgba" ? raw.toString("base64") : encodePng(f.width, f.height, raw).toString("base64");
    frames.push({ ...f, encoding: undefined, data });
  }
  return { ...r, format: want, frames };
}

/** view screenshot. Resolves to an MCP result, or { unsupported, error } when the plugin can't capture. */
export async function captureViewport(send, a = {}, opts = {}) {
  const frames = toInt(a.frames, 1, { min: 1, max: BURST_MAX });
  if (frames > 1) return burstViewport(send, { ...a, frames }, opts);
  const maxWidth = toInt(a.max_width, 1280, { min: 16, max: 4096 });
  const r = await requestFrames(send, { format: "png", max_width: maxWidth, region: regionPayload(a.region) });
  if (r.error) return captureProblem(r, opts);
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
  if (r.fitted) info.note += ` Shrunk from ${maxWidth} px wide to fit what Studio can send (1 MB); pass \`region\` to see a part in detail.`;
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
export async function diffViewport(send, a = {}, opts = {}) {
  const threshold = toInt(a.threshold, 10, { min: 0, max: 765 });
  const delay = Math.min(60, Math.max(0, Number(a.delay_seconds ?? 1) || 0));
  const r = await requestFrames(send, { format: "rgba", max_width: DIFF_WIDTH, frames: 2, delay_seconds: delay });
  if (r.error) return captureProblem(r, opts);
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

/**
 * The saveGif a session uses: none for a cloud session's child (the cloud keeps its own
 * copy, and a remote caller mustn't fill the PC's temp folder), else `saveGif`.
 */
export function burstGifSaver(saveGif, env = process.env) {
  return env.ROBLOX_MCP_SESSION_KIND === "cloud" ? undefined : saveGif;
}

/**
 * view screenshot with frames 2-16: a burst from the plugin, returned as one
 * contact sheet (every frame, labelled with its time) for the agent, and an
 * animated GIF for the person. `opts.saveGif(buffer)` may store the GIF and
 * return where (a file path or a link); its answer goes in the info.
 */
export async function burstViewport(send, a = {}, opts = {}) {
  const frames = toInt(a.frames, 8, { min: 2, max: BURST_MAX });
  const interval = Math.min(5, Math.max(0, Number(a.interval ?? BURST_INTERVAL) || 0));
  const maxWidth = toInt(a.max_width, BURST_WIDTH, { min: 16, max: 800 });
  const r = await requestFrames(send, { format: "png", max_width: maxWidth, region: regionPayload(a.region), frames, interval });
  if (r.error) return captureProblem(r, opts);
  let b;
  try {
    b = buildBurst(r.frames);
  } catch (e) {
    return fail({ error: `could not build the burst: ${e.message}` });
  }
  let gifSaved;
  if (typeof opts.saveGif === "function") {
    try { gifSaved = await opts.saveGif(b.gif); } catch { gifSaved = undefined; }
  }
  const info = {
    source: "plugin",
    studio: r.studio_label || undefined,
    place: r.place,
    burst: { ...b.timing, asked_interval_s: interval },
    frame_width: r.frames[0].width,
    frame_height: r.frames[0].height,
    viewport: r.source_width ? { width: r.source_width, height: r.source_height } : undefined,
    gif: gifSaved ?? undefined,
    note: "Images: a contact sheet (every frame, labelled #n +seconds from the first), then the animated GIF (you see only its first frame; it is for the person).",
  };
  if (r.frames.length < frames) info.warning = `asked for ${frames} frames, got ${r.frames.length}`;
  return {
    content: [
      text(info),
      { type: "image", data: b.sheetPng.toString("base64"), mimeType: "image/png" },
      { type: "image", data: b.gif.toString("base64"), mimeType: "image/gif" },
    ],
  };
}
