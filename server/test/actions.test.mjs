import { test } from "node:test";
import assert from "node:assert/strict";
import { translate, TRANSLATED_TOOLS } from "../lib/actions.mjs";
import { TOOLS, actionsOf } from "../tools.mjs";

// One complete call per action and where it must go: [args, "plugin:<command>" | "local:<op>"].
const CASES = {
  studio: {
    status: [{}, "local:status"],
    list: [{}, "local:list_studios"],
    attach: [{ studio: "abc" }, "local:attach_studio"],
    detach: [{}, "local:detach_studio"],
    join: [{ studio: "abc" }, "local:studio_join"],
    name: [{ name: "HUD UI" }, "local:studio_name"],
    lease: [{ paths: ["Workspace.Arena"] }, "local:studio_lease"],
    release: [{}, "local:studio_release"],
    who: [{}, "local:studio_who"],
  },
  explore: {
    overview: [{}, "plugin:workspace_overview"],
    tree: [{ path: "Workspace", depth: 3 }, "plugin:get_tree"],
    inspect: [{ paths: ["Workspace.A"] }, "plugin:inspect"],
    find: [{ name: "Coin" }, "plugin:find"],
    selection: [{}, "plugin:get_selection"],
    read_script: [{ path: "ServerScriptService.Main" }, "plugin:read_script"],
    grep: [{ pattern: "Touched" }, "plugin:script_grep"],
    raycast: [{ from: [0, 10, 0], direction: [0, -1, 0] }, "plugin:raycast"],
    region: [{ center: [0, 0, 0], radius: 10 }, "plugin:get_parts_in_region"],
    pathfind: [{ start: [0, 0, 0], goal: [10, 0, 0] }, "plugin:find_path"],
    route: [{ goal: "Workspace.Obby.Finish" }, "plugin:route_plan"],
    snapshot: [{}, "plugin:diff_workspace"],
    diff: [{}, "plugin:diff_workspace"],
  },
  instance: {
    create: [{ items: [{ class: "Part" }] }, "plugin:instance_create"],
    set: [{ items: [{ path: "Workspace.A", properties: { Anchored: true } }] }, "plugin:instance_set"],
    delete: [{ paths: ["Workspace.A"] }, "plugin:instance_delete"],
    clone: [{ path: "Workspace.A", pattern: "grid", count_x: 3, count_z: 2 }, "plugin:instance_clone"],
    undo: [{ count: 2 }, "plugin:undo"],
    redo: [{}, "plugin:redo"],
    restore: [{ snapshot: "before", paths: ["Workspace.Map"] }, "plugin:instance_restore"],
  },
  build: {
    align: [{ source: "Workspace.Lamp", target: "Workspace.Table", side: "+y" }, "plugin:build_align"],
    drop: [{ paths: ["Workspace.Crate"] }, "plugin:build_drop"],
    pivot: [{ paths: ["Workspace.Door"], rotate: [0, 90, 0] }, "plugin:build_pivot"],
    group: [{ paths: ["Workspace.A", "Workspace.B"], name: "House" }, "plugin:build_group"],
    csg: [{ paths: ["Workspace.Wall", "Workspace.Hole"], mode: "subtract" }, "plugin:build_csg"],
    weld: [{ root: "Workspace.Car" }, "plugin:build_weld"],
    collision: [{ paths: ["Workspace.Ghost"], group: "Ghosts" }, "plugin:build_collision"],
    voxels: [{ grid: ["RR"], palette: { R: "#ff0000" } }, "plugin:build_voxels"],
    scatter: [{ templates: ["ServerStorage.Tree"], count: 20, min: [-50, 100, -50], max: [50, -10, 50] }, "plugin:build_scatter"],
    texture: [{ paths: ["Workspace.Map"], tile: 4, layout: "centered" }, "plugin:build_texture"],
    lint: [{}, "plugin:build_lint"],
  },
  terrain: {
    fill: [{ shape: "ball", material: "Grass", center: [0, 0, 0], radius: 10 }, "plugin:terrain_fill"],
    replace: [{ min: [0, 0, 0], max: [8, 8, 8], material: "Grass", to_material: "Sand" }, "plugin:terrain_replace"],
    clear: [{ all: true }, "plugin:terrain_clear"],
    generate: [{ min: [-256, 0, -256], max: [256, 0, 256] }, "plugin:terrain_generate"],
  },
  environment: {
    apply: [{ preset: "sunset" }, "plugin:environment_apply"],
    inspect: [{}, "plugin:environment_inspect"],
  },
  script: {
    write: [{ items: [{ path: "ServerScriptService.Main", source: "print(1)" }] }, "plugin:script_write"],
    edit: [{ path: "ServerScriptService.Main", edits: [{ find: "1", replace: "2" }] }, "plugin:script_edit"],
    revert: [{ path: "ServerScriptService.Main", to_hash: "811c9dc5" }, "plugin:script_revert"],
    check: [{ source: "print(1)" }, "plugin:script_check"],
    lint: [{}, "local:script_lint"],
    typecheck: [{}, "local:script_typecheck"],
    install_gaxia: [{}, "local:gaxia_install"],
    sync: [{ project: "C:/dev/game" }, "local:studio_sync"],
    sync_pull: [{ project: "C:/dev/game-studio" }, "local:studio_sync_pull"],
    sync_status: [{}, "local:studio_sync_status"],
    sync_release: [{ project: "C:/dev/game" }, "local:studio_sync_release"],
    run: [{ code: "return 1" }, "plugin:run_luau"],
    test: [{ code: "assert(1 == 1)" }, "local:script_test"],
    install: [{ kit: "admin-panel" }, "local:script_install"],
  },
  ui: {
    build: [{ tree: { class: "ScreenGui", name: "HUD" } }, "plugin:ui_build"],
    style: [{ sheet: "ShopStyle", rules: [{ selector: ".Panel", props: { BackgroundColor3: "$Surface" } }] }, "plugin:ui_style"],
    theme: [{}, "plugin:ui_theme"],
    lint: [{}, "plugin:ui_lint"],
    inspect: [{ path: "StarterGui.HUD" }, "plugin:ui_inspect"],
    export: [{ path: "StarterGui.Shop" }, "plugin:ui_export"],
    convert: [{ page: "C:/mockups/shop.html" }, "local:ui_convert"],
  },
  animation: {
    rig: [{}, "plugin:anim_rig"],
    joints: [{ rig: "Workspace.Rig" }, "plugin:anim_joints"],
    create: [{ rig: "Workspace.Rig", keyframes: [{ time: 0, poses: {} }] }, "plugin:anim_create"],
    preview: [{ rig: "Workspace.Rig", animation: "ServerStorage.Wave", time: 0.5 }, "plugin:anim_preview"],
    stop: [{ rig: "Workspace.Rig" }, "plugin:anim_stop"],
    info: [{ animation: "ServerStorage.Wave" }, "plugin:anim_info"],
    publish: [{ animation: "ServerStorage.Wave" }, "local:anim_publish"],
  },
  vfx: {
    create: [{ preset: "fire", parent: "Workspace.Torch" }, "plugin:vfx_create"],
    emit: [{ paths: ["Workspace.Boom"] }, "plugin:vfx_emit"],
    presets: [{}, "plugin:vfx_presets"],
  },
  audio: {
    preview: [{ sound_id: 123 }, "plugin:audio_preview"],
    create: [{ items: [{ sound_id: 123 }] }, "plugin:audio_create"],
    inspect: [{}, "plugin:audio_inspect"],
    stop: [{}, "plugin:audio_stop"],
  },
  asset: {
    search: [{ query: "tree" }, "local:asset_search"],
    info: [{ asset_id: 1 }, "plugin:get_asset_info"],
    insert: [{ asset_id: 1 }, "local:asset_insert"],
    scan: [{ path: "Workspace.Kit" }, "local:asset_scan"],
    kit_audit: [{ path: "ServerStorage.Quarantine_5" }, "local:asset_kit_audit"],
    upload: [{ file: "C:/x.png" }, "local:asset_upload"],
    import: [{ file: "C:/x.glb" }, "local:asset_import"],
  },
  mesh: {
    create: [{ shape: "sphere", ops: [{ op: "noise", amount: 0.2 }] }, "plugin:mesh_create"],
    edit: [{ path: "Workspace.Rock", ops: [{ op: "stroke", brush: "draw", points: [[0, 1, 0]] }] }, "plugin:mesh_edit"],
    info: [{}, "plugin:mesh_info"],
    restore: [{}, "plugin:mesh_restore"],
    publish: [{ path: "Workspace.Rock" }, "plugin:mesh_publish"],
  },
  playtest: {
    start: [{}, "plugin:start_stop_play"],
    stop: [{}, "plugin:start_stop_play"],
    run: [{ code: "return 1" }, "plugin:run_script_in_play_mode"],
    console: [{}, "plugin:get_console_output"],
    input: [{ actions: [{ type: "wait", duration: 1 }] }, "plugin:virtual_input"],
    player: [{}, "plugin:get_player_info"],
    move: [{ direction: [0, 0, -1] }, "plugin:humanoid_move"],
    walk: [{ goal: "Workspace.Obby.Finish" }, "plugin:route_walk"],
    npc: [{}, "plugin:create_humanoid_model"],
    give_tool: [{ tool: "ServerStorage.Sword" }, "plugin:give_tool"],
    fire_remote: [{ remote: "ReplicatedStorage.Ping" }, "plugin:fire_remote"],
    profile: [{}, "plugin:profile_play_mode"],
    debug: [{ breakpoints: [{ path: "ServerScriptService.Shop", line: 12 }] }, "plugin:run_script_in_play_mode"],
  },
  view: {
    screenshot: [{}, "local:screenshot"],
    diff: [{ delay_seconds: 0.5 }, "local:screenshot_diff"],
    camera: [{ preset: "front", target: "Workspace.Rig" }, "plugin:set_camera"],
    select: [{ paths: ["Workspace.A"] }, "plugin:select_instance"],
    highlight: [{ paths: ["Workspace.A"] }, "plugin:view_highlight"],
    marker: [{ label: "spawn", position: [0, 5, 0] }, "plugin:view_marker"],
    clear: [{}, "plugin:view_clear"],
  },
  design: {
    fetch: [{ url: "https://example.com/a.png" }, "local:design_fetch"],
    generate: [{ prompt: "a castle" }, "local:design_generate"],
    sketch: [{ pixels: ["ab"], palette: { a: "#000", b: "#fff" } }, "local:design_sketch"],
    list: [{}, "local:design_list"],
    show: [{ name: "castle" }, "local:design_show"],
  },
  monetize: {
    list: [{}, "local:monetize_list"],
    create: [{ kind: "product", name: "Residue 100", price: 25 }, "local:monetize_create"],
    update: [{ kind: "pass", id: 3003, for_sale: false }, "local:monetize_update"],
    check: [{}, "local:monetize_check"],
    settings: [{ server_size: 4 }, "local:monetize_settings"],
  },
  uikit: {
    catalog: [{}, "local:uikit_catalog"],
    build: [{ spec: [{ use: "Panel", name: "Shop", title: "Shop" }], theme: "after-hours" }, "local:uikit_build"],
    check: [{}, "local:uikit_check"],
    retheme: [{ path: "StarterGui.Shop", theme: "candy-night" }, "local:uikit_retheme"],
  },
};

const where = (d) => (d.kind === "plugin" ? `plugin:${d.command}` : d.kind === "local" ? `local:${d.op}` : `error:${d.error}`);

test("every tool has a translator and every action a test case", () => {
  assert.deepEqual([...TRANSLATED_TOOLS].sort(), TOOLS.map((t) => t.name).sort());
  for (const t of TOOLS) {
    assert.deepEqual(Object.keys(CASES[t.name] || {}).sort(), [...actionsOf(t.name)].sort(), `cases for ${t.name}`);
  }
});

test("every action translates to its plugin command or local op", () => {
  for (const [tool, actions] of Object.entries(CASES)) {
    for (const [action, [args, expected]] of Object.entries(actions)) {
      const d = translate(tool, { action, ...args });
      assert.equal(where(d), expected, `${tool} ${action}`);
    }
  }
});

test("studio_target never leaks into a plugin payload", () => {
  for (const [tool, actions] of Object.entries(CASES)) {
    for (const [action, [args]] of Object.entries(actions)) {
      const d = translate(tool, { action, ...args, studio_target: "abc" });
      if (d.kind === "plugin") assert.ok(!("studio_target" in d.payload), `${tool} ${action}`);
    }
  }
});

test("missing and unknown actions name the valid ones", () => {
  assert.match(translate("build", {}).error, /build: missing `action` \(align, drop, pivot/);
  assert.match(translate("build", { action: "fly" }).error, /unknown action `fly` \(align, drop/);
  assert.match(translate("nope", { action: "x" }).error, /unknown tool: nope/);
  // Names every object inherits aren't actions.
  for (const action of ["constructor", "toString", "__proto__"]) {
    assert.match(translate("monetize", { action }).error, /unknown action/);
  }
});

test("incomplete calls fail fast with the missing parameter", () => {
  const cases = [
    ["explore", { action: "inspect" }, /missing `paths`/],
    ["explore", { action: "find" }, /Pass at least one of name, class_name, tag, attribute/],
    ["explore", { action: "region", center: [0, 0, 0] }, /center`\+`radius` or `min`\+`max`/],
    ["instance", { action: "create" }, /missing `items`/],
    ["instance", { action: "clone", path: "A", pattern: "radial", count: 4 }, /`count` and `radius`/],
    ["build", { action: "voxels", grid: ["a"] }, /missing `palette`/],
    ["build", { action: "csg", paths: ["A"], mode: "union" }, /at least two `paths`/],
    ["build", { action: "pivot", paths: ["A"] }, /one of position, rotation, look_at, offset, rotate/],
    ["terrain", { action: "clear" }, /`all:true`/],
    ["script", { action: "edit", path: "A" }, /`path` and `edits`/],
    ["script", { action: "revert", path: "A" }, /`path` and `to_hash`/],
    ["script", { action: "revert", to_hash: "811c9dc5" }, /`path` and `to_hash`/],
    ["script", { action: "revert", path: "A", to_hash: "H1" }, /to_hash must be an 8-hex-digit `hash`/],
    ["script", { action: "edit", path: "A", edits: [{ find: "a", replace: "b" }], expected_hash: "abc" }, /expected_hash must be an 8-hex-digit/],
    ["script", { action: "write", items: [{ path: "A", source: "x" }, { path: "B", source: "y", expected_hash: 5 }] }, /items\[1\]\.expected_hash must be/],
    ["script", { action: "write", items: [{ path: "A", source: "x" }], expected_hash: "811c9dc5" }, /put expected_hash on each item/],
    ["script", { action: "lint", rules: ["remote"] }, /rules must be a list of remotes, receipts, data/],
    ["script", { action: "lint", scope: "Workspace", paths: ["ServerScriptService"] }, /scope or paths, not both/],
    ["script", { action: "lint", min_severity: "critical" }, /min_severity must be low, medium or high/],
    ["script", { action: "lint", max_issues: 0 }, /max_issues must be a whole number/],
    ["script", { action: "typecheck", scope: "Workspace", paths: ["ServerScriptService"] }, /script typecheck: pass scope or paths, not both/],
    ["script", { action: "typecheck", max_issues: 1.5 }, /script typecheck: max_issues must be a whole number/],
    ["script", { action: "typecheck", install: "yes" }, /install must be true or false/],
    ["script", { action: "install" }, /missing `kit`/],
    ["script", { action: "install", kit: "admin-panel", path: 5 }, /path must be the instance path/],
    ["script", { action: "install_gaxia", force: "yes" }, /install_gaxia: force must be true or false/],
    ["script", { action: "sync" }, /missing `project`/],
    ["script", { action: "sync", project: "C:/g", overwrite_studio: "Workspace.A" }, /overwrite_studio must be a list/],
    ["script", { action: "sync_pull" }, /missing `project`/],
    ["script", { action: "sync_pull", project: "C:/g", overwrite_studio: ["Workspace.A"] }, /overwrite_studio is only for script sync/],
    ["script", { action: "sync_status", overwrite_studio: [] }, /overwrite_studio is only for script sync/],
    ["script", { action: "sync_release", project: "C:/g", overwrite_studio: ["Workspace.A"] }, /overwrite_studio is only for script sync/],
    ["script", { action: "sync_release", project: "C:/g", force: 1 }, /force must be true or false/],
    ["script", { action: "sync", project: "C:/g", branch: "main" }, /branch is only for script sync_pull/],
    ["script", { action: "sync_pull", project: "C:/g", branch: "" }, /branch is only for script sync_pull/],
    ["ui", { action: "build" }, /missing `tree`/],
    ["ui", { action: "export" }, /missing `path`/],
    ["animation", { action: "rig", kind: "custom" }, /`root` and `joints`/],
    ["animation", { action: "preview", rig: "R" }, /`animation` \(or `asset_id`\)/],
    ["vfx", { action: "create", preset: "beam", from: "A" }, /`from` and `to`/],
    ["vfx", { action: "create", preset: "fire" }, /`parent` or `position`/],
    ["audio", { action: "create" }, /`items` or `groups`/],
    ["asset", { action: "upload" }, /`file`/],
    ["asset", { action: "scan" }, /missing `path`/],
    ["asset", { action: "kit_audit" }, /asset kit_audit: missing `path`/],
    ["asset", { action: "insert", asset_id: 5, scripts: "delete" }, /scripts must be one of strip, quarantine, keep/],
    ["mesh", { action: "edit", ops: [{ op: "move" }] }, /missing `path`/],
    ["mesh", { action: "edit", path: "A" }, /missing `ops` .* or `collision`/],
    ["mesh", { action: "edit", path: "A", ops: [{ op: "melt" }] }, /ops\[1\] has unknown op "melt" \(add, move/],
    ["mesh", { action: "edit", path: "A", ops: [{ op: "move" }, "twist"] }, /ops\[2\] must be an object with an "op" name/],
    ["mesh", { action: "create", ops: { op: "move" } }, /`ops` as a list/],
    ["mesh", { action: "publish" }, /missing `path`/],
    ["view", { action: "camera" }, /`preset`/],
    ["view", { action: "marker", label: "x" }, /`position` or `target`/],
    ["design", { action: "sketch" }, /`pixels`/],
    ["studio", { action: "attach" }, /`studio`/],
    ["studio", { action: "join" }, /studio join: missing `studio`/],
    ["studio", { action: "name", name: "  " }, /studio name: missing `name`/],
    ["studio", { action: "lease" }, /studio lease: missing `paths`/],
    ["studio", { action: "lease", paths: [] }, /studio lease: missing `paths`/],
    ["studio", { action: "release", force: true }, /`paths` with force:true/],
    ["studio", { action: "release", force: "yes" }, /force must be true or false/],
    ["monetize", { action: "create", name: "X", price: 5 }, /`kind` \(product\|pass\) and `name`/],
    ["monetize", { action: "create", kind: "product", name: "X" }, /missing `price`.*for_sale: false/],
    ["monetize", { action: "update", kind: "pass" }, /`kind` \(product\|pass\) and `id`/],
    ["monetize", { action: "update", kind: "pass", id: 5 }, /missing a field to change/],
    ["monetize", { action: "update", kind: "pass", id: 5, name: null }, /missing a field to change/],
    ["monetize", { action: "create", kind: "pass", name: "X", for_sale: true }, /missing `price`/],
    ["monetize", { action: "create", kind: "product", name: "X", price: 2.5 }, /price must be a whole number of Robux, 1 or more/],
    ["monetize", { action: "create", kind: "item", name: "X", price: 5 }, /kind must be product or pass/],
    ["monetize", { action: "update", kind: "pass", id: 5, for_sale: "maybe" }, /for_sale must be true or false/],
    ["monetize", { action: "list", universe: "42/../x" }, /universe must be a whole number/],
    ["monetize", { action: "settings", server_size: 0 }, /server_size must be a whole number/],
    ["playtest", { action: "run" }, /playtest run: missing `code` \(or `client_code`\)/],
    ["playtest", { action: "run", code: "  ", client_code: "" }, /missing `code` \(or `client_code`\)/],
    ["playtest", { action: "run", client_code: "return 1", mode: "run_server" }, /client_code needs a player, so mode start_play/],
    ["playtest", { action: "debug" }, /playtest debug: missing `breakpoints` \[\{path, line\}\] or `break_on`/],
    ["playtest", { action: "debug", breakpoints: [] }, /missing `breakpoints`/],
    ["playtest", { action: "debug", breakpoints: [{ path: "ServerScriptService.Shop" }] }, /breakpoints\[0\] needs `path` \(a script\) and `line`/],
    ["playtest", { action: "debug", breakpoints: [{ path: "S", line: 0 }] }, /breakpoints\[0\] needs/],
    ["playtest", { action: "debug", breakpoints: [{ path: "S", line: 1.5 }] }, /breakpoints\[0\] needs/],
    ["playtest", { action: "debug", breakpoints: Array.from({ length: 21 }, () => ({ path: "S", line: 1 })) }, /at most 20 breakpoints/],
    ["playtest", { action: "debug", break_on: "error", client_code: "return 1", mode: "run_server" }, /playtest debug: client_code needs a player/],
    ["ui", { action: "convert" }, /^ui convert: missing `page`/],
    ["ui", { action: "convert", page: "C:/shop.html", apply: "yes" }, /ui convert: apply must be true or false/],
    ["ui", { action: "convert", page: "C:/shop.html", upload: 1 }, /ui convert: upload must be true or false/],
    ["ui", { action: "convert", page: "C:/shop.html", replace: "all" }, /ui convert: replace must be true or false/],
    ["uikit", { action: "build" }, /missing `spec`/],
    ["uikit", { action: "build", spec: "{not json" }, /spec must be a component or a list of them/],
    ["uikit", { action: "retheme", path: "StarterGui.Shop" }, /`path` and `theme`/],
  ];
  for (const [tool, args, re] of cases) {
    const d = translate(tool, args);
    assert.equal(d.kind, "error", `${tool} ${args.action} should fail`);
    assert.match(d.error, re, `${tool} ${args.action}`);
  }
});

test("deep checkpoints: explore snapshot deep/list and instance restore reach the plugin", () => {
  // The shallow snapshot payload is unchanged; deep and list only add to it.
  assert.deepEqual(translate("explore", { action: "snapshot", snapshot: "a" }).payload, { root: "Workspace", name: "a", action: "snapshot" });
  assert.deepEqual(translate("explore", { action: "snapshot", snapshot: "a", deep: false }).payload, { root: "Workspace", name: "a", action: "snapshot" });
  assert.deepEqual(translate("explore", { action: "snapshot", snapshot: "a", root: "Lighting", deep: true }).payload,
    { root: "Lighting", name: "a", action: "snapshot", deep: true });
  assert.deepEqual(translate("explore", { action: "snapshot", deep: "true" }).payload, { root: "Workspace", name: "default", action: "snapshot", deep: true });
  assert.deepEqual(translate("explore", { action: "snapshot", list: true, snapshot: "a", deep: true }).payload, { action: "list" });
  assert.deepEqual(translate("explore", { action: "snapshot", list: "true" }).payload, { action: "list" });

  assert.deepEqual(translate("instance", { action: "restore", snapshot: "a" }).payload, { snapshot: "a" });
  assert.deepEqual(translate("instance", { action: "restore", snapshot: "a", paths: "Workspace.T.Part", dry_run: "true", force: false }).payload,
    { snapshot: "a", paths: ["Workspace.T.Part"], dry_run: true });
  assert.deepEqual(translate("instance", { action: "restore", snapshot: "a", paths: ["Workspace.T"], force: true, items: [{}] }).payload,
    { snapshot: "a", paths: ["Workspace.T"], force: true }, "only restore fields reach the plugin");
  // pre-playtest is all of Workspace: it takes a dry run, paths or force.
  assert.deepEqual(translate("instance", { action: "restore", snapshot: "pre-playtest", dry_run: true }).payload, { snapshot: "pre-playtest", dry_run: true });
  assert.deepEqual(translate("instance", { action: "restore", snapshot: "pre-playtest", paths: ["Workspace.T"] }).payload,
    { snapshot: "pre-playtest", paths: ["Workspace.T"] });
  assert.deepEqual(translate("instance", { action: "restore", snapshot: "pre-playtest", force: "true" }).payload, { snapshot: "pre-playtest", force: true });
  assert.deepEqual(translate("instance", { action: "restore", snapshot: "pre-playtest", paths: ["Workspace"], dry_run: true }).payload,
    { snapshot: "pre-playtest", paths: ["Workspace"], dry_run: true });
  assert.deepEqual(translate("instance", { action: "restore", snapshot: "pre-playtest", paths: ["game.Workspace"], force: true }).payload,
    { snapshot: "pre-playtest", paths: ["game.Workspace"], force: true });
  // only a path naming all of Workspace counts: one that starts the same is narrower
  assert.deepEqual(translate("instance", { action: "restore", snapshot: "pre-playtest", paths: ["Workspace.Map", "WorkspaceStuff"] }).payload,
    { snapshot: "pre-playtest", paths: ["Workspace.Map", "WorkspaceStuff"] });

  const fails = [
    [{}, /instance restore: missing `snapshot`.*list:true/],
    [{ snapshot: "" }, /missing `snapshot`/],
    [{ snapshot: "a", paths: [] }, /paths must be a list of instance paths/],
    [{ snapshot: "a", paths: ["Workspace.T", 5] }, /paths must be a list/],
    [{ snapshot: "a", paths: [" "] }, /paths must be a list/],
    [{ snapshot: "a", dry_run: "yes" }, /dry_run and force take true or false/],
    [{ snapshot: "a", force: 1 }, /dry_run and force take true or false/],
    [{ snapshot: "pre-playtest" }, /pre-playtest is all of Workspace.*dry_run:true.*force:true/],
    [{ snapshot: "pre-playtest", dry_run: false, force: "false" }, /pre-playtest is all of Workspace/],
    // a path naming all of Workspace (or the place) is the same as no paths
    [{ snapshot: "pre-playtest", paths: ["Workspace"] }, /pre-playtest is all of Workspace \(so is a path naming Workspace\)/],
    [{ snapshot: "pre-playtest", paths: ["Workspace.T", "game.Workspace"] }, /pre-playtest is all of Workspace/],
    [{ snapshot: "pre-playtest", paths: "game" }, /pre-playtest is all of Workspace/],
  ];
  for (const [args, re] of fails) {
    const d = translate("instance", { action: "restore", ...args });
    assert.equal(d.kind, "error", JSON.stringify(args));
    assert.match(d.error, re, JSON.stringify(args));
  }
});

test("monetize args: null is not given, stringified booleans and numbers are parsed, other actions' fields are dropped", () => {
  assert.deepEqual(
    translate("monetize", { action: "update", kind: "pass", id: "3003", for_sale: "false", name: null, server_size: 4 }).args,
    { kind: "pass", id: 3003, for_sale: false },
  );
  assert.deepEqual(translate("monetize", { action: "create", kind: "pass", name: "VIP" }).args, { kind: "pass", name: "VIP" });
  assert.deepEqual(translate("monetize", { action: "settings", universe: "42", place: 7, price: 5 }).args, { universe: 42, place: 7 });
  assert.deepEqual(translate("monetize", { action: "check", universe: 42, kind: "pass" }).args, { universe: 42 });
});

test("uikit args: a spec sent as JSON text is parsed, replace takes true/false, other actions' fields are dropped", () => {
  const d = translate("uikit", { action: "build", spec: '[{"use":"Bar","label":"HP"}]', replace: "true", path: "x", component: "Bar" });
  assert.deepEqual(d.args, { spec: [{ use: "Bar", label: "HP" }], replace: true });
  assert.deepEqual(translate("uikit", { action: "build", spec: { use: "Bar", label: "HP" } }).args, { spec: { use: "Bar", label: "HP" } });
  assert.deepEqual(translate("uikit", { action: "check", path: "StarterGui.Shop", theme: "x" }).args, { path: "StarterGui.Shop" });
  assert.deepEqual(translate("uikit", { action: "catalog", component: "Panel", theme: "candy-night" }).args, { component: "Panel", theme: "candy-night" });
});

test("script hash guard: expected_hash, to_hash and force reach the plugin", () => {
  const edits = [{ find: "a", replace: "b" }];
  assert.deepEqual(translate("script", { action: "edit", path: "A", edits, expected_hash: "ABCDEF01", force: true }).payload,
    { path: "A", edits, force: true, expected_hash: "abcdef01" });
  assert.deepEqual(translate("script", { action: "edit", path: "A", edits }).payload, { path: "A", edits, force: false });
  assert.deepEqual(translate("script", { action: "edit", path: "A", edits, expected_hash: "" }).payload, { path: "A", edits, force: false });
  const write = translate("script", {
    action: "write", force: true,
    items: [{ path: "A", source: "x", expected_hash: "0A1B2C3D" }, { parent: "ServerScriptService", name: "B", source: "y" }, { path: "C", source: "z", expected_hash: "" }],
  }).payload;
  assert.deepEqual(write, {
    force: true,
    items: [{ path: "A", source: "x", expected_hash: "0a1b2c3d" }, { parent: "ServerScriptService", name: "B", source: "y" }, { path: "C", source: "z" }],
  });
  assert.deepEqual(translate("script", { action: "revert", path: "A", to_hash: "811C9DC5", expected_hash: "e40c292c" }).payload,
    { path: "A", to_hash: "811c9dc5", expected_hash: "e40c292c" });
  assert.deepEqual(translate("script", { action: "revert", path: "A", to_hash: "811c9dc5" }).payload, { path: "A", to_hash: "811c9dc5" });
});

test("payload details: defaults and renamed fields", () => {
  assert.deepEqual(translate("explore", { action: "tree" }).payload, { path: "game.Workspace", depth: 2 });
  assert.deepEqual(translate("explore", { action: "inspect", path: "Workspace.A" }).payload, { paths: ["Workspace.A"] });
  const find = translate("explore", { action: "find", attribute: "Team", value: "red" }).payload;
  assert.equal(find.has_value, true);
  assert.equal(find.root, "game");
  assert.equal(translate("explore", { action: "find", attribute: "Team" }).payload.has_value, false);
  assert.deepEqual(translate("explore", { action: "diff", snapshot: "before" }).payload, { root: "Workspace", name: "before", action: "compare" });
  assert.equal(translate("build", { action: "csg", paths: ["A", "B"], mode: "union", keep: ["originals"] }).payload.keep_originals, true);
  assert.deepEqual(translate("terrain", { action: "fill", shape: "ball", center: [0, 0, 0], radius: 5, material: "Rock" }).payload,
    { shapes: [{ shape: "ball", material: "Rock", center: [0, 0, 0], radius: 5 }] });
  assert.equal(translate("playtest", { action: "stop" }).payload.mode, "stop");
  assert.deepEqual(translate("asset", { action: "insert", asset_id: 5 }).args, { asset_id: 5, parent: "Workspace" });
  assert.deepEqual(translate("asset", { action: "insert", asset_id: 5, retry: true, name: "Tree", scripts: "keep", allow_live: true, parent: "Workspace.Map" }).args,
    { asset_id: 5, parent: "Workspace.Map", scripts: "keep", allow_live: true, retry: true, name: "Tree" }, "retry waits for moderation; it never makes keep the default");
  assert.deepEqual(translate("asset", { action: "insert", asset_id: 5, name: "Tree" }).args, { asset_id: 5, parent: "Workspace" }, "name renames uploads only");
  assert.deepEqual(translate("asset", { action: "scan", path: "Workspace.Kit", cursor: "40:abc_1" }).args, { path: "Workspace.Kit", cursor: "40:abc_1" });
  assert.deepEqual(translate("asset", { action: "kit_audit", path: "Workspace.Kit", cursor: "40:abc_1", asset_id: 5 }).args, { path: "Workspace.Kit", cursor: "40:abc_1" });
  assert.deepEqual(translate("view", { action: "camera", save: "a" }), { kind: "plugin", command: "snapshot_camera", payload: { name: "a" } });
  assert.deepEqual(translate("view", { action: "camera", restore: "a" }).command, "restore_camera");
  assert.equal(translate("view", { action: "camera", preset: "top", target: "Workspace.A" }).payload.target_path, "Workspace.A");
  assert.equal(translate("animation", { action: "create", rig: "R", keyframes: [{ time: 0 }] }).payload.priority, "Action");
  assert.equal(translate("playtest", { action: "give_tool", tool: "T" }).payload.toolPath, "T");
  assert.equal(translate("ui", { action: "build", tree: [] }).payload.parent, "StarterGui");
});

test("mesh: shape options, placement and ops reach the plugin; defaults stay out", () => {
  const create = translate("mesh", {
    action: "create", shape: "box", size: [4, 2, 4], bevel: 0.3, bevel_segments: 3, kind: "quad",
    position: [0, 5, 0], color: "#ff8800", ops: [{ op: "subdivide", levels: 2 }], space: "world", collision: "hull",
  }).payload;
  assert.deepEqual(create, {
    shape: "box", size: [4, 2, 4], bevel: 0.3, bevel_segments: 3, kind: "quad", position: [0, 5, 0], color: "#ff8800",
    ops: [{ op: "subdivide", levels: 2 }], space: "world", collision: "hull", parent: "Workspace",
  });
  assert.deepEqual(translate("mesh", { action: "create" }).payload, { parent: "Workspace" });
  assert.deepEqual(translate("mesh", { action: "create", shape: "cylinder", size: 0.4, span: [[0, 0, 0], [0, 6, 0]] }).payload,
    { shape: "cylinder", size: 0.4, span: [[0, 0, 0], [0, 6, 0]], parent: "Workspace" });
  assert.deepEqual(translate("mesh", { action: "create", from: "Workspace.Car", replace: true }).payload,
    { from: "Workspace.Car", replace: true }); // the plugin keeps the source's parent
  assert.deepEqual(translate("mesh", { action: "restore", path: "Workspace.Rock" }).payload, { paths: ["Workspace.Rock"] });
  assert.deepEqual(translate("mesh", { action: "publish", path: "Workspace.Rock", name: "Rock" }).payload, { path: "Workspace.Rock", name: "Rock" });
});

test("asset search passes its filters through, and needs none to browse", () => {
  const args = {
    query: "rain", category: "Audio", sort: "Top", limit: 5, page: "p2", free_only: false,
    verified_only: false, audio_type: "SoundEffect", duration: [1, 4],
  };
  assert.deepEqual(translate("asset", { action: "search", ...args, studio_target: "abc" }), { kind: "local", op: "asset_search", args });
  assert.deepEqual(translate("asset", { action: "search" }), { kind: "local", op: "asset_search", args: {} });
});

test("ui style, structure builds, and virtual-screen lint pass their options through", () => {
  const style = translate("ui", {
    action: "style", sheet: "ShopStyle", tokens: { Primary: "#3B82F6" }, rules: [{ selector: ".Buy", props: {} }],
    remove: [".Old", "$Old"], derives: [{ sheet: "Base", priority: 1 }], link: ["StarterGui.Shop"], base: false,
  });
  assert.deepEqual(style.payload, {
    sheet: "ShopStyle", tokens: { Primary: "#3B82F6" }, rules: [{ selector: ".Buy", props: {} }],
    remove: [".Old", "$Old"], derives: [{ sheet: "Base", priority: 1 }], link: ["StarterGui.Shop"], base: false,
  });
  // No sheet lists the place's style sheets; a sheet alone describes it.
  assert.deepEqual(translate("ui", { action: "style" }).payload, {});
  assert.deepEqual(translate("ui", { action: "style", sheet: "ShopStyle" }).payload, { sheet: "ShopStyle" });
  const build = translate("ui", { action: "build", tree: { class: "ScreenGui" }, mode: "structure", stylesheet: "ShopStyle" }).payload;
  assert.equal(build.mode, "structure");
  assert.equal(build.stylesheet, "ShopStyle");
  assert.equal(translate("ui", { action: "build", tree: {} }).payload.mode, undefined);
  assert.deepEqual(translate("ui", { action: "lint", path: "StarterGui.Shop", screens: ["all"] }).payload, { path: "StarterGui.Shop", screens: ["all"] });
});

test("ui export and structure merges pass their options through", () => {
  assert.deepEqual(translate("ui", { action: "export", path: "StarterGui.Shop" }).payload, { path: "StarterGui.Shop", apply: false });
  assert.deepEqual(translate("ui", { action: "export", path: "StarterGui.Shop", sheet: "Shop", apply: true }).payload,
    { path: "StarterGui.Shop", sheet: "Shop", apply: true });
  const merge = translate("ui", { action: "build", tree: { class: "ScreenGui" }, mode: "structure", merge: true, prune: true }).payload;
  assert.equal(merge.merge, true);
  assert.equal(merge.prune, true);
  const plain = translate("ui", { action: "build", tree: {} }).payload;
  assert.equal(plain.merge, undefined);
  assert.equal(plain.prune, undefined);
});

test("build lint passes paths and goals, takes a bare string as one entry, and drops empty goals", () => {
  assert.deepEqual(translate("build", { action: "lint", paths: ["Workspace.Map"], goals: ["Workspace.Goal"] }).payload,
    { paths: ["Workspace.Map"], goals: ["Workspace.Goal"] });
  assert.deepEqual(translate("build", { action: "lint", paths: "Workspace.Map.Harbor", goals: "Workspace.Goal" }).payload,
    { paths: ["Workspace.Map.Harbor"], goals: ["Workspace.Goal"] });
  assert.deepEqual(translate("build", { action: "lint", goals: [] }).payload, {});
});

test("build lint passes start, a path or an x,y,z point", () => {
  assert.deepEqual(translate("build", { action: "lint", goals: ["10,0,5"], start: "Workspace.Lobby.Pad" }).payload,
    { goals: ["10,0,5"], start: "Workspace.Lobby.Pad" });
  assert.deepEqual(translate("build", { action: "lint", start: "" }).payload, {});
});

test("build lint refuses an empty paths list instead of checking all of Workspace", () => {
  const d = translate("build", { action: "lint", paths: [] });
  assert.equal(d.kind, "error");
  assert.match(d.error, /`paths` is empty/);
});

// security-04: `approve` is validated here and kept beside the payload for the guard.
test("approve is checked, kept off every plugin payload, and handed to the guard", () => {
  const takesApprove = TOOLS.filter((t) => t.inputSchema.properties.approve).map((t) => t.name).sort();
  assert.deepEqual(takesApprove, ["instance", "playtest", "script"]);
  for (const [tool, actions] of Object.entries(CASES)) {
    for (const [action, [args]] of Object.entries(actions)) {
      const d = translate(tool, { action, ...args, approve: ["remote_code"] });
      if (d.kind !== "plugin") continue;
      assert.ok(!JSON.stringify(d.payload).includes("approve"), `${tool} ${action}: approve in the payload`);
      // only the tools that declare it read it (a client may drop undeclared arguments)
      assert.deepEqual(d.approve, takesApprove.includes(tool) ? ["remote_code"] : undefined, `${tool} ${action}`);
    }
  }
  const run = translate("script", { action: "run", code: "return 1", approve: ["security_settings", "asset_fetch", "security_settings"] });
  assert.deepEqual(run.approve, ["security_settings", "asset_fetch"], "duplicates are dropped");
  assert.deepEqual(translate("playtest", { action: "run", code: "return 1", approve: "asset_fetch" }).approve, ["asset_fetch"], "a bare string is one name");
  assert.equal(translate("script", { action: "run", code: "return 1", approve: [] }).approve, undefined, "an empty list approves nothing");
  assert.equal(translate("script", { action: "run", code: "return 1" }).approve, undefined);
  assert.equal(translate("script", { action: "run", code: "return 1", approve: null }).approve, undefined);
  // script test runs locally, but its code goes through the same guard
  const t = translate("script", { action: "test", code: "return 1", approve: ["remote_code"] });
  assert.deepEqual([t.op, t.approve, "approve" in t.args], ["script_test", ["remote_code"], false]);
});

test("approve refuses names that are not capabilities", () => {
  const bad = translate("instance", { action: "set", items: [{ path: "HttpService", properties: { HttpEnabled: true } }], approve: ["remote_code", "everything"] });
  assert.equal(bad.kind, "error");
  assert.match(bad.error, /^instance set: approve takes capability names \(security_settings, remote_code, asset_fetch\), not "everything"\.$/);
  for (const approve of ["network", "teleport", "receipt_owner", "Remote_Code", 1, { remote_code: true }, [["remote_code"]]]) {
    assert.equal(translate("script", { action: "run", code: "return 1", approve }).kind, "error", JSON.stringify(approve));
  }
});

test("playtest debug: a run with the debugger's settings, clamped; break_on alone is enough", () => {
  assert.deepEqual(translate("playtest", { action: "debug", breakpoints: [{ path: "ServerScriptService.Shop", line: 12 }] }).payload,
    { timeout: 30, mode: "start_play", debug: { breakpoints: [{ path: "ServerScriptService.Shop", line: 12 }], steps: 0, max_hits: 1, depth: 1 } },
    "no code: the plugin waits for the hits");
  assert.deepEqual(translate("playtest", {
    action: "debug", code: "game.Players:GetPlayers()", timeout: 20, client_code: "return 2",
    breakpoints: [{ path: "S", line: 3, condition: "coins > 5", log: "  " }, { path: "R", line: 9, log: "'a', a" }],
    watch: ["coins", "", "player.Name"], steps: 50, max_hits: 0, depth: 9, break_on: "unhandled_error",
  }).payload, {
    code: "game.Players:GetPlayers()", timeout: 20, mode: "start_play", client_code: "return 2", client_timeout: 15,
    debug: {
      breakpoints: [{ path: "S", line: 3, condition: "coins > 5" }, { path: "R", line: 9, log: "'a', a" }],
      watch: ["coins", "player.Name"], steps: 20, max_hits: 1, depth: 2, break_on: "unhandled_error",
    },
  });
  assert.deepEqual(translate("playtest", { action: "debug", break_on: "error" }).payload.debug, { breakpoints: [], steps: 0, max_hits: 1, depth: 1, break_on: "error" });
  // every argument the debug translator reads is declared
  const declared = TOOLS.find((t) => t.name === "playtest").inputSchema.properties;
  const read = new Set();
  translate("playtest", new Proxy({ action: "debug", code: "return 1", client_code: "return 2", breakpoints: [{ path: "S", line: 1 }], watch: ["x"] }, {
    get(t, k) {
      if (typeof k === "string") read.add(k);
      return t[k];
    },
  }));
  for (const k of read) assert.ok(Object.hasOwn(declared, k), `playtest debug reads undeclared \`${k}\``);
});

test("playtest run: client_code and client_timeout_s reach the plugin; a server-only run is unchanged", () => {
  assert.deepEqual(translate("playtest", { action: "run", code: "return 1" }).payload, { code: "return 1", timeout: 30, mode: "start_play" });
  assert.deepEqual(translate("playtest", { action: "run", code: "return 1", client_timeout_s: 40 }).payload, { code: "return 1", timeout: 30, mode: "start_play" },
    "client_timeout_s means nothing without client_code");
  assert.deepEqual(translate("playtest", { action: "run", code: "return 1", client_code: "return 2" }).payload,
    { code: "return 1", timeout: 30, mode: "start_play", client_code: "return 2", client_timeout: 15 });
  assert.deepEqual(translate("playtest", { action: "run", client_code: "return 2", client_timeout_s: 40, timeout: 5, mode: "start_play" }).payload,
    { timeout: 5, mode: "start_play", client_code: "return 2", client_timeout: 40 }, "client_code alone is a whole call");
  // every argument the run translator reads is declared
  const declared = TOOLS.find((t) => t.name === "playtest").inputSchema.properties;
  const read = new Set();
  translate("playtest", new Proxy({ action: "run", code: "return 1", client_code: "return 2" }, {
    get(t, k) {
      if (typeof k === "string") read.add(k);
      return t[k];
    },
  }));
  for (const k of read) assert.ok(Object.hasOwn(declared, k), `playtest run reads undeclared \`${k}\``);
  assert.ok(read.has("client_timeout_s"));
});

test("script edit sends no dry_run of its own: only the guard asks for one", () => {
  const d = translate("script", { action: "edit", path: "A", edits: [{ find: "a", replace: "b" }], dry_run: true });
  assert.deepEqual(d.payload, { path: "A", edits: [{ find: "a", replace: "b" }], force: false });
});

test("playtest walk: the followed run by default, a path or [x,y,z] goal, timeout 60", () => {
  assert.deepEqual(translate("playtest", { action: "walk", goal: "Workspace.Obby.Finish" }),
    { kind: "plugin", command: "route_walk", payload: { goal: "Workspace.Obby.Finish", timeout: 60 } });
  assert.deepEqual(
    translate("playtest", { action: "walk", goal: [1, 2, 3], start: "Workspace.Lobby.Spawn", course: ["Workspace.Obby"], timeout: 120 }).payload,
    { goal: [1, 2, 3], start: "Workspace.Lobby.Spawn", course: ["Workspace.Obby"], timeout: 120 },
  );
  assert.equal(translate("playtest", { action: "walk" }).kind, "error");
  assert.match(translate("playtest", { action: "walk" }).error, /walk.*`goal`/);
});

test("playtest walk: engine npc keeps the old walk, with its own arguments", () => {
  assert.deepEqual(translate("playtest", { action: "walk", engine: "npc", start: [0, 3, 0], goal: [9, 3, 0] }),
    { kind: "plugin", command: "npc_walk_path", payload: { start: [0, 3, 0], goal: [9, 3, 0], timeout: 30 } });
  assert.match(translate("playtest", { action: "walk", engine: "npc", goal: [9, 3, 0] }).error, /`start` and `goal`/);
});

test("playtest walk: the bench's arguments pass only with ROBLOX_MCP_BENCH=1", () => {
  const args = { action: "walk", goal: "Workspace.A", runs: [{ goal: "Workspace.A" }], agent: { walk_speed: 24 }, plan_agent: { walk_speed: 30 } };
  const before = process.env.ROBLOX_MCP_BENCH;
  try {
    delete process.env.ROBLOX_MCP_BENCH;
    assert.deepEqual(translate("playtest", args).payload, { goal: "Workspace.A", timeout: 60 });
    process.env.ROBLOX_MCP_BENCH = "1";
    assert.deepEqual(translate("playtest", args).payload, { goal: "Workspace.A", timeout: 60, runs: args.runs, agent: args.agent, plan_agent: args.plan_agent });
  } finally {
    if (before === undefined) delete process.env.ROBLOX_MCP_BENCH;
    else process.env.ROBLOX_MCP_BENCH = before;
  }
});

test("explore route: the goal (a path or [x,y,z]) and its options reach the plugin; no goal fails fast", () => {
  assert.deepEqual(translate("explore", { action: "route", goal: "Workspace.Obby.Finish" }),
    { kind: "plugin", command: "route_plan", payload: { goal: "Workspace.Obby.Finish" } });
  assert.deepEqual(
    translate("explore", { action: "route", goal: [1, 2, 3], start: "Workspace.Lobby.Spawn", course: ["Workspace.Obby"], agent: { walk_speed: 24 } }).payload,
    { goal: [1, 2, 3], start: "Workspace.Lobby.Spawn", course: ["Workspace.Obby"], agent: { walk_speed: 24 } },
  );
  for (const goal of [undefined, [], "  ", [1, 2], ["a", "b", "c"], { x: 1 }]) {
    assert.deepEqual(translate("explore", { action: "route", goal }), { kind: "error", error: "explore route: missing `goal`." });
  }
  // pathfind is unchanged
  assert.deepEqual(translate("explore", { action: "pathfind", start: [0, 0, 0], goal: [10, 0, 0], agent: { radius: 2 } }),
    { kind: "plugin", command: "find_path", payload: { start: [0, 0, 0], goal: [10, 0, 0], agent: { radius: 2 } } });
});

test("studio: shared-Studio args and the claim ttl_ms -> ttlMs mapping", () => {
  assert.deepEqual(translate("studio", { action: "join", studio: "Place1" }), { kind: "local", op: "studio_join", args: { target: "Place1" } });
  assert.deepEqual(translate("studio", { action: "name", name: " HUD UI " }), { kind: "local", op: "studio_name", args: { name: "HUD UI" } });
  assert.deepEqual(translate("studio", { action: "lease", paths: "Workspace.Arena", note: "arena" }),
    { kind: "local", op: "studio_lease", args: { paths: ["Workspace.Arena"], note: "arena" } });
  assert.deepEqual(translate("studio", { action: "release" }), { kind: "local", op: "studio_release", args: {} });
  assert.deepEqual(translate("studio", { action: "release", paths: ["Workspace.A"], force: "true" }),
    { kind: "local", op: "studio_release", args: { paths: ["Workspace.A"], force: true } });
  assert.deepEqual(translate("studio", { action: "attach", studio: "abc", claim: { mode: "exclusive", ttl_ms: 90_000 } }).args.claim,
    { mode: "exclusive", ttlMs: 90_000 });
  assert.deepEqual(translate("studio", { action: "attach", studio: "abc", claim: { mode: "soft" } }).args.claim, { mode: "soft" });
  assert.equal(translate("studio", { action: "attach", studio: "abc" }).args.claim, undefined);
});

test("script sync_pull passes the branch the caller names on", () => {
  assert.equal(translate("script", { action: "sync_pull", project: "C:/g", branch: "main" }).args.branch, "main");
});

test("ui convert: what the caller left out is left out, and a plan is the default", () => {
  assert.deepEqual(translate("ui", { action: "convert", page: "C:/shop.html" }).args, { page: "C:/shop.html", parent: "StarterGui", apply: false, upload: false, replace: false });
  assert.deepEqual(translate("ui", { action: "convert", page: "C:/shop.html", desktop: "C:/wide.html", name: "Shop", parent: "ReplicatedStorage", apply: true, upload: false, replace: true }).args,
    { page: "C:/shop.html", desktop: "C:/wide.html", name: "Shop", parent: "ReplicatedStorage", apply: true, upload: false, replace: true });
});
