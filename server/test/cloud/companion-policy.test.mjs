import { test } from "node:test";
import assert from "node:assert/strict";
import { TOOLS } from "../../tools.mjs";
import { BLENDER_TOOLS } from "../../../blender/tools.mjs";
import { SHELL_TOOLS } from "../../shell-tool.mjs";
import { FILE_TOOLS } from "../../files-tool.mjs";
import { POLICY, checkCall, allowedTools } from "../../lib/cloud/companion-policy.mjs";

test("every action of every tool is classified", () => {
  for (const [server, tools] of [["roblox", TOOLS], ["blender", BLENDER_TOOLS], ["shell", SHELL_TOOLS], ["files", FILE_TOOLS]])
    for (const t of tools)
      for (const a of t.inputSchema.properties.action?.enum ?? ["*"])
        assert.ok(["ok", "files", "off"].includes(POLICY[server][t.name]?.[a]), `${t.name} ${a} is not classified`);
});
test("checkCall", () => {
  assert.deepEqual(checkCall("roblox", "explore", { action: "tree" }), { ok: true });
  assert.equal(checkCall("roblox", "asset", { action: "upload", file: "C:/x.glb" }).code, "FILES_OFF");
  assert.equal(checkCall("roblox", "ui", { action: "convert", page: "C:/shop.html" }).code, "FILES_OFF");
  assert.equal(checkCall("roblox", "monetize", { action: "create" }).code, "ACTION_OFF");
  assert.equal(checkCall("blender", "blender_python", { code: "1" }).code, "ACTION_OFF");
  for (const bad of [["roblox", "nope", {}], ["roblox", "explore", { action: "__proto__" }], ["roblox", "explore", {}], ["other", "explore", { action: "tree" }]])
    assert.equal(checkCall(...bad).code, "ACTION_UNKNOWN");
});
test("files and board go through their own server only", () => {
  assert.deepEqual(checkCall("files", "files", { action: "write" }), { ok: true });
  assert.deepEqual(checkCall("files", "board", { action: "claim" }), { ok: true });
  for (const bad of [["files", "files", { action: "delete" }], ["files", "board", { action: "write" }], ["files", "shell", { action: "run" }], ["shell", "files", { action: "read" }], ["roblox", "files", { action: "read" }]])
    assert.equal(checkCall(...bad).code, "ACTION_UNKNOWN", bad.join(" "));
  assert.deepEqual(allowedTools(FILE_TOOLS, "files"), FILE_TOOLS);
});
test("allowedTools hides what is refused and stays Gemini-safe", () => {
  const tools = allowedTools(TOOLS, "roblox");
  assert.ok(!tools.some((t) => t.name === "design"));
  assert.deepEqual(tools.find((t) => t.name === "asset").inputSchema.properties.action.enum, ["search", "info", "insert", "scan", "kit_audit", "import"]);
  assert.ok(tools.find((t) => t.name === "studio").inputSchema.properties.action.enum.includes("lease"));
  assert.equal(JSON.stringify(tools).match(/"(oneOf|anyOf|allOf|\$ref)"/), null);
});
test("blender in the policy", () => {
  assert.deepEqual(checkCall("blender", "blender_scene", { action: "list" }), { ok: true });
  assert.deepEqual(checkCall("blender", "blender_view", { action: "render" }), { ok: true });
  assert.deepEqual(checkCall("blender", "blender_view", { action: "screenshot" }), { ok: true });
  for (const [name, action] of [["blender_scene", "save"], ["blender_material", "texture"], ["blender_view", "reference"]])
    assert.equal(checkCall("blender", name, { action }).code, "FILES_OFF", `${name} ${action}`);
  assert.equal(checkCall("blender", "blender_python", { code: "print(1)" }).code, "ACTION_OFF");
});
test("allowedTools for Blender", () => {
  const tools = allowedTools(BLENDER_TOOLS, "blender");
  assert.deepEqual(tools.map((t) => t.name), ["blender_scene", "blender_model", "blender_material", "blender_animation", "blender_view", "blender_export"]);
  const scene = tools.find((t) => t.name === "blender_scene").inputSchema.properties.action.enum;
  assert.ok(scene.includes("status") && !scene.includes("save"));
  assert.deepEqual(tools.find((t) => t.name === "blender_export").inputSchema.properties.action.enum, ["check", "export"]);
  assert.equal(JSON.stringify(tools).match(/"(oneOf|anyOf|allOf|\$ref)"/), null);
  // The cloud's list says which modifier types it may use, before a refusal does.
  const model = tools.find((t) => t.name === "blender_model");
  const original = BLENDER_TOOLS.find((t) => t.name === "blender_model");
  assert.ok(model.description.startsWith(original.description));
  assert.match(model.description, /Cloud sessions: modifier `type` is one of BEVEL, SOLIDIFY, ARRAY, MIRROR, SUBSURF, DECIMATE, WELD, TRIANGULATE, REMESH, SCREW, WIREFRAME, DISPLACE, SMOOTH, WEIGHTED_NORMAL, BOOLEAN\b/);
  for (const t of tools.filter((t) => !["blender_model", "blender_export"].includes(t.name))) assert.equal(t.description, BLENDER_TOOLS.find((b) => b.name === t.name).description);
  assert.ok(!allowedTools(TOOLS, "roblox").some((t) => /Cloud sessions: modifier/.test(t.description)));
});
test("blender_model modifier: only modifier types that take no file, and no setting that names one", () => {
  const modifier = (type, settings) => checkCall("blender", "blender_model", { action: "modifier", name: "Body", type, ...(settings && { settings }) });
  assert.deepEqual(modifier("BEVEL", { width: 0.1, segments: 2, profile: 0.5 }), { ok: true });
  assert.deepEqual(modifier("mirror", { mirror_object: "Body", use_axis: [true, false, false] }), { ok: true });
  assert.deepEqual(modifier("DISPLACE", { strength: 0.2, direction: "NORMAL" }), { ok: true });
  for (const type of ["MESH_CACHE", "MESH_SEQUENCE_CACHE", "OCEAN", "NODES", "nope", "", undefined, 7, ["BEVEL"], { toString: () => "BEVEL" }])
    assert.equal(modifier(type, type === "MESH_CACHE" ? { cache_format: "PC2", filepath: "C:/x.pc2" } : undefined).code, "ACTION_OFF", String(type));
  const refused = [
    { filepath: "x.pc2" }, { cache_file: "a" }, { image: "a" }, { font: "a" }, { output_dir: "a" }, { directory: "a" },
    { vertex_group: "C:\\Users\\me\\x" }, { vertex_group: "/etc/passwd" }, { vertex_group: "\\\\server\\share\\x" },
    { vertex_group: "..\\x" }, { vertex_group: "~/x" }, { vertex_group: "file:///C:/x" }, { nested: { deeper: ["D:x"] } },
  ];
  for (const settings of refused) assert.equal(modifier("WELD", settings).code, "FILES_OFF", JSON.stringify(settings));
  assert.match(modifier("WELD", { filepath: "x" }).message, /file/);
  // Numbers that would keep the shared Blender busy for minutes.
  for (const [type, settings] of [["ARRAY", { count: 100 }], ["ARRAY", { fit_type: "fixed_count" }], ["SUBSURF", { levels: 4, render_levels: 4 }], ["SCREW", { steps: 128, iterations: 16 }],
    ["REMESH", { mode: "VOXEL", voxel_size: 0.05 }], ["REMESH", { octree_depth: 8 }], ["BEVEL", { segments: 4, count: 1000 }]])
    assert.deepEqual(modifier(type, settings), { ok: true }, JSON.stringify(settings));
  for (const [type, settings, limit] of [["ARRAY", { count: 101 }, /`count` is 100 at most/], ["array", { count: "1000" }, /`count` is 100 at most/], ["ARRAY", { fit_type: "FIT_LENGTH", fit_length: 9 }, /`fit_type` is FIXED_COUNT only/],
    ["SUBSURF", { levels: 5 }, /`levels` is 4 at most/], ["SUBSURF", { render_levels: 5 }, /`render_levels` is 4 at most/], ["SCREW", { steps: 129 }, /`steps` is 128 at most/], ["SCREW", { render_steps: 129 }, /128/], ["SCREW", { iterations: 17 }, /16/],
    ["REMESH", { voxel_size: 0.01 }, /`voxel_size` is 0.05 at least/], ["REMESH", { voxel_size: null }, /at least/], ["REMESH", { octree_depth: 9 }, /`octree_depth` is 8 at most/]]) {
    const refused = modifier(type, settings);
    assert.equal(refused.code, "ACTION_OFF", JSON.stringify(settings));
    assert.match(refused.message, limit);
  }
});

test("a model goes from Blender to Studio by name, never by path", () => {
  const exported = (path, rest) => checkCall("blender", "blender_export", { action: "export", names: ["A"], path, ...rest });
  const imported = (file) => checkCall("roblox", "asset", { action: "import", file });
  for (const name of ["chest", "chest.glb", "Chest 2_b-1", "a", "x".repeat(48)]) {
    assert.deepEqual(exported(name), { ok: true }, name);
    assert.deepEqual(imported(name), { ok: true }, name);
  }
  assert.deepEqual(exported("chest", { format: "glb", max_triangles: 100 }), { ok: true });
  for (const bad of [undefined, null, 7, "", " ", ".glb", "C:/x.glb", "C:x", "/x", "\\\\host\\x", "a/b", "a\\b", "..", "../a", "~", "a.fbx", "a.glb.glb", "a\u0000", "a\n", "a ", " a", "NUL", "con.glb", "com1", "a:stream", "x".repeat(49), ["chest"], { toString: () => "chest" }]) {
    assert.equal(exported(bad).code, "FILES_OFF", String(JSON.stringify(bad)));
    assert.equal(imported(bad).code, "FILES_OFF", String(JSON.stringify(bad)));
  }
  for (const format of ["fbx", "obj", "GLB", null, ["glb"]]) assert.equal(exported("chest", { format }).code, "FILES_OFF", String(format));
  const tool = allowedTools(BLENDER_TOOLS, "blender").find((t) => t.name === "blender_export");
  assert.deepEqual(tool.inputSchema.properties.format.enum, ["glb"]);
  assert.match(tool.inputSchema.properties.path.description, /not a path/);
  assert.match(tool.description, /Cloud sessions: `path` is a plain model name/);
  const asset = allowedTools(TOOLS, "roblox").find((t) => t.name === "asset");
  assert.match(asset.inputSchema.properties.file.description, /^import: the name/);
  assert.match(asset.description, /Cloud sessions: import takes as `file` only the name/);
  assert.match(TOOLS.find((t) => t.name === "asset").inputSchema.properties.file.description, /absolute local path/, "the local tool is unchanged");
});
