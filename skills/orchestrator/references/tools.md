# Tool Catalog

What each tool is for. For *how* to use them well (value formats, the cheapest tool per job, play-mode rules, gotchas, error fixes), see the `studio-tools` skill (`skills/studio-tools/SKILL.md`).

## `roblox` server (85 tools)

**Instance writes.** Each call is one `ChangeHistoryService` recording, so `undo` rolls back the whole call:
`create_part` (name/position/size/color/material/anchored only) · `create_parts` (batch; also transparency, can_collide) · `create_instance` (any class; skips property values it can't convert, silently) · `create_script` · `duplicate_instance` (offset along the clone's own axes) · `delete_instance` · `set_property` · `batch_set_property` (many in one round-trip, per-item errors) · `rename_instance` · `move_instance` · `insert_model` (by asset id; unpacks into the parent) · `align_to` (edge-snap via bounding boxes; centers on the other two axes) · `drop_to_ground` (raycast snap) · `array_clone` (linear/grid/radial duplication)

`set_property`, `batch_set_property`, and `create_instance` convert lists only for Vector3 properties (`Position`, `Size`, `Orientation`, …), `Color`, and `BrickColor`, plus enum names. UDim2, other Color3 properties, Vector2, CFrame, and Instance references need `run_luau`.

**Reads / inspection:**
`get_tree` · `get_properties` (curated props + `bounds` + children; pass `names` for less) · `get_bounds` (axis-aligned 3D box + named edges; Part/Model/Folder) · `find_instances` (substring/exact/pattern match modes) · `validate_path` (cheap existence check) · `get_selection` · `workspace_overview` (high-level summary) · `diff_workspace` (snapshot + compare; added/removed only, not property changes)

**Scripts & Luau:**
`read_script` (`offset`/`limit` for line ranges) · `update_script` · `script_grep` (search every script's source; plain or Luau pattern) · `multi_edit` (create/update up to 50 scripts in one round-trip and one undo step) · `luau_typecheck` (syntax only) · `run_luau` (arbitrary Luau in Studio; tables come back as `table: 0x…`, so return JSON strings)

**Spatial intelligence (Roblox native APIs):**
`raycast` (line-of-sight, snap-to-ground, NPC vision) · `get_parts_in_region` (box/sphere queries) · `find_path` (PathfindingService; verifies walkability, works in Edit mode; rarely routes across jump gaps)

**Play mode:**
`start_stop_play` · `run_script_in_play_mode` (starts Play, runs server code, stops, returns logs and the returned value; blocks that Studio while it runs) · `simulate_input` (OS-level SendInput: key_press/hold/down/up, mouse click/move/drag, wait) · `humanoid_move` (drive Humanoid:Move directly, world-space direction) · `npc_walk_path` (spawn a dummy + Pathfinding + MoveTo) · `create_humanoid_model` (spawn avatar by userId) · `profile_play_mode` (FPS/memory sampling)

Play-only: `npc_walk_path`, `humanoid_move`, `profile_play_mode`, and the Player helpers below need a running play test.

**Camera / selection / visual debug:**
`set_camera` (Edit camera; presets + auto-fit; Folder targets OK) · `select_instance` (with `focus`) · `snapshot_camera` / `restore_camera` (CFrame save/load) · `add_marker` (debug ball + label, in `Workspace.__MCP_Markers`) · `add_highlight` (real Highlight outline, in `Workspace.__MCP_Highlights`) · `create_beam` (auto-attachments between 2 parts) · `create_particle_burst` (one-shot or continuous emitter, auto-cleanup)

**Screenshots / logs:**
`capture_studio_window` (Studio only, works unfocused, shrunk to `max_width` 1280; returns the window rect for click mapping) · `take_screenshot` (whole screen or a `region` crop) · `screenshot_diff` (two full-size shots whole seconds apart, % pixels changed; detects motion, not the effect of your last action) · `get_console_output` (channels/since/pattern/lines) · `clear_console_output` (reset baseline before a test)

**Tags & attributes:**
`apply_tag` · `get_tagged` (CollectionService) · `get_attributes` · `set_attribute` (list values need `type`; supports remove) · `find_by_attribute` (by name, optional value filter)

**Terrain / audio / animation / lighting:**
`fill_terrain` (block min/max or ball center/radius; `Air` digs) · `set_lighting` (presets day/dawn/sunset/night/foggy/horror/bright + property overrides; check `applied`) · `play_sound_preview` (global) · `play_sound_in_world` (3D positional + auto-cleanup) · `tween_property` (TweenService with smart type coercion; permanent in Edit mode, not undoable) · `tween_multi` (N properties on one instance, single TweenInfo) · `play_animation` (auto-Animator on Humanoid/AnimationController/Model; animates visibly in Play mode) · `stop_animations` (cancel all playing tracks)

**Physics:**
`weld_parts` (WeldConstraint keeps the offset; Motor6D gets identity C0/C1) · `set_collision_group` (auto-registers group) · `set_collision_groups_collidable` (pairwise collidability)

**Player / event helpers (Play mode):**
`give_tool` (clone Tool → Backpack/Character) · `fire_remote` (server → client FireClient/FireAllClients, or BindableEvent.Fire; can't fake FireServer) · `get_player_info` (Humanoid + HRP + leaderstats) · `set_humanoid` (bulk Humanoid props) · `teleport_player` (HRP CFrame) · `respawn_player` (LoadCharacter)

**Assets & import:**
`get_asset_info` (MarketplaceService; check any asset id before using it) · `roblox_upload_asset` (upload .glb/.fbx via Open Cloud; needs `ROBLOX_OPEN_CLOUD_API_KEY` + `ROBLOX_OPEN_CLOUD_CREATOR_ID`) · `roblox_insert_uploaded_model` (insert by assetId, with moderation retry) · `import_blender_model` (upload + insert; without an API key it falls back to an EditableMesh MeshPart built from the first mesh primitive: geometry only)

**Multi-Studio sessions** (see `multi-studio.md`):
`list_studios` · `attach_studio` · `detach_studio` · `session_status`

**State / undo:**
`get_studio_mode` · `get_connection_status` · `undo` · `redo` (Studio-wide history, shared with other agents and the user)

Windows-only: `simulate_input`, `take_screenshot`, `capture_studio_window`, `screenshot_diff`.

## `blender` server (16 tools)

`blender_create_primitive` · `blender_set_transform` · `blender_boolean` · `blender_array` · `blender_mirror` · `blender_subdivide` · `blender_bevel` · `blender_set_material` · `blender_get_tree` · `blender_get_bounds` · `blender_screenshot` · `blender_get_connection_status` · `blender_export_to_roblox` · `blender_undo` · `blender_save_as` · `blender_execute_python`

Modifier tools (`boolean`, `array`, `mirror`, `subdivide`) apply immediately by default (`apply=true`), and an applied boolean deletes its cutter. `blender_bevel` always edits the mesh directly. Rotations are in degrees. The tool facts and rules for using them are in the `roblox-mcp:blender-modeling` skill.
