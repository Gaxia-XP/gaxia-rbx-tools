/**
 * server/lib/actions.mjs
 * Pure translation layer for the v7 tool API: (tool, action, args) → an
 * execution descriptor. No I/O (it only reads the tool schemas), so every
 * mapping is unit-testable.
 *
 *   { kind: "plugin", command, payload, approve? }   send `command` to the Studio plugin
 *                                          (`approve`: capability names for lib/luau/script-guard.mjs, never in the payload)
 *   { kind: "local",  op, args }           handled in this process (OS, files, network, broker)
 *   { kind: "error",  error }              invalid call; the message says what's missing
 *
 * Plugin command names are the plugin's handler names. A few keep their v6
 * names (get_tree, raycast, start_stop_play, ...) because the routing layer
 * (dispatch-routing.mjs) and the per-command timeouts key on them.
 */

import { testArgError } from "./luau/headless-test.mjs";
import { actionsOf, APPROVE_CAPABILITIES, TOOLS } from "../tools.mjs";
import { withVirtualPointer } from "./studio/virtual-pointer.mjs";

const has = (v) => v !== undefined && v !== null && !(typeof v === "string" && v.trim() === "");
const isList = (v) => Array.isArray(v) && v.length > 0;
// A yes/no flag: true/false, or "true"/"false" from clients that stringify. null when it's something else.
const flag = (v) => (v === undefined || v === null ? false : v === true || v === "true" ? true : v === false || v === "false" ? false : null);

function missing(tool, act, what, hint) {
  return { kind: "error", error: `${tool} ${act}: missing ${what}.${hint ? " " + hint : ""}` };
}

const plugin = (command, payload = {}) => ({ kind: "plugin", command, payload });
const local = (op, args = {}) => ({ kind: "local", op, args });

// Drop undefined keys so payloads stay small and predictable in tests.
function clean(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) out[k] = v;
  return out;
}

// ── per-tool translators ───────────────────────────────────────────────────

function studio(a) {
  switch (a.action) {
    case "status": return local("status", {});
    case "list": return local("list_studios", {});
    case "attach":
      if (!has(a.studio)) return missing("studio", "attach", "`studio` (a studioId or label from studio list)");
      return local("attach_studio", { target: a.studio, claim: claimArg(a.claim) });
    case "detach": return local("detach_studio", { target: a.studio });
    case "join":
      if (!has(a.studio)) return missing("studio", "join", "`studio` (a studioId or label from studio list)");
      return local("studio_join", { target: a.studio });
    case "name":
      if (!has(a.name)) return missing("studio", "name", "`name`");
      return local("studio_name", { name: String(a.name).trim() });
    case "lease": {
      const paths = typeof a.paths === "string" && has(a.paths) ? [a.paths] : a.paths;
      if (!isList(paths)) return missing("studio", "lease", "`paths` (instance paths to reserve)");
      return local("studio_lease", clean({ paths, note: has(a.note) ? a.note : undefined }));
    }
    case "release": {
      const force = flag(a.force);
      if (force === null) return { kind: "error", error: "studio release: force must be true or false." };
      const paths = typeof a.paths === "string" && has(a.paths) ? [a.paths] : isList(a.paths) ? a.paths : undefined;
      if (force && !paths) return missing("studio", "release", "`paths` with force:true (the leases to free)");
      return local("studio_release", clean({ paths, force: force || undefined }));
    }
    case "who": return local("studio_who", {});
  }
}

// The broker's claim takes ttlMs; the schema says ttl_ms.
function claimArg(c) {
  if (!c || typeof c !== "object" || Array.isArray(c)) return c;
  const { ttl_ms, ...rest } = c;
  return ttl_ms === undefined ? rest : { ...rest, ttlMs: ttl_ms };
}

function explore(a) {
  switch (a.action) {
    case "overview": return plugin("workspace_overview", {});
    case "tree": return plugin("get_tree", { path: a.path ?? "game.Workspace", depth: a.depth ?? 2 });
    case "inspect": {
      const paths = isList(a.paths) ? a.paths : has(a.path) ? [a.path] : null;
      if (!paths) return missing("explore", "inspect", "`paths`");
      return plugin("inspect", clean({ paths, properties: a.properties }));
    }
    case "find":
      if (!has(a.name) && !has(a.class_name) && !has(a.tag) && !has(a.attribute)) {
        return missing("explore", "find", "a filter", "Pass at least one of name, class_name, tag, attribute.");
      }
      return plugin("find", clean({
        root: a.root ?? "game", name: a.name, match: a.match ?? "substring",
        class_name: a.class_name, tag: a.tag, attribute: a.attribute,
        value: a.value, has_value: a.value !== undefined, max_results: a.max_results ?? 50,
      }));
    case "selection": return plugin("get_selection", {});
    case "read_script":
      if (!has(a.path)) return missing("explore", "read_script", "`path`");
      return plugin("read_script", clean({ path: a.path, offset: a.offset, limit: a.limit }));
    case "grep":
      if (!has(a.pattern)) return missing("explore", "grep", "`pattern`");
      return plugin("script_grep", clean({ pattern: a.pattern, pattern_mode: a.pattern_mode, max_results: a.max_results }));
    case "raycast":
      if (!isList(a.from)) return missing("explore", "raycast", "`from` [x,y,z]");
      if (!isList(a.to) && !isList(a.direction)) return missing("explore", "raycast", "`to` or `direction`");
      return plugin("raycast", clean({
        from: a.from, to: a.to, direction: a.direction, distance: a.distance,
        filter: a.filter, filter_mode: a.filter_mode, ignore_water: a.ignore_water,
      }));
    case "region":
      if (!(isList(a.center) && has(a.radius)) && !(isList(a.min) && isList(a.max))) {
        return missing("explore", "region", "`center`+`radius` or `min`+`max`");
      }
      return plugin("get_parts_in_region", clean({
        center: a.center, radius: a.radius, min: a.min, max: a.max,
        filter: a.filter, filter_mode: a.filter_mode, max_parts: a.max_results,
      }));
    case "pathfind":
      if (!isList(a.start) || !isList(a.goal)) return missing("explore", "pathfind", "`start` and `goal`");
      return plugin("find_path", clean({ start: a.start, goal: a.goal, agent: a.agent }));
    case "route": {
      // The goal is a path, or a point [x, y, z].
      const goal = a.goal;
      const point = Array.isArray(goal) && goal.length === 3 && goal.every((n) => typeof n === "number" && Number.isFinite(n));
      if (!point && !(typeof goal === "string" && goal.trim() !== "")) return missing("explore", "route", "`goal`");
      return plugin("route_plan", clean({ goal, start: a.start, course: a.course, agent: a.agent }));
    }
    case "snapshot":
      if (flag(a.list)) return plugin("diff_workspace", { action: "list" });
      return plugin("diff_workspace", clean({
        root: a.root ?? "Workspace", name: a.snapshot ?? "default", action: "snapshot", deep: flag(a.deep) ? true : undefined,
      }));
    case "diff":
      return plugin("diff_workspace", { root: a.root ?? "Workspace", name: a.snapshot ?? "default", action: "compare" });
  }
}

function instance(a) {
  switch (a.action) {
    case "undo": return plugin("undo", { count: a.count ?? 1 });
    case "redo": return plugin("redo", { count: a.count ?? 1 });
    case "restore": return restore(a);
    case "create":
      if (!isList(a.items)) return missing("instance", "create", "`items`", "Example: [{class:\"Part\", name:\"Floor\", properties:{Size:[20,1,20], Anchored:true}}]");
      return plugin("instance_create", clean({ items: a.items, parent: a.parent, defaults: a.defaults }));
    case "set":
      if (!isList(a.items)) return missing("instance", "set", "`items`", "Example: [{path:\"Workspace.Floor\", properties:{Color:\"#44aa66\"}}]");
      return plugin("instance_set", { items: a.items });
    case "delete":
      if (!isList(a.paths)) return missing("instance", "delete", "`paths`");
      return plugin("instance_delete", { paths: a.paths });
    case "clone":
      if (!has(a.path)) return missing("instance", "clone", "`path` (the source)");
      if (a.pattern === "grid" && (!has(a.count_x) || !has(a.count_z))) return missing("instance", "clone", "`count_x` and `count_z` for a grid");
      if ((a.pattern === "linear") && (!has(a.count) || !isList(a.offset))) return missing("instance", "clone", "`count` and `offset` for a linear pattern");
      if ((a.pattern === "radial") && (!has(a.count) || !has(a.radius))) return missing("instance", "clone", "`count` and `radius` for a radial pattern");
      return plugin("instance_clone", clean({
        path: a.path, parent: a.parent, name: a.name, pattern: a.pattern, count: a.count,
        offset: a.offset, count_x: a.count_x, count_z: a.count_z, spacing_x: a.spacing_x,
        spacing_z: a.spacing_z, origin: a.origin, radius: a.radius, center: a.center,
        rotate_to_face: a.rotate_to_face,
      }));
  }
}

// instance restore (studio-infra-01): the live tree back to a deep snapshot.
// The plugin refuses a whole service root without paths (or with a path
// naming all of it) unless force is set; pre-playtest is always all of
// Workspace, so that one is checked here too.
const allOfWorkspace = (p) => {
  const rest = p.trim().replace(/^game(\.|$)/i, "");
  return rest === "" || rest === "Workspace";
};
function restore(a) {
  if (!has(a.snapshot)) return missing("instance", "restore", "`snapshot` (a deep snapshot's name)", "explore snapshot list:true lists them.");
  const paths = typeof a.paths === "string" ? [a.paths] : a.paths;
  if (paths !== undefined && paths !== null && !(isList(paths) && paths.every((p) => typeof p === "string" && p.trim() !== ""))) {
    return { kind: "error", error: "instance restore: paths must be a list of instance paths (leave it out for the whole snapshot)." };
  }
  const dry = flag(a.dry_run), force = flag(a.force);
  if (dry === null || force === null) return { kind: "error", error: "instance restore: dry_run and force take true or false." };
  if (String(a.snapshot) === "pre-playtest" && (!paths || paths.some(allOfWorkspace)) && !dry && !force) {
    return {
      kind: "error",
      error: "instance restore: pre-playtest is all of Workspace (so is a path naming Workspace). Run it with dry_run:true first, then restore the narrowest paths (force:true only when the user wants all of Workspace back).",
    };
  }
  return plugin("instance_restore", clean({ snapshot: String(a.snapshot), paths: paths ?? undefined, dry_run: dry || undefined, force: force || undefined }));
}

function build(a) {
  switch (a.action) {
    case "align":
      if (!has(a.source) || !has(a.target) || !has(a.side)) return missing("build", "align", "`source`, `target`, and `side`");
      return plugin("build_align", clean({ source: a.source, target: a.target, side: a.side, gap: a.gap, keep: a.keep }));
    case "drop":
      if (!isList(a.paths)) return missing("build", "drop", "`paths`");
      return plugin("build_drop", { paths: a.paths });
    case "pivot":
      if (!isList(a.paths)) return missing("build", "pivot", "`paths`");
      if (!isList(a.position) && !isList(a.rotation) && !isList(a.look_at) && !isList(a.offset) && !isList(a.rotate)) {
        return missing("build", "pivot", "one of position, rotation, look_at, offset, rotate");
      }
      return plugin("build_pivot", clean({ paths: a.paths, position: a.position, rotation: a.rotation, look_at: a.look_at, offset: a.offset, rotate: a.rotate }));
    case "group":
      if (!isList(a.paths) || !has(a.name)) return missing("build", "group", "`paths` and `name`");
      return plugin("build_group", clean({ paths: a.paths, name: a.name, parent: a.parent, class: a.class ?? "Model", primary: a.primary }));
    case "csg":
      if (!Array.isArray(a.paths) || a.paths.length < 2 || !has(a.mode)) return missing("build", "csg", "`mode` and at least two `paths`");
      return plugin("build_csg", clean({ paths: a.paths, mode: a.mode, name: a.name, keep_originals: Array.isArray(a.keep) && a.keep.includes("originals") }));
    case "weld":
      if (!has(a.root)) return missing("build", "weld", "`root`");
      return plugin("build_weld", clean({ root: a.root, paths: a.paths, weld_type: a.weld_type ?? "WeldConstraint" }));
    case "collision":
      if (!(isList(a.paths) && has(a.group)) && !isList(a.rules)) return missing("build", "collision", "`paths` + `group`, or `rules`");
      return plugin("build_collision", clean({ paths: a.paths, group: a.group, rules: a.rules }));
    case "voxels":
      if (!isList(a.grid) && !isList(a.layers)) return missing("build", "voxels", "`grid` or `layers`");
      if (!a.palette || typeof a.palette !== "object") return missing("build", "voxels", "`palette`");
      return plugin("build_voxels", clean({
        grid: a.grid, layers: a.layers, palette: a.palette, size: a.size ?? 1, origin: a.origin,
        plane: a.plane ?? "xy", parent: a.parent, name: a.name ?? "VoxelModel",
      }));
    case "scatter":
      if (!isList(a.templates) || !has(a.count) || !isList(a.min) || !isList(a.max)) {
        return missing("build", "scatter", "`templates`, `count`, `min`, and `max`");
      }
      return plugin("build_scatter", clean({
        templates: a.templates, count: a.count, min: a.min, max: a.max, seed: a.seed,
        spacing: a.spacing, scale_range: a.scale_range, random_rotation: a.random_rotation ?? true,
        align_normal: a.align_normal, max_slope: a.max_slope, surfaces: a.surfaces, parent: a.parent,
      }));
    case "texture":
      if (!isList(a.paths)) return missing("build", "texture", "`paths`");
      return plugin("build_texture", clean({
        paths: a.paths, image: a.image, tile: a.tile, layout: a.layout, faces: a.faces, color: a.color,
        transparency: a.transparency, name: a.name, publish: a.publish === true ? true : undefined, remove: a.remove === true ? true : undefined,
      }));
    case "lint": {
      // A bare string is one entry. An empty `paths` is refused: dropping it
      // would quietly check all of Workspace, other agents' zones included.
      const listed = (v) => (typeof v === "string" ? [v] : v);
      const paths = listed(a.paths), goals = listed(a.goals);
      if (Array.isArray(paths) && paths.length === 0) {
        return { kind: "error", error: "build lint: `paths` is empty. List what to check, or leave `paths` out to check all of Workspace." };
      }
      return plugin("build_lint", clean({
        paths: isList(paths) ? paths : undefined, goals: isList(goals) ? goals : undefined, start: has(a.start) ? a.start : undefined,
      }));
    }
  }
}

function terrain(a) {
  switch (a.action) {
    case "fill": {
      let shapes = a.shapes;
      if (!isList(shapes)) {
        if (!has(a.shape) && !isList(a.min)) return missing("terrain", "fill", "`shapes` (or `shape` + its fields)");
        shapes = [clean({
          shape: a.shape ?? "block", material: a.material, center: a.center, size: a.size,
          radius: a.radius, height: a.height, min: a.min, max: a.max, rotation: a.rotation,
        })];
      }
      return plugin("terrain_fill", { shapes });
    }
    case "replace":
      if (!isList(a.min) || !isList(a.max) || !has(a.material) || !has(a.to_material)) {
        return missing("terrain", "replace", "`min`, `max`, `material`, and `to_material`");
      }
      return plugin("terrain_replace", { min: a.min, max: a.max, material: a.material, to_material: a.to_material });
    case "clear":
      if (!a.all && !(isList(a.min) && isList(a.max))) return missing("terrain", "clear", "`min`+`max`, or `all:true`");
      return plugin("terrain_clear", clean({ min: a.min, max: a.max, all: a.all === true }));
    case "generate":
      if (!isList(a.min) || !isList(a.max)) return missing("terrain", "generate", "`min` and `max`");
      return plugin("terrain_generate", clean({
        min: a.min, max: a.max, base_height: a.base_height, amplitude: a.amplitude,
        feature_size: a.feature_size, seed: a.seed, resolution: a.resolution, bands: a.bands,
        water_level: a.water_level,
      }));
  }
}

function environment(a) {
  switch (a.action) {
    case "apply":
      return plugin("environment_apply", clean({
        preset: a.preset, lighting: a.lighting, atmosphere: a.atmosphere, sky: a.sky,
        clouds: a.clouds, effects: a.effects, remove: a.remove,
      }));
    case "inspect": return plugin("environment_inspect", {});
  }
}

// Script hashes (read_script's `hash`): 8 hex digits, sent lowercase. "" counts as not given.
const HASH = /^[0-9a-f]{8}$/i;
const badHash = (v) => has(v) && !(typeof v === "string" && HASH.test(v));
const hashArg = (v) => (has(v) ? v.toLowerCase() : undefined);
const hashError = (act, field) => ({
  kind: "error",
  error: `script ${act}: ${field} must be an 8-hex-digit \`hash\` from explore read_script or a write result.`,
});

// script lint's arguments: what's wrong with them, or null.
const LINT_FAMILIES = ["remotes", "receipts", "data"];
function lintArgError(a) {
  if (a.rules !== undefined && (!isList(a.rules) || a.rules.some((r) => !LINT_FAMILIES.includes(r)))) return `rules must be a list of ${LINT_FAMILIES.join(", ")}`;
  if (a.scope !== undefined && (typeof a.scope !== "string" || !a.scope.trim())) return "scope must be an instance path";
  if (a.paths !== undefined && (!isList(a.paths) || a.paths.some((p) => typeof p !== "string" || !p.trim()))) return "paths must be a list of instance paths";
  if (a.scope !== undefined && a.paths !== undefined) return "pass scope or paths, not both";
  if (a.min_severity !== undefined && !["low", "medium", "high"].includes(a.min_severity)) return "min_severity must be low, medium or high";
  if (a.max_issues !== undefined && !(Number.isInteger(a.max_issues) && a.max_issues >= 1)) return "max_issues must be a whole number of at least 1";
  return null;
}

function script(a) {
  switch (a.action) {
    case "write": {
      if (!isList(a.items)) return missing("script", "write", "`items`", "[{path, source}] or [{parent, name, type, source}]");
      // A call-level hash would guard no item: say so rather than drop it.
      if (has(a.expected_hash)) return { kind: "error", error: "script write: put expected_hash on each item ({path, source, expected_hash}), not on the call." };
      const bad = a.items.findIndex((item) => item && typeof item === "object" && badHash(item.expected_hash));
      if (bad >= 0) return hashError("write", `items[${bad}].expected_hash`);
      const items = a.items.map((item) => (item && typeof item === "object" && "expected_hash" in item
        ? clean({ ...item, expected_hash: hashArg(item.expected_hash) })
        : item));
      return plugin("script_write", { items, force: a.force === true });
    }
    case "edit":
      if (!has(a.path) || !isList(a.edits)) return missing("script", "edit", "`path` and `edits`");
      if (badHash(a.expected_hash)) return hashError("edit", "expected_hash");
      return plugin("script_edit", clean({ path: a.path, edits: a.edits, force: a.force === true, expected_hash: hashArg(a.expected_hash) }));
    case "revert":
      if (!has(a.path) || !has(a.to_hash)) return missing("script", "revert", "`path` and `to_hash`", "to_hash is a `hash` from explore read_script or a write result.");
      if (badHash(a.to_hash)) return hashError("revert", "to_hash");
      if (badHash(a.expected_hash)) return hashError("revert", "expected_hash");
      return plugin("script_revert", clean({ path: a.path, to_hash: hashArg(a.to_hash), expected_hash: hashArg(a.expected_hash) }));
    case "check":
      if (!has(a.source) && !has(a.path)) return missing("script", "check", "`source` or `path`");
      return plugin("script_check", clean({ source: a.source, path: a.path }));
    case "lint": {
      const bad = lintArgError(a);
      if (bad) return { kind: "error", error: `script lint: ${bad}` };
      return local("script_lint", clean({ rules: a.rules, scope: a.scope, paths: a.paths, min_severity: a.min_severity, max_issues: a.max_issues }));
    }
    case "typecheck": {
      const bad = lintArgError({ scope: a.scope, paths: a.paths, max_issues: a.max_issues });
      if (bad) return { kind: "error", error: `script typecheck: ${bad}` };
      if (a.install !== undefined && typeof a.install !== "boolean") return { kind: "error", error: "script typecheck: install must be true or false" };
      return local("script_typecheck", clean({ scope: a.scope, paths: a.paths, max_issues: a.max_issues, install: a.install }));
    }
    case "install":
      if (!has(a.kit)) return missing("script", "install", "`kit`", "A kit is ready-made code that ships with a skill, e.g. kit: \"admin-panel\" (skills/admin-panel).");
      if (a.path !== undefined && (typeof a.path !== "string" || !a.path.trim())) return { kind: "error", error: "script install: path must be the instance path to install under, e.g. ServerScriptService." };
      return local("script_install", clean({ kit: String(a.kit).trim(), path: has(a.path) ? a.path.trim() : undefined, force: a.force === true }));
    case "install_gaxia": {
      const force = flag(a.force);
      if (force === null) return { kind: "error", error: "script install_gaxia: force must be true or false." };
      if (a.skip === undefined || a.skip === null) return local("gaxia_install", { force });
      if (typeof a.skip !== "string" || !a.skip.trim()) return { kind: "error", error: "script install_gaxia: skip must say why this place works without Gaxia: the user's own words, or what a throwaway test place is for." };
      if (force) return { kind: "error", error: "script install_gaxia: pass skip (record why Gaxia isn't used) or force (replace the Gaxia that is there), not both." };
      return local("gaxia_install", { force, skip: a.skip.trim() });
    }
    case "sync":
    case "sync_pull":
    case "sync_status":
    case "sync_release": {
      if (a.action !== "sync_status" && !has(a.project)) return missing("script", a.action, "`project`", "the checkout folder, e.g. \"C:/dev/my-game\"");
      for (const k of ["force", "dry_run"]) {
        if (a[k] !== undefined && flag(a[k]) === null) return { kind: "error", error: `script ${a.action}: ${k} must be true or false.` };
      }
      const over = a.overwrite_studio;
      if (over !== undefined && a.action !== "sync") {
        return { kind: "error", error: `script ${a.action}: overwrite_studio is only for script sync (it never applies to ${a.action}); leave it out.` };
      }
      if (over !== undefined && !(Array.isArray(over) && over.every((p) => typeof p === "string" && p.trim()))) {
        return { kind: "error", error: "script sync: overwrite_studio must be a list of instance paths (as the conflicts list them), approved by the user." };
      }
      if (a.branch !== undefined && (a.action !== "sync_pull" || typeof a.branch !== "string" || !a.branch.trim())) {
        return { kind: "error", error: `script ${a.action}: branch is only for script sync_pull, as the name of the branch the checkout is on.` };
      }
      return local(`studio_${a.action}`, clean({ project: a.project, force: flag(a.force) ?? undefined, dry_run: flag(a.dry_run) ?? undefined, overwrite_studio: over, branch: a.branch }));
    }
    case "run":
      if (!has(a.code)) return missing("script", "run", "`code`");
      return plugin("run_luau", { code: a.code });
    case "test": {
      const bad = testArgError(a);
      if (bad) return { kind: "error", error: `script test: ${bad}` };
      return local("script_test", clean({ code: a.code, file: a.file, place: a.place, timeout: a.timeout }));
    }
  }
}

function ui(a) {
  switch (a.action) {
    case "build":
      if (a.tree === undefined || a.tree === null) return missing("ui", "build", "`tree`", "e.g. {class:\"ScreenGui\", name:\"HUD\", children:[...]}");
      return plugin("ui_build", clean({
        parent: a.parent ?? "StarterGui", tree: a.tree, replace: a.replace === true, mode: a.mode, stylesheet: a.stylesheet,
        merge: a.merge, prune: a.prune,
      }));
    case "style":
      return plugin("ui_style", clean({
        sheet: a.sheet, tokens: a.tokens, rules: a.rules, remove: a.remove, derives: a.derives, link: a.link, base: a.base,
      }));
    case "theme": return plugin("ui_theme", clean({ theme: a.theme }));
    case "lint": return plugin("ui_lint", clean({ path: a.path, screens: a.screens }));
    case "inspect":
      if (!has(a.path)) return missing("ui", "inspect", "`path`");
      // scan: the full texts for the lure scan (lib/luau/lures.mjs), which drops them after
      return plugin("ui_inspect", { path: a.path, scan: true });
    case "export":
      if (!has(a.path)) return missing("ui", "export", "`path`", "a ScreenGui, e.g. StarterGui.Shop");
      return plugin("ui_export", clean({ path: a.path, sheet: a.sheet, apply: a.apply === true }));
    case "convert": {
      if (!has(a.page)) return missing("ui", "convert", "`page`", "the approved mockup's file, e.g. C:/game/mockups/shop.html");
      const flags = { apply: flag(a.apply), upload: flag(a.upload), replace: flag(a.replace) };
      for (const k of Object.keys(flags)) if (flags[k] === null) return { kind: "error", error: `ui convert: ${k} must be true or false.` };
      return local("ui_convert", clean({ page: a.page, desktop: a.desktop, name: a.name, parent: a.parent ?? "StarterGui", ...flags }));
    }
  }
}

function animation(a) {
  switch (a.action) {
    case "rig": {
      const kind = a.kind ?? "R15";
      if (kind === "custom" && (!has(a.root) || !isList(a.joints))) return missing("animation", "rig", "`root` and `joints` for a custom rig");
      return plugin("anim_rig", clean({ kind, user_id: a.user_id, name: a.name, parent: a.parent, position: a.position, root: a.root, joints: a.joints }));
    }
    case "joints":
      if (!has(a.rig)) return missing("animation", "joints", "`rig`");
      return plugin("anim_joints", { rig: a.rig });
    case "create":
      if (!has(a.rig) || !isList(a.keyframes)) return missing("animation", "create", "`rig` and `keyframes`");
      return plugin("anim_create", clean({
        rig: a.rig, name: a.name ?? "Animation", keyframes: a.keyframes, markers: a.markers,
        looped: a.looped === true, priority: a.priority ?? "Action", save_to: a.save_to,
      }));
    case "preview":
      if (!has(a.rig) || (!has(a.animation) && !has(a.asset_id))) return missing("animation", "preview", "`rig` and `animation` (or `asset_id`)");
      return plugin("anim_preview", clean({
        rig: a.rig, animation: a.animation, asset_id: a.asset_id, time: a.time,
        play_seconds: a.play_seconds, speed: a.speed,
      }));
    case "stop":
      if (!has(a.rig)) return missing("animation", "stop", "`rig`");
      return plugin("anim_stop", { rig: a.rig });
    case "info":
      if (!has(a.animation)) return missing("animation", "info", "`animation`");
      return plugin("anim_info", { animation: a.animation });
    case "publish":
      if (!has(a.animation)) return missing("animation", "publish", "`animation` (the KeyframeSequence path)");
      return local("anim_publish", clean({ animation: a.animation, name: a.name, description: a.description }));
  }
}

function vfx(a) {
  switch (a.action) {
    case "create":
      if (!has(a.preset)) return missing("vfx", "create", "`preset`");
      if (a.preset === "beam" && (!has(a.from) || !has(a.to))) return missing("vfx", "create", "`from` and `to` for a beam");
      if (a.preset !== "beam" && !a.template && !has(a.parent) && !isList(a.position)) {
        return missing("vfx", "create", "`parent` or `position` (or `template:true`)");
      }
      return plugin("vfx_create", clean({
        preset: a.preset, parent: a.parent, position: a.position, from: a.from, to: a.to,
        properties: a.properties, name: a.name, template: a.template === true,
      }));
    case "emit":
      if (!isList(a.paths)) return missing("vfx", "emit", "`paths`");
      return plugin("vfx_emit", clean({ paths: a.paths, count: a.count }));
    case "presets": return plugin("vfx_presets", {});
  }
}

function audio(a) {
  switch (a.action) {
    case "preview":
      if (!has(a.sound_id)) return missing("audio", "preview", "`sound_id`");
      return plugin("audio_preview", clean({ sound_id: a.sound_id, duration: a.duration ?? 3, volume: a.volume ?? 0.5, position: a.position }));
    case "create":
      if (!isList(a.items) && !isList(a.groups)) return missing("audio", "create", "`items` or `groups`");
      return plugin("audio_create", clean({ items: a.items, groups: a.groups }));
    case "inspect": return plugin("audio_inspect", { root: a.root ?? "game" });
    case "stop": return plugin("audio_stop", {});
  }
}

const SCRIPT_MODES = ["strip", "quarantine", "keep"];
// What an asset is for: the judge flags a "prop" with scripts and nothing to see.
export const INTENTS = ["prop", "ui", "lighting", "vfx", "audio", "any"];
const badIntent = (act, intent) => (intent !== undefined && !INTENTS.includes(intent)
  ? { kind: "error", error: `asset ${act}: intent must be one of ${INTENTS.join(", ")}.` } : null);

function asset(a) {
  switch (a.action) {
    case "search":
      return local("asset_search", clean({
        query: a.query, category: a.category, sort: a.sort, limit: a.limit, page: a.page, free_only: a.free_only,
        verified_only: a.verified_only, audio_type: a.audio_type, duration: a.duration,
      }));
    case "info":
      if (!has(a.asset_id)) return missing("asset", "info", "`asset_id`");
      // scan: the whole description for the lure scan (lib/luau/lures.mjs), which cuts it to 300 bytes after
      return plugin("get_asset_info", clean({ asset_id: a.asset_id, info_type: a.info_type, scan: true }));
    case "insert":
      // lib/assets/asset-vet.mjs: the plugin collects and applies `scripts`, the server judges
      if (!has(a.asset_id)) return missing("asset", "insert", "`asset_id`");
      if (a.scripts !== undefined && !SCRIPT_MODES.includes(a.scripts)) {
        return { kind: "error", error: `asset insert: scripts must be one of ${SCRIPT_MODES.join(", ")}.` };
      }
      return badIntent("insert", a.intent) ?? local("asset_insert", clean({
        asset_id: a.asset_id, parent: a.parent ?? "Workspace", scripts: a.scripts, allow_live: a.allow_live,
        retry: a.retry ? true : undefined, name: a.retry ? a.name : undefined, intent: a.intent,
      }));
    case "scan":
      if (!has(a.path)) return missing("asset", "scan", "`path` (the subtree to collect and judge)");
      return badIntent("scan", a.intent) ?? local("asset_scan", clean({ path: a.path, cursor: a.cursor, intent: a.intent }));
    case "kit_audit":
      // lib/assets/kit-audit.mjs: read-only; the plugin collects, the server judges and plans
      if (!has(a.path)) return missing("asset", "kit_audit", "`path` (the kit's root, already in the place)");
      return badIntent("kit_audit", a.intent) ?? local("asset_kit_audit", clean({ path: a.path, cursor: a.cursor, intent: a.intent }));
    case "upload":
      if (!has(a.file)) return missing("asset", "upload", "`file` (absolute path)");
      return local("asset_upload", clean({ file: a.file, name: a.name, asset_type: a.asset_type, description: a.description }));
    case "import":
      if (!has(a.file)) return missing("asset", "import", "`file` (the exported .glb path)");
      return local("asset_import", clean({ local_path: a.file, parent_path: a.parent ?? "Workspace", name: a.name }));
  }
}

// The mesh tool's edit operations (the plugin's MESH_OPS; plugin-contract checks they match).
export const MESH_OPS = [
  "add", "move", "rotate", "scale", "twist", "taper", "bend", "noise", "jitter", "inflate", "spherify", "smooth",
  "flatten", "wave", "stroke", "subdivide", "extrude", "inset", "flip", "delete", "triangulate", "quadify", "mirror",
  "solidify", "weld", "clean", "paint", "gradient", "color_noise", "cavity", "uv", "shade", "origin", "run", "settle",
];

// Checks `ops` before Studio sees it. Returns an error descriptor or null.
function checkMeshOps(act, ops) {
  if (!Array.isArray(ops)) return missing("mesh", act, "`ops` as a list of {op, ...}");
  for (const [i, o] of ops.entries()) {
    if (!o || typeof o !== "object" || Array.isArray(o) || typeof o.op !== "string") {
      return { kind: "error", error: `mesh ${act}: ops[${i + 1}] must be an object with an "op" name.` };
    }
    if (!MESH_OPS.includes(o.op)) {
      return { kind: "error", error: `mesh ${act}: ops[${i + 1}] has unknown op "${o.op}" (${MESH_OPS.join(", ")}).` };
    }
  }
  return null;
}

const MESH_SHAPE_KEYS = ["shape", "size", "segments", "bevel", "bevel_segments", "sides", "rings", "detail", "kind", "top_scale", "caps"];

function mesh(a) {
  switch (a.action) {
    case "create": {
      if (a.ops !== undefined) {
        const bad = checkMeshOps("create", a.ops);
        if (bad) return bad;
      }
      const shape = Object.fromEntries(MESH_SHAPE_KEYS.map((k) => [k, a[k]]));
      // Without `parent`, a conversion (`from`) goes next to its source.
      return plugin("mesh_create", clean({
        ...shape, from: a.from, replace: a.replace, ops: a.ops, space: a.space,
        position: a.position, rotation: a.rotation, cframe: a.cframe, span: a.span, name: a.name, parent: a.parent ?? (a.from === undefined ? "Workspace" : undefined),
        color: a.color, material: a.material, properties: a.properties, smooth: a.smooth, collision: a.collision,
      }));
    }
    case "edit": {
      if (!has(a.path)) return missing("mesh", "edit", "`path` (a MeshPart made by mesh create)");
      // `collision` alone rebakes with that collision fidelity
      if (!isList(a.ops) && !has(a.collision)) return missing("mesh", "edit", "`ops` (a list of {op, ...}) or `collision`");
      const ops = a.ops ?? [];
      const bad = checkMeshOps("edit", ops);
      if (bad) return bad;
      return plugin("mesh_edit", clean({ path: a.path, ops, space: a.space, collision: a.collision }));
    }
    case "info": return plugin("mesh_info", clean({ path: a.path, paths: a.paths }));
    case "restore": return plugin("mesh_restore", clean({ paths: a.paths ?? (has(a.path) ? [a.path] : undefined), force: a.force }));
    case "publish":
      if (!has(a.path)) return missing("mesh", "publish", "`path`");
      return plugin("mesh_publish", clean({ path: a.path, name: a.name, description: a.description, collision: a.collision }));
  }
}

function playtest(a) {
  switch (a.action) {
    case "start": return plugin("start_stop_play", { mode: a.mode ?? "start_play" });
    case "stop": return plugin("start_stop_play", { mode: "stop" });
    case "run": {
      const client = has(a.client_code);
      const pointer = flag(a.virtual_pointer);
      if (pointer === null) return { kind: "error", error: "playtest run: virtual_pointer must be true or false." };
      if (pointer && (!client || typeof a.client_code !== "string")) return missing("playtest", "run", "`client_code` with virtual_pointer:true");
      if (!has(a.code) && !client) return missing("playtest", "run", "`code` (or `client_code`)");
      const mode = a.mode ?? "start_play";
      if (client && mode === "run_server") return { kind: "error", error: "playtest run: client_code needs a player, so mode start_play (not run_server)." };
      return plugin("run_script_in_play_mode", clean({
        code: a.code, timeout: a.timeout ?? 30, mode,
        client_code: client ? (pointer ? withVirtualPointer(a.client_code) : a.client_code) : undefined, client_timeout: client ? a.client_timeout_s ?? 15 : undefined,
      }));
    }
    case "debug": {
      const bps = a.breakpoints ?? [];
      if (!Array.isArray(bps) || (!bps.length && !has(a.break_on))) return missing("playtest", "debug", "`breakpoints` [{path, line}] or `break_on`");
      if (bps.length > 20) return { kind: "error", error: "playtest debug: at most 20 breakpoints." };
      const bad = bps.findIndex((b) => !b || typeof b !== "object" || !has(b.path) || !Number.isInteger(b.line) || b.line < 1);
      if (bad >= 0) return { kind: "error", error: `playtest debug: breakpoints[${bad}] needs \`path\` (a script) and \`line\` (a whole number from 1).` };
      const client = has(a.client_code);
      const mode = a.mode ?? "start_play";
      if (client && mode === "run_server") return { kind: "error", error: "playtest debug: client_code needs a player, so mode start_play (not run_server)." };
      const clamp = (v, def, lo, hi) => Math.min(hi, Math.max(lo, Math.floor(Number.isFinite(Number(v)) ? Number(v) : def)));
      return plugin("run_script_in_play_mode", clean({
        code: has(a.code) ? a.code : undefined, timeout: a.timeout ?? 30, mode,
        client_code: client ? a.client_code : undefined, client_timeout: client ? a.client_timeout_s ?? 15 : undefined,
        debug: clean({
          breakpoints: bps.map((b) => clean({ path: b.path, line: b.line, condition: has(b.condition) ? b.condition : undefined, log: has(b.log) ? b.log : undefined })),
          watch: isList(a.watch) ? a.watch.filter(has).slice(0, 10) : undefined,
          steps: clamp(a.steps, 0, 0, 20), max_hits: clamp(a.max_hits, 1, 1, 10), depth: clamp(a.depth, 1, 0, 2),
          break_on: a.break_on,
        }),
      }));
    }
    case "console":
      return plugin("get_console_output", clean({
        lines: a.lines ?? 30, channels: a.channels, since_seconds: a.since_seconds,
        pattern: a.pattern, clear: a.clear === true,
      }));
    case "input":
      if (!isList(a.actions)) return missing("playtest", "input", "`actions`");
      return plugin("virtual_input", { actions: a.actions });
    case "player": return plugin("get_player_info", clean({ playerName: a.player }));
    case "move":
      if (!isList(a.direction)) return missing("playtest", "move", "`direction` [x,y,z]");
      return plugin("humanoid_move", clean({ direction: a.direction, duration: a.duration ?? 1, jump: a.jump, player: a.player, path: a.npc }));
    case "walk": {
      // engine "npc": the old PathfindingService NPC walk, kept until the follower climbs and swims (M6)
      if (a.engine === "npc") {
        if (!isList(a.start) || !isList(a.goal)) return missing("playtest", "walk", "`start` and `goal`");
        return plugin("npc_walk_path", clean({ start: a.start, goal: a.goal, timeout: a.timeout ?? 30 }));
      }
      if (!has(a.goal) && !isList(a.goal)) return missing("playtest", "walk", "`goal` (a path or [x,y,z])");
      // the bench's arguments (several runs in one test, a course's numbers) are not in the schema
      const bench = process.env.ROBLOX_MCP_BENCH === "1" ? { runs: a.runs, agent: a.agent, plan_agent: a.plan_agent } : {};
      return plugin("route_walk", clean({ goal: a.goal, start: a.start, course: a.course, timeout: a.timeout ?? 60, ...bench }));
    }
    case "npc":
      return plugin("create_humanoid_model", clean({ user_id: a.user_id, parent: "Workspace", name: a.name, position: a.position }));
    case "give_tool":
      if (!has(a.tool)) return missing("playtest", "give_tool", "`tool`");
      return plugin("give_tool", clean({ toolPath: a.tool, playerName: a.player, destination: a.destination ?? "Backpack" }));
    case "fire_remote":
      if (!has(a.remote)) return missing("playtest", "fire_remote", "`remote`");
      return plugin("fire_remote", clean({ path: a.remote, args: a.args ?? [], playerName: a.player }));
    case "profile": return plugin("profile_play_mode", { duration: a.duration ?? 3 });
  }
}

function view(a) {
  switch (a.action) {
    case "screenshot":
      return local("screenshot", clean({ region: a.region, max_width: a.max_width, format: a.format ?? "jpeg", source: a.source, frames: a.frames, interval: a.interval }));
    case "diff":
      return local("screenshot_diff", clean({ delay_seconds: a.delay_seconds ?? 1, threshold: a.threshold ?? 10, source: a.source }));
    case "camera":
      if (has(a.save)) return plugin("snapshot_camera", { name: a.save });
      if (has(a.restore)) return plugin("restore_camera", { name: a.restore });
      if (!has(a.preset) && !(isList(a.position) && isList(a.look_at))) {
        return missing("view", "camera", "`preset` (+`target`), `position`+`look_at`, `save`, or `restore`");
      }
      return plugin("set_camera", clean({ preset: a.preset, target_path: a.target, distance: a.distance, position: a.position, look_at: a.look_at }));
    case "select":
      if (!isList(a.paths)) return missing("view", "select", "`paths`");
      return plugin("select_instance", clean({ paths: a.paths, focus: a.focus }));
    case "highlight":
      if (!isList(a.paths)) return missing("view", "highlight", "`paths`");
      return plugin("view_highlight", clean({ paths: a.paths, color: a.color }));
    case "marker":
      if (!has(a.label) || (!isList(a.position) && !has(a.target))) return missing("view", "marker", "`label` and `position` or `target`");
      return plugin("view_marker", clean({ label: a.label, position: a.position, target: a.target, color: a.color }));
    case "clear": return plugin("view_clear", {});
  }
}

function design(a) {
  switch (a.action) {
    case "fetch":
      if (!has(a.url)) return missing("design", "fetch", "`url`");
      return local("design_fetch", clean({ url: a.url, max_images: a.max_images, name: a.name, note: a.note }));
    case "generate":
      if (!has(a.prompt)) return missing("design", "generate", "`prompt`");
      return local("design_generate", clean({ prompt: a.prompt, size: a.size, provider: a.provider, references: a.references, name: a.name, note: a.note }));
    case "sketch":
      if (!isList(a.pixels) && !isList(a.shapes)) return missing("design", "sketch", "`pixels` (+`palette`) or `shapes`");
      return local("design_sketch", clean({
        pixels: a.pixels, palette: a.palette, scale: a.scale, shapes: a.shapes, width: a.width,
        height: a.height, background: a.background, name: a.name, note: a.note,
      }));
    case "list": return local("design_list", {});
    case "show":
      if (!has(a.name) && !has(a.path)) return missing("design", "show", "`name` or `path`");
      return local("design_show", clean({ name: a.name, path: a.path }));
  }
}

// monetize writes change a live game, so its arguments are checked here: null
// means not given, for_sale takes true/false (or "true"/"false" from clients
// that stringify), and ids, prices, and sizes are whole numbers. Each action
// passes on only its own fields.
const MONETIZE_FIELDS = {
  list: ["universe", "kind"],
  create: ["universe", "kind", "name", "price", "description", "icon", "for_sale"],
  update: ["universe", "kind", "id", "name", "price", "description", "icon", "for_sale"],
  check: ["universe"],
  settings: ["universe", "place", "server_size"],
};
const MONETIZE_NUMBERS = ["universe", "id", "price", "place", "server_size"];
const MONETIZE_CHANGES = ["name", "price", "description", "icon", "for_sale"];

function monetizeArgs(act, a) {
  const out = {};
  for (const f of MONETIZE_FIELDS[act]) if (a[f] !== undefined && a[f] !== null) out[f] = a[f];
  const bad = (msg) => ({ error: `monetize ${act}: ${msg}` });
  if ("kind" in out && out.kind !== "product" && out.kind !== "pass") return bad(`kind must be product or pass (got ${JSON.stringify(out.kind)}).`);
  if (out.for_sale === "true" || out.for_sale === "false") out.for_sale = out.for_sale === "true";
  if ("for_sale" in out && typeof out.for_sale !== "boolean") return bad(`for_sale must be true or false (got ${JSON.stringify(out.for_sale)}).`);
  for (const f of MONETIZE_NUMBERS) {
    if (!(f in out)) continue;
    const n = typeof out[f] === "boolean" || out[f] === "" ? NaN : Number(out[f]);
    if (!Number.isInteger(n) || n < 1) {
      return bad(`${f} must be a whole number${f === "price" ? " of Robux" : ""}, 1 or more (got ${JSON.stringify(out[f])}).`);
    }
    out[f] = n;
  }
  return { args: out };
}

function monetize(a) {
  if (!Object.hasOwn(MONETIZE_FIELDS, a.action)) return undefined;
  const { args, error } = monetizeArgs(a.action, a);
  if (error) return { kind: "error", error };
  if (a.action === "create") {
    if (!has(args.kind) || !has(args.name)) return missing("monetize", "create", "`kind` (product|pass) and `name`");
    // A product starts on sale; a pass starts off sale (it shows in the Store tab at once).
    if (!has(args.price) && (args.for_sale ?? args.kind === "product")) {
      return missing("monetize", "create", "`price` (whole Robux)", "Or pass for_sale: false to create it off sale.");
    }
  }
  if (a.action === "update") {
    if (!has(args.kind) || !has(args.id)) return missing("monetize", "update", "`kind` (product|pass) and `id`");
    if (MONETIZE_CHANGES.every((f) => !(f in args))) {
      return missing("monetize", "update", "a field to change (name, price, description, icon, or for_sale)");
    }
  }
  return local(`monetize_${a.action}`, args);
}

// uikit runs on the server (lib/uikit): each action passes on only its own fields.
// A spec some clients send as JSON text is parsed here.
const UIKIT_FIELDS = {
  catalog: ["component", "theme"],
  build: ["spec", "theme", "replace"],
  check: ["path"],
  retheme: ["path", "theme"],
};

function uikit(a) {
  if (!Object.hasOwn(UIKIT_FIELDS, a.action)) return undefined;
  const args = {};
  for (const f of UIKIT_FIELDS[a.action]) if (a[f] !== undefined && a[f] !== null) args[f] = a[f];
  if (args.replace === "true" || args.replace === "false") args.replace = args.replace === "true";
  if (a.action === "build") {
    if (!has(args.spec)) return missing("uikit", "build", "`spec` (a list of components; uikit catalog shows them)");
    if (typeof args.spec === "string") {
      try {
        args.spec = JSON.parse(args.spec);
      } catch {
        return { kind: "error", error: "uikit build: spec must be a component or a list of them, as JSON (uikit catalog has examples)." };
      }
    }
  }
  if (a.action === "retheme" && (!has(args.path) || !has(args.theme))) return missing("uikit", "retheme", "`path` and `theme`");
  return local(`uikit_${a.action}`, args);
}

const TRANSLATORS = {
  studio, explore, instance, build, terrain, environment, script, ui,
  animation, vfx, audio, asset, mesh, playtest, view, design, monetize, uikit,
};

/**
 * @param {string} tool
 * @param {object} args
 * @returns {{kind:"plugin",command:string,payload:object}|{kind:"local",op:string,args:object}|{kind:"error",error:string}}
 */
export function translate(tool, args = {}) {
  const fn = TRANSLATORS[tool];
  if (!fn) return { kind: "error", error: `unknown tool: ${tool}` };
  const valid = actionsOf(tool).join(", ");
  if (!has(args.action)) return { kind: "error", error: `${tool}: missing \`action\` (${valid}).` };
  const out = fn(args);
  if (!out) return { kind: "error", error: `${tool}: unknown action \`${args.action}\` (${valid}).` };
  const approve = approveArg(tool, args);
  if (approve.error) return { kind: "error", error: approve.error };
  if (approve.names && (out.kind === "plugin" || out.op === "script_test")) out.approve = approve.names;
  return out;
}

// `approve` (security-04): the capabilities the user agreed to in chat, on the
// tools that declare it. It is checked here and kept beside the payload: the
// guard reads it, the plugin never sees it. A bare string is one name.
const APPROVE_TOOLS = new Set(TOOLS.filter((t) => t.inputSchema.properties?.approve).map((t) => t.name));

function approveArg(tool, args) {
  if (!APPROVE_TOOLS.has(tool) || args.approve === undefined || args.approve === null) return {};
  const names = typeof args.approve === "string" ? [args.approve] : args.approve;
  const bad = Array.isArray(names) ? names.filter((n) => !APPROVE_CAPABILITIES.includes(n)) : [args.approve];
  if (bad.length) {
    return { error: `${tool} ${args.action}: approve takes capability names (${APPROVE_CAPABILITIES.join(", ")}), not ${JSON.stringify(bad[0])}.` };
  }
  return names.length ? { names: [...new Set(names)] } : {};
}

export const TRANSLATED_TOOLS = Object.keys(TRANSLATORS);
