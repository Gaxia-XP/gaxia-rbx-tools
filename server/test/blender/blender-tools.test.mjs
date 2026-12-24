import { test } from "node:test";
import assert from "node:assert/strict";
import { BLENDER_TOOLS, BLENDER_TOOL_NAMES, validateBlenderCall, blenderTimeoutMs } from "../../../blender/tools.mjs";
import { toContent, addonIgnored } from "../../../blender/lib/result.mjs";

test("the Blender server exposes 7 action-based tools", () => {
  assert.deepEqual([...BLENDER_TOOL_NAMES], [
    "blender_scene", "blender_model", "blender_material", "blender_animation", "blender_view", "blender_export", "blender_python",
  ]);
  for (const t of BLENDER_TOOLS) {
    if (t.name === "blender_python") {
      assert.deepEqual(t.inputSchema.required, ["code"]);
    } else {
      assert.deepEqual(t.inputSchema.required, ["action"]);
      assert.ok(t.inputSchema.properties.action.enum.length > 1);
    }
  }
  // Refused surface stays absent.
  for (const banned of ["blender_sculpt", "blender_exec", "blender_mode_set", "blender_preferences"]) {
    assert.ok(!BLENDER_TOOL_NAMES.has(banned));
  }
});

test("validateBlenderCall accepts complete calls", () => {
  const ok = [
    ["blender_scene", { action: "status" }],
    ["blender_scene", { action: "transform", name: "Box", size: [1, 2, 3] }],
    ["blender_scene", { action: "clear", confirm: true }],
    ["blender_scene", { action: "parent", name: "Rig", parent: "" }],
    ["blender_model", { action: "primitive", kind: "cube" }],
    ["blender_model", { action: "voxels", layers: [["a"]], palette: { a: "#fff" } }],
    ["blender_material", { action: "set", name: "Box", color: "#ff0000" }],
    ["blender_animation", { action: "armature", name: "Rig", template: "r15" }],
    ["blender_animation", { action: "keyframe", frame: 1, objects: { Box: { location: [0, 0, 1] } } }],
    ["blender_view", { action: "render" }],
    ["blender_export", { action: "export", names: ["Box"], path: "box.glb" }],
    ["blender_python", { code: "print(1)" }],
  ];
  for (const [tool, args] of ok) assert.equal(validateBlenderCall(tool, args), null, `${tool} ${args.action}`);
});

test("validateBlenderCall names what's missing", () => {
  const bad = [
    ["blender_nope", {}, /unknown tool/],
    ["blender_scene", {}, /missing `action` \(status, list/],
    ["blender_scene", { action: "fly" }, /unknown action `fly`/],
    ["blender_scene", { action: "rename", name: "A" }, /missing `new_name`/],
    ["blender_scene", { action: "clear" }, /missing `confirm`/],
    ["blender_scene", { action: "parent", name: "Rig" }, /missing `parent`/],
    ["blender_scene", { action: "parent", name: "Rig", parent: null }, /missing `parent`/],
    ["blender_scene", { action: "rename", name: "A", new_name: "" }, /missing `new_name`/],
    ["blender_scene", { action: "clear", confirm: "yes" }, /confirm: true/],
    ["blender_model", { action: "voxels", palette: { a: "#fff" } }, /missing `grid` or `layers`/],
    ["blender_model", { action: "boolean", name: "A", op: "union", cutters: [] }, /missing `cutters`/],
    ["blender_animation", { action: "keyframe", frame: 3 }, /`bones` or `objects`/],
    ["blender_python", {}, /missing `code`/],
    ["blender_view", { action: "render", resolution: "big" }, /`resolution` must be a number/],
    ["blender_view", { action: "render", views: ["front"], resolution: null }, /`resolution` must be a number/],
  ];
  for (const [tool, args, re] of bad) assert.match(validateBlenderCall(tool, args) || "", re, `${tool} ${args.action}`);
});

test("heavy Blender actions get longer timeouts", () => {
  assert.equal(blenderTimeoutMs("blender_scene", "list"), 30_000);
  assert.ok(blenderTimeoutMs("blender_export", "export") >= 120_000);
  assert.ok(blenderTimeoutMs("blender_view", "render") >= 120_000);
  assert.ok(blenderTimeoutMs("blender_model", "boolean") >= 120_000);
});

test("image results become MCP image blocks", () => {
  const r = toContent({ ok: true, view: "front", image_base64: "AAAA", mime: "image/png" });
  assert.equal(r.content.length, 2);
  assert.deepEqual(JSON.parse(r.content[0].text), { ok: true, view: "front" });
  assert.deepEqual(r.content[1], { type: "image", data: "AAAA", mimeType: "image/png" });
  assert.equal(r.isError, undefined);
  const e = toContent({ error: "boom" });
  assert.equal(e.isError, true);
  assert.equal(e.content.length, 1);
});

test("several views become one JSON block and an image block each, in order", () => {
  const images = ["front", "iso"].map((view, i) => ({ view, image_base64: "AAAA".repeat(i + 1), mime: i ? "image/jpeg" : "image/png" }));
  const r = toContent({ ok: true, views: ["front", "iso"], resolution: 512, images });
  assert.deepEqual(r.content.map((c) => c.type), ["text", "image", "image"]);
  assert.deepEqual(JSON.parse(r.content[0].text), { ok: true, views: ["front", "iso"], resolution: 512 });
  assert.deepEqual(r.content.slice(1), [
    { type: "image", data: "AAAA", mimeType: "image/png" },
    { type: "image", data: "AAAAAAAA", mimeType: "image/jpeg" },
  ]);
  assert.equal(r.isError, undefined);
});

test("an older add-on that ignores views or frame is noticed", () => {
  const one = { ok: true, view: "iso", image_base64: "AAAA" };
  const render = (args) => ({ action: "render", ...args });
  assert.equal(addonIgnored("blender_view", render({ views: ["front"] }), one), true);
  assert.equal(addonIgnored("blender_view", render({ frame: 0 }), one), true);
  assert.equal(addonIgnored("blender_view", render({ view: "top" }), one), false);
  assert.equal(addonIgnored("blender_view", render({ frame: 0 }), { ...one, frame: 0 }), false);
  assert.equal(addonIgnored("blender_view", render({ views: ["front"], frame: 3 }), { ok: true, views: ["front"], frame: 3, images: [] }), false);
  assert.equal(addonIgnored("blender_view", render({ views: ["front"] }), { error: "nothing to render" }), false);
  assert.equal(addonIgnored("blender_animation", { action: "keyframe", frame: 3 }, { ok: true }), false);
});
