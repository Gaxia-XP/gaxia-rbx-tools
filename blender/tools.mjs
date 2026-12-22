/**
 * blender/tools.mjs
 * MCP tool schemas for the Blender bridge (v7): one tool per discipline, each
 * with an `action` enum. The add-on (GaxiaRbxTools_Blender.py) dispatches on the tool
 * name, then `payload.action`. Schemas follow the same Gemini-safe rules as the
 * roblox server (see server/test/schema-compat.test.mjs).
 */

const str = (description) => ({ type: "string", description });
const num = (description) => ({ type: "number", description });
const bool = (description) => ({ type: "boolean", description });
const nums = (description) => ({ type: "array", items: { type: "number" }, description });
const strs = (description) => ({ type: "array", items: { type: "string" }, description });
const objs = (description) => ({ type: "array", items: { type: "object" }, description });
const obj = (description) => ({ type: "object", description });
const action = (values) => ({ type: "string", enum: values, description: "What to do. See the tool description for each action's parameters." });

const UNITS = "Units: 1 Blender unit = 1 Roblox stud, Z is up, a model's front faces -Y (Blender's Front view). Rotations are in degrees.";

const SCENE = {
  name: "blender_scene",
  description:
    "Blender scene and objects. " + UNITS + "\n" +
    "• status: is the add-on connected (answered by the MCP server).\n" +
    "• list: every object with type, size, triangles, materials, modifiers, parent.\n" +
    "• inspect: details for `name`: transform, size, bounds, triangles, n-gons, UV maps, materials, modifiers, vertex groups, and whether rotation/scale are applied.\n" +
    "• transform: for `names` (or `name`): `location`, `rotation`, `scale`, `size` (sets the dimensions directly), `offset` (move by).\n" +
    "• apply_transform: bake rotation and scale (and `location` if true) into the mesh of `names`. Do this before bevels, arrays, and export.\n" +
    "• origin: move the origin of `names` `to` bottom (bottom center: the best pivot for Roblox), center, or [x,y,z], without moving the mesh.\n" +
    "• duplicate: copy `name` as `new_name`, moved by `offset`.\n" +
    "• join: merge `names` into the first one (renamed `new_name` if given).\n" +
    "• rename: `name` → `new_name`. • parent: parent `names` to `parent` (\"\" clears), keeping world transforms.\n" +
    "• delete: remove `names`. • clear: delete every object (`confirm: true`).\n" +
    "• undo: take back the last `steps` commands or edits made by hand in Blender. • save: save the .blend to `path` (relative paths go to the workspace folder).",
  inputSchema: {
    type: "object",
    properties: {
      action: action(["status", "list", "inspect", "transform", "apply_transform", "origin", "duplicate", "join", "rename", "parent", "delete", "clear", "undo", "save"]),
      name: str("inspect/duplicate/rename: object name."),
      names: strs("transform/apply_transform/origin/join/parent/delete: object names."),
      new_name: str("duplicate/rename/join: new name."),
      location: nums("transform: [x,y,z]. apply_transform: unused."),
      rotation: nums("transform: [x,y,z] degrees."),
      scale: nums("transform: [x,y,z]."),
      size: nums("transform: dimensions [x,y,z] in studs."),
      offset: nums("transform/duplicate: move by [x,y,z]."),
      apply_location: bool("apply_transform: also bake the location (default false)."),
      to: { description: "origin: \"bottom\" (default), \"center\", or [x,y,z]." },
      parent: str("parent: parent object name (\"\" clears the parent)."),
      confirm: bool("clear: must be true."),
      steps: num("undo: how many steps (default 1)."),
      path: str("save: .blend path."),
    },
    required: ["action"],
  },
};

const MODEL = {
  name: "blender_model",
  description:
    "Build and shape meshes. " + UNITS + "\n" +
    "• primitive: `kind` cube | sphere | ico_sphere | cylinder | cone | plane | torus | monkey at `size` [x,y,z] studs (the mesh is that size with scale 1), `location`, `rotation`, `segments` (round kinds, 128 at most; 8-16 keeps props low-poly), `name`.\n" +
    "• modifier: add a `type` modifier (BEVEL, SOLIDIFY, ARRAY, MIRROR, SUBSURF, DECIMATE, WELD, TRIANGULATE, REMESH, SCREW, WIREFRAME, DISPLACE, SMOOTH, WEIGHTED_NORMAL, BOOLEAN, ...) to `name` with `settings` {property: value} (objects by name, e.g. {mirror_object: \"Body\"}); applied unless `apply: false`.\n" +
    "• boolean: `name` op union | difference | intersect with `cutters` (exact solver); cutters are deleted unless `keep_cutters`.\n" +
    "• voxels: one mesh from pixel/voxel art: `grid` (rows, top first, an upright sprite seen from the front) or `layers` (horizontal slices from the bottom up; each slice's top row is the back) + `palette` {char: \"#hex\"}, `voxel_size` studs, `location`, `name`. Only outer faces are kept and flat areas are merged; colors go into one palette texture (one Roblox MeshPart).\n" +
    "• lowpoly: reduce `name` to a faceted low-poly look: `ratio` (0-1 decimate) or `planar_angle` degrees, flat shading, optional `triangulate`. Reports triangles before/after.\n" +
    "• shade: `mode` flat | smooth | auto (smooth below `angle`, default 30) on `name`.\n" +
    "• cleanup: merge doubles (`merge_distance`, default 0.0001), delete loose geometry, recalculate normals outward on `name`.",
  inputSchema: {
    type: "object",
    properties: {
      action: action(["primitive", "modifier", "boolean", "voxels", "lowpoly", "shade", "cleanup"]),
      name: str("Target object (primitive/voxels: name for the new object)."),
      kind: { type: "string", enum: ["cube", "sphere", "ico_sphere", "cylinder", "cone", "plane", "torus", "monkey"], description: "primitive: shape." },
      size: nums("primitive: dimensions [x,y,z] in studs (default [2,2,2])."),
      location: nums("primitive/voxels: [x,y,z]."),
      rotation: nums("primitive: [x,y,z] degrees."),
      segments: num("primitive: segments for round shapes (default 16, max 128)."),
      type: str("modifier: Blender modifier type, e.g. BEVEL."),
      settings: obj("modifier: modifier properties, e.g. {width: 0.1, segments: 2}."),
      apply: bool("modifier: apply it now (default true)."),
      op: { type: "string", enum: ["union", "difference", "intersect"], description: "boolean: operation." },
      cutters: strs("boolean: objects to combine with or cut from `name`."),
      keep_cutters: bool("boolean: keep the cutter objects."),
      grid: strs("voxels: rows of palette characters; space or '.' = empty."),
      layers: { type: "array", items: { type: "array", items: { type: "string" } }, description: "voxels: horizontal slices from the bottom up." },
      palette: obj("voxels: {char: \"#RRGGBB\"}."),
      voxel_size: num("voxels: studs per voxel (default 1)."),
      ratio: num("lowpoly: keep this fraction of faces (0-1)."),
      planar_angle: num("lowpoly: merge faces flatter than this angle in degrees (instead of ratio)."),
      triangulate: bool("lowpoly: triangulate the result."),
      mode: { type: "string", enum: ["flat", "smooth", "auto"], description: "shade: shading mode." },
      angle: num("shade auto: smoothing angle in degrees (default 30)."),
      merge_distance: num("cleanup: merge vertices closer than this (default 0.0001)."),
    },
    required: ["action"],
  },
};

const MATERIAL = {
  name: "blender_material",
  description:
    "Materials and textures that survive export to Roblox (one texture per MeshPart there).\n" +
    "• set: give `name` a material `material` (created or reused) with `color` \"#hex\", `roughness`, `metallic`, `emission` \"#hex\" + `emission_strength`, `alpha`, on `faces`: all (default) | top | bottom | sides | {normal:[x,y,z], within: degrees} | {above: z} | {below: z} | {material: name}. Use it to color a low-poly model region by region.\n" +
    "• palette: bake every material color on `name` into one small palette texture with nearest-pixel filtering and UVs pointing at the colors, then use that single material. Do this before export when a model has several flat colors: Roblox then needs one MeshPart instead of one per material.\n" +
    "• texture: put the image `image` (absolute path, e.g. a design reference or a painted texture) on `name`; `pixelated: true` keeps hard pixel edges; `unwrap`: smart (default) | cube | keep.\n" +
    "• list: materials on `name` with their colors and texture images.",
  inputSchema: {
    type: "object",
    properties: {
      action: action(["set", "palette", "texture", "list"]),
      name: str("Target object."),
      material: str("set: material name (default: <object>_Mat)."),
      color: str("set: base color \"#RRGGBB\"."),
      roughness: num("set: 0-1 (default 0.5)."),
      metallic: num("set: 0-1 (default 0)."),
      emission: str("set: emission color \"#RRGGBB\"."),
      emission_strength: num("set: emission strength (default 1 when emission is set)."),
      alpha: num("set: opacity 0-1 (default 1)."),
      faces: { description: "set: which faces: \"all\", \"top\", \"bottom\", \"sides\", {normal, within}, {above}, {below}, or {material}." },
      image: str("texture: absolute image path (.png/.jpg)."),
      pixelated: bool("texture: nearest-pixel filtering (pixel art)."),
      unwrap: { type: "string", enum: ["smart", "cube", "keep"], description: "texture: UV unwrap method (default smart)." },
    },
    required: ["action"],
  },
};

const ANIMATION = {
  name: "blender_animation",
  description:
    "Rigging and keyframe animation for skinned meshes and animated props (import the FBX with Studio's 3D Importer).\n" +
    "• armature: create armature `name` from `template` r15 (bones named like Roblox R15 parts, sized to `height`, default 5) or `bones` [{name, head [x,y,z], tail [x,y,z], parent?}].\n" +
    "• bind: skin `meshes` to armature `name` with automatic weights (`mode` auto, default) or empty groups (`mode` empty).\n" +
    "• keyframe: at `frame`, key `bones` {BoneName: {rotation [x,y,z] degrees, location [x,y,z]}} of armature `name`, and/or `objects` {ObjectName: {location, rotation, scale}}; `interpolation` BEZIER (smooth, default) | LINEAR | CONSTANT.\n" +
    "• timeline: set `fps` and `frame_range` [start, end]; returns the actions.\n" +
    "• info: bones of armature `name` as a tree, meshes bound to it, and its keyframed frames.",
  inputSchema: {
    type: "object",
    properties: {
      action: action(["armature", "bind", "keyframe", "timeline", "info"]),
      name: str("Armature (or object) name."),
      template: { type: "string", enum: ["r15"], description: "armature: starting skeleton." },
      height: num("armature r15: character height in studs (default 5)."),
      bones: { description: "armature: [{name, head, tail, parent}]. keyframe: {BoneName: {rotation, location}}." },
      meshes: strs("bind: mesh objects to skin."),
      mode: { type: "string", enum: ["auto", "empty"], description: "bind: weights (default auto)." },
      frame: num("keyframe: frame number."),
      objects: obj("keyframe: {ObjectName: {location, rotation, scale}}."),
      interpolation: { type: "string", enum: ["BEZIER", "LINEAR", "CONSTANT"], description: "keyframe: interpolation (default BEZIER)." },
      fps: num("timeline: frames per second."),
      frame_range: nums("timeline: [start, end]."),
    },
    required: ["action"],
  },
};

const VIEWS = ["front", "back", "left", "right", "top", "iso"];
// The add-on has the same limits (view_render).
const MAX_VIEWS_RESOLUTION = 1024;
const MAX_FRAME = 1_048_574;

const VIEW = {
  name: "blender_view",
  description:
    "Look at the work and bring in design references.\n" +
    "• screenshot: capture the 3D viewport (needs Blender's window) from `view` front | back | left | right | top | iso, framing `names` (default all). Returns an image.\n" +
    "• render: render `names` (default all meshes) from `view` with a temporary camera (`ortho: true` for a flat silhouette to compare with a concept), `resolution` (default 768), Workbench engine (flat colors, fast). Without a window it renders with Cycles on the CPU instead: different light and shadows, so judge shape only, not color. `engine` in the result says which. Returns an image. `views` instead of `view` renders 1 to 4 of them in one call, each its own image in that order, at `resolution` 512 by default and 1024 at most. `frame` poses the scene at that frame for the render and puts it back after.\n" +
    "• reference: load the image `image` (e.g. a concept from the design tool) as a see-through reference plane `name` facing `view` front (default) or left/right/top, `height` studs tall, `opacity` 0-1, at `location`. Model against it.\n" +
    "• dummy: show (true) or hide (false) a grey 5-stud R15 figure, facing -Y, to judge scale in renders. It stands 1 stud clear of the model's left edge, and moves there again for each render or screenshot. A `left` picture and one of `names` leave it out: it would hide the model. It is never exported, checked or changed by other actions. A Blender started without a window shows it.",
  inputSchema: {
    type: "object",
    properties: {
      action: action(["screenshot", "render", "reference", "dummy"]),
      view: { type: "string", enum: VIEWS, description: "Viewing direction (default iso; reference default front)." },
      views: { type: "array", items: { type: "string", enum: VIEWS }, description: "render: 1 to 4 viewing directions instead of `view`, one image each, e.g. [\"front\", \"right\", \"back\", \"iso\"]." },
      frame: num("render: whole frame number to pose the scene at (default: the pose as it is now, keyed or not)."),
      names: strs("screenshot/render: objects to frame."),
      ortho: bool("render: orthographic camera."),
      resolution: num("render: image width and height in pixels (default 768, max 2048; with `views` default 512, max 1024)."),
      image: str("reference: absolute image path."),
      name: str("reference: name for the reference object."),
      height: num("reference: height in studs (default 5)."),
      opacity: num("reference: 0-1 (default 0.5)."),
      location: nums("reference: [x,y,z]."),
      show: bool("dummy: true shows it, false hides it."),
    },
    required: ["action"],
  },
};

const EXPORT = {
  name: "blender_export",
  description:
    "Get models into Roblox.\n" +
    "• check: Roblox-readiness report for `names`: triangles (limit 20,000 per mesh; aim far lower), unapplied rotation/scale, size in studs, origin placement, n-gons, missing UVs for textures, material count (each material becomes its own MeshPart), texture sizes (Roblox's docs give 1024x1024 as the most for a mesh's texture map), textures with no pixels, UVs outside 0-1, and for skinned meshes more than 4 bones on a vertex, vertices with no weight and an uneven armature scale. `issues` must be fixed; `notes` are advice. Without `names`, a mesh hidden from view and render is listed with `hidden: true` and doesn't count for `ready`.\n" +
    "• export: write `names` to `path` (relative paths go to the workspace exports folder) as `format` glb (default; what asset import reads) | fbx (rigs and animations: `animation: true`) | obj. Modifiers are applied in the file. Refuses objects over `max_triangles` (default 20000). Then run the roblox asset tool's import with the returned path.",
  inputSchema: {
    type: "object",
    properties: {
      action: action(["check", "export"]),
      names: strs("Objects to check or export (default: all meshes for check)."),
      path: str("export: file path, e.g. \"chair.glb\"."),
      format: { type: "string", enum: ["glb", "fbx", "obj"], description: "export: file format (default glb)." },
      animation: bool("export fbx: include armature animation."),
      max_triangles: num("export: refuse objects above this (default 20000)."),
      fbx_scale: num("export fbx: global scale (default 0.01)."),
    },
    required: ["action"],
  },
};

const PYTHON = {
  name: "blender_python",
  description:
    "Run Python in Blender for anything the other tools don't cover (edit-mode bmesh work, custom UVs, drivers). `bpy`, `bmesh`, `mathutils` (Vector, Matrix, Euler, Quaternion), `math`, and `random` are ready. print() output comes back as `output`; assign `result = ...` to return a JSON value. Imports are limited to Blender and standard math/data modules; file, process, eval-style calls, and Blender's own script runners (Text.as_module, script.python_file_run, text.run_script, …) are refused. The check guards against accidents, it isn't a sandbox. Wrap bpy.ops calls in `with bpy.context.temp_override(...)`. Runs on Blender's main thread, so keep it short.",
  inputSchema: {
    type: "object",
    properties: {
      code: str("Python source."),
    },
    required: ["code"],
  },
};

export const BLENDER_TOOLS = [SCENE, MODEL, MATERIAL, ANIMATION, VIEW, EXPORT, PYTHON];

export const BLENDER_TOOL_NAMES = new Set(BLENDER_TOOLS.map((t) => t.name));

// Parameters each action needs (checked before anything reaches Blender).
const REQUIRED = {
  blender_scene: {
    inspect: ["name"], transform: ["names|name"], apply_transform: ["names|name"], origin: ["names|name"],
    duplicate: ["name"], join: ["names"], rename: ["name", "new_name"], parent: ["names|name", "parent"],
    delete: ["names|name"], clear: ["confirm"], save: ["path"],
  },
  blender_model: {
    primitive: ["kind"], modifier: ["name", "type"], boolean: ["name", "op", "cutters"],
    voxels: ["grid|layers", "palette"], lowpoly: ["name"], shade: ["name", "mode"], cleanup: ["name"],
  },
  blender_material: { set: ["name"], palette: ["name"], texture: ["name", "image"], list: ["name"] },
  blender_animation: { armature: ["name", "template|bones"], bind: ["name", "meshes"], keyframe: ["frame", "bones|objects"], info: ["name"] },
  blender_view: { reference: ["image"], dummy: ["show"] },
  blender_export: { export: ["names", "path"] },
};

function renderProblem({ view, views, resolution, frame }) {
  if (resolution !== undefined && !Number.isFinite(resolution)) {
    return "blender_view render: `resolution` must be a number of pixels.";
  }
  if (views !== undefined) {
    if (!Array.isArray(views) || views.length < 1 || views.length > 4 || !views.every((v) => VIEWS.includes(v))) {
      return `blender_view render: \`views\` must be 1 to 4 of ${VIEWS.join(", ")}.`;
    }
    if (view !== undefined) return "blender_view render: give `view` or `views`, not both.";
    if (resolution > MAX_VIEWS_RESOLUTION) {
      return `blender_view render: with \`views\`, \`resolution\` is ${MAX_VIEWS_RESOLUTION} at most; render one \`view\` for a larger image.`;
    }
  }
  if (frame !== undefined && !(Number.isInteger(frame) && Math.abs(frame) <= MAX_FRAME)) {
    return `blender_view render: \`frame\` must be a whole number, -${MAX_FRAME} to ${MAX_FRAME}.`;
  }
  return null;
}

const present = (v) => v !== undefined && v !== null && !(typeof v === "string" && v.trim() === "") && !(Array.isArray(v) && v.length === 0);

/** Returns an error message, or null when the call is complete enough to send. */
export function validateBlenderCall(tool, args = {}) {
  if (!BLENDER_TOOL_NAMES.has(tool)) return `unknown tool: ${tool}`;
  if (tool === "blender_python") return present(args.code) ? null : "blender_python: missing `code`.";
  const t = BLENDER_TOOLS.find((x) => x.name === tool);
  const actions = t.inputSchema.properties.action.enum;
  if (!present(args.action)) return `${tool}: missing \`action\` (${actions.join(", ")}).`;
  if (!actions.includes(args.action)) return `${tool}: unknown action \`${args.action}\` (${actions.join(", ")}).`;
  for (const need of REQUIRED[tool]?.[args.action] ?? []) {
    const options = need.split("|");
    if (need === "parent" && args.parent === "") continue; // clears the parent
    if (!options.some((k) => present(args[k]))) {
      return `${tool} ${args.action}: missing \`${options.join("` or `")}\`.`;
    }
  }
  if (tool === "blender_scene" && args.action === "clear" && args.confirm !== true) {
    return "blender_scene clear: pass confirm: true (this deletes every object).";
  }
  if (tool === "blender_view" && args.action === "render") return renderProblem(args);
  return null;
}

// Per-call wall clock (ms): heavy geometry, renders, and exports get longer.
export function blenderTimeoutMs(tool, action) {
  if (tool === "blender_export" && action === "export") return 180_000;
  if (tool === "blender_view" && action === "render") return 180_000;
  if (tool === "blender_model" && ["boolean", "modifier", "voxels", "lowpoly"].includes(action)) return 120_000;
  if (tool === "blender_animation" && action === "bind") return 120_000;
  if (tool === "blender_python") return 120_000;
  return 30_000;
}
