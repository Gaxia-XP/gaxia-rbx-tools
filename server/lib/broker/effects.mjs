/**
 * server/lib/broker/effects.mjs
 * What a plugin command does to the place, for the Shared Studio gate
 * (registry.mjs, broker-core.mjs): classify(type, payload) ->
 *   { effect: "read"|"write"|"play_start"|"play_stop"|"play_run"|"play_act"|"undo",
 *     paths: string[], destructive: boolean, code: boolean }
 *
 * One entry per plugin handler (test/broker/effects.test.mjs checks every
 * `handlers.<name> =` has one). Paths are instance paths in the form
 * splitPath() reads; "game" is the whole place. Pure: no I/O.
 */

// ── paths ──────────────────────────────────────────────────────────────────

/**
 * "game.Workspace.A" / 'Workspace["a.b"]' -> segment list, like the plugin's
 * splitPath + resolvePath: a leading game./Game. (any case) is dropped, a
 * ["..."] or ['...'] segment may hold dots, "game" and "" are [] (the whole place).
 */
export function splitPath(p) {
  if (typeof p !== "string") return [];
  const path = p.trim().replace(/^game(?:\.|(?=\[)|$)/i, "");
  const parts = [];
  let buf = "";
  let i = 0;
  while (i < path.length) {
    const c = path[i], q = path[i + 1];
    if (c === "[" && (q === '"' || q === "'")) {
      const close = path.indexOf(q + "]", i + 2);
      if (close < 0) {
        buf += path.slice(i);
        break;
      }
      if (buf) parts.push(buf);
      buf = "";
      parts.push(path.slice(i + 2, close));
      i = close + 2;
      if (path[i] === ".") i++;
    } else if (c === ".") {
      if (buf) parts.push(buf);
      buf = "";
      i++;
    } else {
      buf += c;
      i++;
    }
  }
  if (buf) parts.push(buf);
  return parts;
}

/** True when segment list a is a prefix of b (equal counts; [] prefixes everything). Case-sensitive. */
export function isPrefix(a, b) {
  if (a.length > b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// Segments back to a path splitPath reads the same way.
function joinPath(segs) {
  if (segs.length === 0) return "game";
  let out = "";
  segs.forEach((s, i) => {
    if (/[.[\]"']/.test(s) || s === "") {
      const q = s.includes('"') ? "'" : '"';
      out += `[${q}${s}${q}]`;
    } else {
      out += i === 0 ? s : `.${s}`;
    }
  });
  return out;
}

const given = (v) => typeof v === "string" && v.trim() !== "";
const listOf = (v) => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
const norm = (p) => joinPath(splitPath(p));
const child = (parent, name) => joinPath([...splitPath(parent), String(name)]);
const parentOf = (p) => joinPath(splitPath(p).slice(0, -1));
const lastSeg = (p) => splitPath(p).at(-1);
const obj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// `parent`, or `parent`.`name` when the name is known.
const under = (parent, name) => (name !== undefined && name !== null && String(name) !== "" ? child(parent, name) : norm(parent));

// The generic extractor: items[] (path, paths, parent+name), then the common
// top-level keys, then ui build's tree names under its parent.
function generic(p) {
  const out = [];
  for (const item of listOf(p.items)) {
    if (!obj(item)) continue;
    for (const x of [item.path, ...listOf(item.paths)]) if (given(x)) out.push(x);
    if (given(item.parent)) out.push(under(item.parent, item.name));
  }
  for (const x of [p.path, ...listOf(p.paths), p.root, p.source, p.target, p.model]) if (given(x)) out.push(x);
  if (given(p.parent)) {
    const names = listOf(p.tree).filter(obj).map((t) => t.name).filter((n) => given(n));
    if (names.length) for (const n of names) out.push(child(p.parent, n));
    else out.push(under(p.parent, p.name));
  }
  return out;
}

// ── per-handler extractors ─────────────────────────────────────────────────

const pathsArg = (p) => listOf(p.paths).filter(given);
const pathArg = (p) => (given(p.path) ? [p.path] : []);

function instanceCreate(p) {
  const defaults = obj(p.defaults) ? p.defaults : {};
  return listOf(p.items).filter(obj).map((item) => under(item.parent ?? defaults.parent ?? p.parent ?? "Workspace", item.name));
}

const propsOf = (item) => (obj(item.properties) ? item.properties : obj(item.props) ? item.props : {});

// instance set: the targets; a rename or move also writes where it lands.
function instanceSet(p) {
  const out = [];
  for (const item of listOf(p.items).filter(obj)) {
    const props = propsOf(item);
    const newName = item.name ?? props.Name;
    const newParent = item.parent ?? props.Parent;
    for (const target of [item.path, ...listOf(item.paths)].filter(given)) {
      out.push(target);
      const name = newName ?? lastSeg(target);
      if (given(newParent)) out.push(child(newParent, name));
      else if (newName !== undefined && newName !== null) out.push(child(parentOf(target), name));
    }
  }
  return out;
}

const renamesOrMoves = (p) => listOf(p.items).filter(obj).some((item) => {
  const props = propsOf(item);
  return item.name !== undefined || item.parent !== undefined || "Name" in props || "Parent" in props;
});

// script write: {path} or {parent, name, type} (the plugin's defaults).
const scriptWrite = (p) => listOf(p.items).filter(obj).map((item) => (given(item.path)
  ? item.path : child(item.parent || "ServerScriptService", item.name || item.type || "Script")));

function uiBuild(p) {
  const parent = p.parent ?? "StarterGui";
  const names = listOf(p.tree).filter(obj).map((t) => t.name).filter((n) => given(n));
  return names.length ? names.map((n) => child(parent, n)) : [norm(parent)];
}

// ui style sheets: a bare name lives in ReplicatedStorage.Design.
const sheetPath = (s) => (/[.[]/.test(s) ? s : child("ReplicatedStorage.Design", s));
const styleWrites = (p) => ["tokens", "rules", "remove", "derives", "link"].some((k) => p[k] !== undefined && p[k] !== null);

const kitRoot = (r) => (obj(r) && given(r.container) && given(r.name) ? [child(r.container, r.name)] : []);

function meshCreate(p) {
  const out = given(p.from) ? [p.from] : [];
  const parent = p.parent ?? (given(p.from) ? parentOf(p.from) : "Workspace");
  out.push(under(parent, p.name));
  return out;
}

function vfxCreate(p) {
  if (p.template === true) return ["ReplicatedStorage.VFX"];
  const out = [p.from, p.to, p.parent].filter(given);
  return out.length ? out : ["Workspace"];
}

function audioCreate(p) {
  const out = listOf(p.groups).filter(obj).filter((g) => given(g.name)).map((g) => child("SoundService", g.name));
  for (const item of listOf(p.items).filter(obj)) out.push(child(item.parent ?? "SoundService", item.name ?? "Sound"));
  return out;
}

function animRig(p) {
  if (p.kind === "custom") return given(p.root) ? [parentOf(p.root)] : [];
  return [child(p.parent ?? "Workspace", p.name ?? "Rig")];
}

function animCreate(p) {
  const name = p.name ?? "Animation";
  if (given(p.save_to)) return [child(p.save_to, name)];
  return given(p.rig) ? [child(child("ServerStorage.RBX_ANIMSAVES", lastSeg(p.rig)), name)] : ["ServerStorage.RBX_ANIMSAVES"];
}

// ── the table ──────────────────────────────────────────────────────────────

const READ = { effect: "read" };
// A write: `paths` extracts (default generic), `destructive` is a flag or a test,
// `root` is where a destructive write with no path lands (default the whole place).
const write = (paths = generic, destructive = false, root = "game") => ({ effect: "write", paths, destructive, root });
const fixed = (...roots) => () => roots;
// Acts on the running test (its DataModel is thrown away): no edit-place path; only
// the session that holds play may do it in a shared Studio.
const PLAY_ACT = { effect: "play_act" };

const EFFECTS = {
  // internal and meta
  __assign_studio_id: READ,
  __stop_play: { effect: "play_stop" },
  plugin_info: READ,
  undo: { effect: "undo" },
  redo: { effect: "undo" },

  // explore
  workspace_overview: READ,
  get_tree: READ,
  inspect: READ,
  find: READ,
  get_selection: READ,
  read_script: READ,
  script_grep: READ,
  raycast: READ,
  get_parts_in_region: READ,
  find_path: READ,
  route_plan: READ, // plan only: spatial queries and script reads, nothing created
  diff_workspace: READ, // snapshots live in plugin memory

  // instance
  instance_create: write(instanceCreate),
  instance_set: write(instanceSet, renamesOrMoves),
  instance_delete: write(pathsArg, true),
  instance_clone: write((p) => (given(p.path) ? [child(p.parent ?? parentOf(p.path), p.name ?? lastSeg(p.path))] : [])),
  instance_restore: {
    effect: (p) => (p.dry_run === true ? "read" : "write"),
    paths: (p) => listOf(p.paths).filter(given),
    destructive: true,
    root: "game",
  },

  // build
  build_align: write((p) => [p.source].filter(given)),
  build_drop: write(pathsArg),
  build_pivot: write(pathsArg),
  build_group: write((p) => {
    const paths = pathsArg(p);
    return paths.length ? [...paths, under(p.parent ?? parentOf(paths[0]), p.name)] : [];
  }, true),
  build_csg: write((p) => {
    const paths = pathsArg(p);
    return paths.length && given(p.name) ? [...paths, child(parentOf(paths[0]), p.name)] : paths;
  }, (p) => p.keep_originals !== true),
  // Destructive also marks writes that change what is below their paths (a model's
  // welds, every part's group, every GUI's look): a lease below blocks them too.
  build_weld: write((p) => [p.root, ...listOf(p.paths)].filter(given), true),
  build_collision: write((p) => (given(p.group) ? pathsArg(p) : []), (p) => given(p.group)), // rules alone: place-wide collision groups
  build_voxels: write((p) => [under(p.parent ?? "Workspace", p.name)]),
  build_scatter: write((p) => [norm(p.parent ?? "Workspace.Scatter")]),
  build_texture: write(pathsArg, true), // adds or removes Textures on every part below the paths
  build_lint: READ,

  // terrain and lighting
  terrain_fill: write(fixed("Workspace.Terrain")),
  terrain_replace: write(fixed("Workspace.Terrain")),
  terrain_clear: write(fixed("Workspace.Terrain"), true),
  terrain_generate: write(fixed("Workspace.Terrain")),
  environment_apply: write((p) => (p.clouds !== undefined && p.clouds !== null ? ["Lighting", "Workspace.Terrain"] : ["Lighting"]),
    (p) => p.remove !== undefined && p.remove !== null),
  environment_inspect: READ,

  // script
  script_write: write(scriptWrite),
  script_edit: write(pathArg),
  script_edit_preview: READ,
  script_revert: write(pathArg),
  script_check: READ,
  run_luau: { effect: "write", code: true },
  gaxia_status: READ,
  // A forced install also removes pre-rename roots (Gaxia_Packages, Gaxia_Packages_Server).
  gaxia_install: write((p) => [
    "ReplicatedStorage.__GaxPkgs", "ServerStorage.__GaxPkgs_Server",
    "ServerScriptService.Gaxia_ServerBootstrap", "StarterPlayer.StarterPlayerScripts.Gaxia_ClientBootstrap",
    ...(p.force === true ? ["ReplicatedStorage.Gaxia_Packages", "ServerStorage.Gaxia_Packages_Server"] : []),
  ], (p) => p.force === true),
  // Studio sync (lib/luau/studio-sync.mjs): paths come as name lists; the record lives in ServerStorage.
  sync_scan: READ,
  sync_read: READ,
  // A delete is {path, expect, expect_desc}; a relink is {path, fp}.
  sync_apply: write((p) => [
    ...[...listOf(p.ops), ...listOf(p.models), ...listOf(p.relink)].map((o) => o?.path),
    ...listOf(p.deletes).map((d) => (Array.isArray(d) ? d : d?.path)),
  ].filter(Array.isArray).map((names) => joinPath(names.map(String))).concat("ServerStorage.__GaxiaSync"),
  (p) => listOf(p.deletes).length > 0
    || listOf(p.ops).some((o) => o?.op === "replace")
    || listOf(p.models).some((m) => m?.mode === "replace")),
  sync_release: write(fixed("ServerStorage.__GaxiaSync")),

  // ui
  ui_build: write(uiBuild, (p) => p.replace === true || p.prune === true),
  ui_theme: {
    effect: (p) => (obj(p.theme) && Object.keys(p.theme).length > 0 ? "write" : "read"),
    paths: fixed("ReplicatedStorage", "StarterGui"), // the UITheme config, and every GUI it restyles
    destructive: true,
  },
  ui_style: {
    effect: (p) => (given(p.sheet) && styleWrites(p) ? "write" : "read"),
    paths: (p) => [sheetPath(p.sheet), ...listOf(p.link).filter(given)],
    destructive: (p) => p.remove !== undefined && p.remove !== null,
  },
  ui_lint: READ,
  ui_inspect: READ,
  ui_picture: READ, // a copy of the GUIs in StarterGui, removed after
  ui_export: {
    effect: (p) => (p.apply === true ? "write" : "read"),
    paths: (p) => [...pathArg(p), given(p.sheet) ? sheetPath(p.sheet) : "ReplicatedStorage.Design"],
    destructive: true, // moves the looks of the GUI objects below path onto the sheet
  },

  // uikit (lib/uikit)
  kit_probe: READ,
  kit_build: write((p) => listOf(p.roots).flatMap(kitRoot), (p) => listOf(p.roots).some((r) => obj(r) && r.replace)),
  kit_retheme: write((p) => kitRoot(p.root), true),
  kit_check: READ,

  // animation
  anim_rig: write(animRig),
  anim_joints: READ,
  anim_create: write(animCreate),
  anim_preview: write((p) => [p.rig].filter(given)), // poses the rig
  anim_stop: write((p) => [p.rig].filter(given)),
  anim_info: READ,
  anim_serialize: READ,
  anim_publish_dialog: READ, // selects the sequence, opens Studio's dialog

  // vfx and audio
  vfx_create: write(vfxCreate),
  vfx_emit: READ, // a burst; no property changes
  vfx_presets: READ,
  audio_preview: READ, // a temporary sound, removed after
  audio_stop: READ,
  audio_create: write(audioCreate),
  audio_inspect: READ,

  // assets (lib/assets/asset-vet.mjs, lib/assets/kit-audit.mjs, server.mjs)
  get_asset_info: READ,
  asset_insert: write((p) => [under(p.parent ?? "Workspace", p.name)]),
  asset_release: write((p) => [p.container, p.parent].filter(given)),
  asset_collect: READ,
  resolve_image_id: READ,
  editable_mesh_build: write((p) => [child(p.parent ?? "Workspace", p.name ?? "BlenderMesh")]),

  // mesh
  mesh_create: write(meshCreate, (p) => p.replace === true && given(p.from)),
  mesh_edit: write(pathArg),
  mesh_info: READ,
  mesh_restore: write((p) => {
    const paths = [...pathArg(p), ...pathsArg(p)];
    return paths.length ? paths : ["game"]; // no paths: every mesh-tool part in the place
  }, (p) => p.force === true || (!given(p.path) && pathsArg(p).length === 0)),
  mesh_publish: write(pathArg),

  // view: editor state (camera, selection, markers), shared by everyone
  set_camera: READ,
  snapshot_camera: READ,
  restore_camera: READ,
  select_instance: READ,
  view_highlight: READ,
  view_marker: READ,
  view_clear: READ,
  capture_viewport: READ,

  // playtest
  start_stop_play: { effect: (p) => (p.mode === "stop" ? "play_stop" : "play_start") },
  run_script_in_play_mode: { effect: "play_run" },
  npc_walk_path: { effect: "play_run" },
  route_walk: { effect: "play_run" },
  create_humanoid_model: write((p) => [child(p.parent ?? "Workspace", p.name ?? "NPC")]),
  give_tool: PLAY_ACT,
  virtual_input: PLAY_ACT,
  fire_remote: PLAY_ACT,
  humanoid_move: PLAY_ACT,
  get_player_info: READ,
  profile_play_mode: READ,
  get_console_output: { effect: (p) => (p.clear === true ? "play_act" : "read") }, // clear wipes the test's output
};

/** The handler names with an entry (the coverage test compares them with the plugin's). */
export const CLASSIFIED = new Set(Object.keys(EFFECTS));

const UNKNOWN = write();

/**
 * What a plugin command does. Unknown names count as writes to the paths the
 * generic extractor finds.
 * @returns {{effect: string, paths: string[], destructive: boolean, code: boolean}}
 */
export function classify(type, payload) {
  const p = obj(payload) ? payload : {};
  const entry = Object.hasOwn(EFFECTS, type) ? EFFECTS[type] : UNKNOWN;
  const effect = typeof entry.effect === "function" ? entry.effect(p) : entry.effect;
  if (effect !== "write") return { effect, paths: [], destructive: false, code: false };
  const destructive = typeof entry.destructive === "function" ? Boolean(entry.destructive(p)) : entry.destructive === true;
  let paths = entry.paths ? [...new Set(entry.paths(p).filter((x) => typeof x === "string").map(norm))] : [];
  if (destructive && paths.length === 0) paths = [entry.root ?? "game"];
  return { effect, paths, destructive, code: entry.code === true };
}
