import { test } from "node:test";
import assert from "node:assert/strict";
import { burstGifSaver, captureViewport, diffViewport, captureUnsupported, inPlayNote, rgbaDiff } from "../../lib/studio/viewport-capture.mjs";

const sendOf = (answer) => {
  const calls = [];
  const send = async (command, payload, timeoutMs) => { calls.push({ command, payload, timeoutMs }); return answer(command, payload); };
  return { send, calls };
};

test("screenshot asks the plugin for a PNG of its 3D view and passes the crop", async () => {
  const { send, calls } = sendOf(() => ({ ok: true, format: "png", frames: [{ width: 4, height: 2, data: "AAAA" }], studio_label: "Place1 #ab12" }));
  const r = await captureViewport(send, { max_width: 640, region: { x: -5, y: 3, width: 100, height: 50 }, format: "jpeg" });
  assert.equal(calls[0].command, "capture_viewport");
  assert.deepEqual(calls[0].payload, { format: "png", max_width: 640, region: { x: 0, y: 3, width: 100, height: 50 } });
  assert.ok(calls[0].timeoutMs >= 60_000, "time for Studio's permission prompt");
  assert.equal(r.content[1].mimeType, "image/png");
  const info = JSON.parse(r.content[0].text);
  assert.equal(info.source, "plugin");
  assert.equal(info.studio, "Place1 #ab12");
  assert.match(info.format_note, /PNG/);
});

test("a screenshot the plugin shrank says so", async () => {
  const frames = [{ width: 980, height: 551, data: "AAAA" }];
  const info = async (extra) => JSON.parse((await captureViewport(sendOf(() => ({ ok: true, format: "png", frames, ...extra })).send, {})).content[0].text);
  assert.match((await info({ fitted: true })).note, /Shrunk from 1280 px wide.*region/);
  assert.doesNotMatch((await info({})).note, /Shrunk/);
});

test("an older plugin or Studio counts as unsupported; a denied capture is an error", async () => {
  assert.ok(captureUnsupported({ error: "unknown command: capture_viewport" }));
  assert.ok(captureUnsupported({ error: "x", code: "NO_CAPTURE_SERVICE" }));
  assert.ok(!captureUnsupported({ error: "denied", code: "CAPTURE_DENIED" }));
  const old = await captureViewport(sendOf(() => ({ error: "unknown command: capture_viewport" })).send, {});
  assert.equal(old.unsupported, true);
  const denied = await captureViewport(sendOf(() => ({ error: "Studio did not allow", code: "CAPTURE_DENIED" })).send, {});
  assert.equal(denied.isError, true);
  assert.match(denied.content[0].text, /did not allow/);
});

test("in a play test the window capture stands in, and says what it is", async () => {
  const inPlayAnswer = () => ({ error: "Studio gave the plugin no screenshot", code: "CAPTURE_IN_PLAY" });
  const shot = { content: [{ type: "text", text: "window" }] };
  for (const [name, call] of [
    ["screenshot", (opts) => captureViewport(sendOf(inPlayAnswer).send, {}, opts)],
    ["burst", (opts) => captureViewport(sendOf(inPlayAnswer).send, { frames: 4 }, opts)],
    ["diff", (opts) => diffViewport(sendOf(inPlayAnswer).send, {}, opts)],
  ]) {
    assert.equal(await call({ inPlay: async () => shot }), shot, name);
    const cloud = await call({});
    assert.equal(cloud.isError, true, `${name}: nothing stands in on the cloud`);
    assert.equal(cloud.unsupported, undefined, `${name}: not an old plugin`);
    const broken = await call({ inPlay: async () => { throw new Error("no Studio window"); } });
    assert.match(broken.content[0].text, /CAPTURE_IN_PLAY.*no Studio window/, name);
  }
  // other errors never reach it
  const denied = await captureViewport(sendOf(() => ({ error: "denied", code: "CAPTURE_DENIED" })).send, {}, { inPlay: async () => shot });
  assert.equal(denied.isError, true);
  assert.match(inPlayNote({}), /whole Studio window.*Tell the user.*`gui`/);
  assert.doesNotMatch(inPlayNote({}), /burst|region/);
  assert.match(inPlayNote({ frames: 4, region: { x: 0 } }), /one still instead of the burst and without `region`/);
});

test("diff compares two RGBA frames and returns them as PNGs", async () => {
  const px = (...v) => Buffer.from(v).toString("base64");
  const { send, calls } = sendOf(() => ({
    ok: true, format: "rgba",
    frames: [{ width: 2, height: 1, data: px(0, 0, 0, 255, 10, 10, 10, 255) }, { width: 2, height: 1, data: px(0, 0, 0, 255, 200, 10, 10, 255) }],
  }));
  const r = await diffViewport(send, { delay_seconds: 0.5, threshold: 20 });
  assert.deepEqual(calls[0].payload, { format: "rgba", max_width: 400, frames: 2, delay_seconds: 0.5 });
  assert.match(r.content[0].text, /50% of 2 pixels changed over 500 ms/);
  assert.equal(r.content[1].mimeType, "image/png");
  assert.equal(Buffer.from(r.content[1].data, "base64").subarray(1, 4).toString(), "PNG");
  assert.deepEqual(rgbaDiff(Buffer.alloc(8), Buffer.alloc(8), 0), { changed: 0, pixels: 2, percent: 0 });
});

test("diff refuses frames of different sizes", async () => {
  const f = (w) => ({ width: w, height: 1, data: Buffer.alloc(w * 4).toString("base64") });
  const r = await diffViewport(sendOf(() => ({ ok: true, frames: [f(2), f(3)] })).send, {});
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /differ in size/);
});

test("a cloud session's burst GIF isn't saved on the PC (the cloud keeps its own copy); a local session's is", () => {
  const save = () => ({ file: "x.gif" });
  assert.equal(burstGifSaver(save, { ROBLOX_MCP_SESSION_KIND: "cloud" }), undefined);
  assert.equal(burstGifSaver(save, {}), save);
  assert.equal(burstGifSaver(save, { ROBLOX_MCP_SESSION_KIND: "other" }), save);
});
