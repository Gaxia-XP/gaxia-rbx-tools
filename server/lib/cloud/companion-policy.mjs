/**
 * server/lib/cloud/companion-policy.mjs
 * Which tool actions a cloud session may use through a companion. The cloud
 * reads it to decide what to list; the companion reads it again before it
 * passes a call on, so neither end trusts the other to have checked.
 * The table is written out in full on purpose: a new action that nobody
 * classified fails the policy test instead of slipping through as allowed.
 *   ok    - runs in Studio or Blender only (a picture comes back in the answer)
 *           blender_export export and asset import name a model, never a path
 *   files - names or reads a file on the PC, which cloud sessions can't use yet
 *   off   - switched off for cloud sessions (blender_python, with no switch yet)
 */
import { modelName } from "./cloud-models.mjs";

const ok = (...actions) => Object.fromEntries(actions.map((a) => [a, "ok"]));
const as = (value, ...actions) => Object.fromEntries(actions.map((a) => [a, value]));

export const POLICY = Object.freeze({
  roblox: {
    studio: ok("status", "list", "attach", "detach", "join", "name", "lease", "release", "who"),
    explore: ok("overview", "tree", "inspect", "find", "selection", "read_script", "grep", "raycast", "region", "pathfind", "route", "snapshot", "diff"),
    instance: ok("create", "set", "delete", "clone", "undo", "redo", "restore"),
    build: ok("align", "drop", "pivot", "group", "csg", "weld", "collision", "voxels", "scatter", "texture", "lint"),
    terrain: ok("fill", "replace", "clear", "generate"),
    environment: ok("apply", "inspect"),
    script: { ...ok("write", "edit", "revert", "check", "lint", "typecheck", "install_gaxia", "run"), ...as("files", "install", "sync", "sync_pull", "sync_status", "sync_release", "test") },
    ui: { ...ok("build", "style", "theme", "lint", "inspect", "export"), ...as("files", "convert") },
    animation: ok("rig", "joints", "create", "preview", "stop", "info", "publish"),
    vfx: ok("create", "emit", "presets"),
    audio: ok("preview", "create", "inspect", "stop"),
    asset: { ...ok("search", "info", "insert", "scan", "kit_audit", "import"), ...as("files", "upload") },
    mesh: ok("create", "edit", "info", "restore", "publish"),
    playtest: ok("start", "stop", "run", "console", "input", "player", "move", "walk", "npc", "give_tool", "fire_remote", "profile", "debug"),
    view: ok("screenshot", "diff", "camera", "select", "highlight", "marker", "clear"),
    design: as("files", "fetch", "generate", "sketch", "list", "show"),
    monetize: { ...ok("list", "check"), ...as("off", "create", "update", "settings") },
    uikit: ok("catalog", "build", "check", "retheme"),
  },
  blender: {
    blender_scene: { ...ok("status", "list", "inspect", "transform", "apply_transform", "origin", "duplicate", "join", "rename", "parent", "delete", "clear", "undo"), ...as("files", "save") },
    blender_model: ok("primitive", "modifier", "boolean", "voxels", "lowpoly", "shade", "cleanup"),
    blender_material: { ...ok("set", "palette", "list"), ...as("files", "texture") },
    blender_animation: ok("armature", "bind", "keyframe", "timeline", "info"),
    blender_view: { ...ok("screenshot", "render", "dummy"), ...as("files", "reference") },
    blender_export: ok("check", "export"),
    blender_python: as("off", "*"), // no actions: "*" stands for the whole tool
  },
  shell: { shell: ok("run", "output", "stop", "picture") }, // the companion itself refuses it until allow-shell on the PC
  windows: { studio: ok("open", "close", "windows") }, // companion/windows.mjs: names an uploaded file, never a path
  files: { files: ok("list", "read", "search", "write", "edit", "fetch"), board: ok("read", "claim", "release", "note") }, // companion/folders.mjs checks each path
});

const MESSAGES = {
  FILES_OFF: (tool, action) => `${tool} ${action} works on files on the PC, which cloud sessions can't use yet.`,
  ACTION_OFF: (tool, action) => `${tool} ${action} is switched off for cloud sessions.`,
};

// Own-property lookups only: "__proto__" or "constructor" must not classify.
function classify(server, name, action) {
  if (!Object.hasOwn(POLICY, server) || !Object.hasOwn(POLICY[server], name)) return undefined;
  const actions = POLICY[server][name];
  const key = Object.hasOwn(actions, "*") ? "*" : action;
  return typeof key === "string" && Object.hasOwn(actions, key) ? actions[key] : undefined;
}

// blender_model modifier sets any property the caller names on the modifier (the add-on's
// _set_rna), so a file-reading type (MESH_CACHE, MESH_SEQUENCE_CACHE, OCEAN, ...) or a
// string setting could make Blender read a PC file. Cloud sessions get the types the tool
// describes, none of which takes a file, and no setting that names or looks like one.
// _set_rna sets no pointer but an object or collection by name, so a DISPLACE texture or an
// image can't be given; it is the add-on's only setter that takes any property name.
const CLOUD_MODIFIERS = new Set(["BEVEL", "SOLIDIFY", "ARRAY", "MIRROR", "SUBSURF", "DECIMATE", "WELD", "TRIANGULATE", "REMESH", "SCREW", "WIREFRAME", "DISPLACE", "SMOOTH", "WEIGHTED_NORMAL", "BOOLEAN"]);
// Whole words of a property name (BEVEL's "profile" and DISPLACE's "direction" are not files).
const FILE_WORD = /^(file|files|filepath|filename|path|paths|dir|dirs|directory|image|images|font|fonts|cache|cachefile)$/i;
// A drive letter, a leading slash or backslash (UNC included), "..", "~" or a URL.
const PATH_LIKE = /^[A-Za-z]:|^[\\/]|\.\.|^~|^[A-Za-z][A-Za-z0-9+.-]*:\/\//;

// A larger number can keep the PC's one Blender busy for minutes, for every session.
const MAX_SETTING = {
  ARRAY: { count: 100 },
  SUBSURF: { levels: 4, render_levels: 4 },
  SCREW: { steps: 128, render_steps: 128, iterations: 16 },
  REMESH: { octree_depth: 8 },
};
const MIN_VOXEL_SIZE = 0.05;

/** What is wrong with a setting that makes too much geometry, else null. */
function tooMuch(type, settings) {
  const given = (key) => typeof settings === "object" && settings !== null && Object.hasOwn(settings, key);
  for (const [key, max] of Object.entries(MAX_SETTING[type] ?? {})) {
    if (given(key) && !(typeof settings[key] === "number" && settings[key] <= max)) return `\`${key}\` is ${max} at most`;
  }
  if (type === "REMESH" && given("voxel_size") && !(typeof settings.voxel_size === "number" && settings.voxel_size >= MIN_VOXEL_SIZE)) return `\`voxel_size\` is ${MIN_VOXEL_SIZE} at least`;
  // The other types work out a count of their own, with no limit.
  if (type === "ARRAY" && given("fit_type") && String(settings.fit_type).toUpperCase() !== "FIXED_COUNT") return "`fit_type` is FIXED_COUNT only";
  return null;
}

/** The first setting key or string in `value` that names or looks like a file, else null. */
function fileIn(value, depth = 0) {
  if (depth > 20) return "settings nested too deep";
  if (typeof value === "string") return PATH_LIKE.test(value) ? `the value ${JSON.stringify(value.slice(0, 80))}` : null;
  if (typeof value !== "object" || value === null) return null;
  for (const [key, inner] of Object.entries(value)) {
    if (!Array.isArray(value) && key.split(/[^A-Za-z0-9]+/).some((word) => FILE_WORD.test(word))) return `the setting ${JSON.stringify(key.slice(0, 80))}`;
    const found = fileIn(inner, depth + 1);
    if (found) return found;
  }
  return null;
}

function checkModifier(args) {
  // A string only, as the add-on takes: String(["BEVEL"]) would pass for "BEVEL".
  const type = typeof args.type === "string" ? args.type.toUpperCase() : "";
  if (!CLOUD_MODIFIERS.has(type)) {
    const named = typeof args.type === "string" ? JSON.stringify(type.slice(0, 40)) : "(not a string)";
    return { ok: false, code: "ACTION_OFF", message: `blender_model modifier type ${named} is switched off for cloud sessions; they may use ${[...CLOUD_MODIFIERS].join(", ")}.` };
  }
  const found = fileIn(args.settings);
  if (found) return { ok: false, code: "FILES_OFF", message: `blender_model modifier: ${found} names a file on the PC, which cloud sessions can't use yet.` };
  const limit = tooMuch(type, args.settings);
  if (limit) return { ok: false, code: "ACTION_OFF", message: `blender_model modifier ${type}: for cloud sessions ${limit}.` };
  return { ok: true };
}

// The model goes from blender_export export to asset import by name: the PC picks the file
// (cloud-models.mjs), so a cloud session never says where to write or what to read.
function checkModel(label, param, value) {
  if (modelName(value) !== null) return { ok: true };
  return { ok: false, code: "FILES_OFF", message: `${label}: for cloud sessions \`${param}\` is a plain model name such as "chest" (letters, digits, space, _ and -, 48 at most), not a path on the PC.` };
}

function checkExport(args) {
  if (args.format !== undefined && args.format !== "glb") return { ok: false, code: "FILES_OFF", message: "blender_export export: cloud sessions export glb only." };
  return checkModel("blender_export export", "path", args.path);
}

export function checkCall(server, name, args) {
  const action = args?.action;
  const verdict = classify(server, name, action);
  if (verdict === "ok" && server === "blender" && name === "blender_model" && action === "modifier") return checkModifier(args);
  if (verdict === "ok" && server === "blender" && name === "blender_export" && action === "export") return checkExport(args);
  if (verdict === "ok" && server === "roblox" && name === "asset" && action === "import") return checkModel("asset import", "file", args.file);
  if (verdict === "ok") return { ok: true };
  const label = action ?? "(no action)";
  if (verdict === "files" || verdict === "off") {
    const code = verdict === "files" ? "FILES_OFF" : "ACTION_OFF";
    return { ok: false, code, message: MESSAGES[code](name, action ?? "") };
  }
  return { ok: false, code: "ACTION_UNKNOWN", message: `${name} ${label} is not a known action.` };
}

// What a tool's definition says differently to cloud sessions, so the agent knows before a refusal:
// `note` is added to its description, `params` replace fields of its parameters.
const CLOUD_MODIFIER_NOTE = `\nCloud sessions: modifier \`type\` is one of ${[...CLOUD_MODIFIERS].join(", ")}, and no setting may name a file. Limits: ARRAY count 100 (FIXED_COUNT only), SUBSURF levels 4, SCREW steps 128 and iterations 16, REMESH octree_depth 8 and voxel_size at least ${MIN_VOXEL_SIZE}.`;
const CLOUD_TEXT = {
  blender_model: { note: CLOUD_MODIFIER_NOTE },
  blender_export: {
    note: "\nCloud sessions: `path` is a plain model name, e.g. \"chest\" (the PC picks the folder; all sessions share the names, and the same name again replaces the model), and `format` is glb. Then run the asset tool's import with `file` set to the same name.",
    params: { path: { description: "export: the model's name, e.g. \"chest\"; not a path." }, format: { enum: ["glb"], description: "export: file format." } },
  },
  asset: {
    note: "\nCloud sessions: import takes as `file` only the name of a model exported with blender_export export, and uploads it to the Roblox account set up on the PC, or to the group that owns the open place.",
    params: { file: { description: "import: the name given to blender_export export, e.g. \"chest\"; not a path." } },
  },
};

// The tool list a cloud session sees: each action enum cut to the "ok" ones,
// a tool with none left (design) or with no actions to cut (blender_python,
// refused whole) is left out.
export function allowedTools(tools, server) {
  const out = [];
  for (const tool of tools) {
    const enumValues = tool.inputSchema?.properties?.action?.enum;
    if (!enumValues) continue;
    const kept = enumValues.filter((a) => classify(server, tool.name, a) === "ok");
    if (!kept.length) continue;
    const { note = "", params = {} } = Object.hasOwn(CLOUD_TEXT, tool.name) ? CLOUD_TEXT[tool.name] : {};
    const properties = { ...tool.inputSchema.properties, action: { ...tool.inputSchema.properties.action, enum: kept } };
    for (const [param, fields] of Object.entries(params)) properties[param] = { ...properties[param], ...fields };
    out.push({
      ...tool,
      description: tool.description + note,
      inputSchema: { ...tool.inputSchema, properties },
    });
  }
  return out;
}
