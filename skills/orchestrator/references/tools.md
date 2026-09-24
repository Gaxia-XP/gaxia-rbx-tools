# Tool Catalog

## `roblox` server (85 tools)

**Instance writes** — all wrapped in `ChangeHistoryService:TryBeginRecording` so `undo` rolls them back:
`create_part` · `create_parts` (batch) · `create_instance` · `create_script` · `duplicate_instance` · `delete_instance` · `set_property` · `batch_set_property` (many in one round-trip) · `rename_instance` · `move_instance` · `insert_model` · `align_to` (edge-snap parts via bounding boxes) · `drop_to_ground` (raycast snap) · `array_clone` (linear/grid/radial duplication)

**Reads / inspection:**
`get_tree` · `get_properties` (auto-includes spatial `bounds`) · `get_bounds` (true 3D bounding box + named edges; works on Part/Model/Folder) · `find_instances` (substring/exact/pattern match modes) · `validate_path` (cheap existence check) · `get_selection` · `workspace_overview` (high-level summary) · `diff_workspace` (snapshot+compare)

**Scripts & Luau:**
`read_script` · `update_script` · `script_grep` (search every script's source; plain or Luau pattern) · `multi_edit` (create/update many scripts in one round-trip and one undo step) · `luau_typecheck` (pre-flight syntax check) · `run_luau` (arbitrary Luau in Studio)

**Spatial intelligence (Roblox native APIs):**
`raycast` (line-of-sight, snap-to-ground, NPC vision) · `get_parts_in_region` (box/sphere queries) · `find_path` (PathfindingService — verify walkability)

**Play mode:**
`start_stop_play` · `run_script_in_play_mode` · `simulate_input` (OS-level SendInput + key_down/up + mouse button drag) · `humanoid_move` (drive Humanoid:Move directly — no keyboard sim) · `npc_walk_path` (R15 NPC + Pathfinding in its own Run session; call from Edit — autoplay obby) · `create_humanoid_model` (spawn avatar by userId) · `profile_play_mode` (FPS/memory sampling)

**Camera / selection / visual debug:**
`set_camera` (presets + auto-fit; supports Folder targets) · `select_instance` (with `focus`) · `snapshot_camera` / `restore_camera` (CFrame save/load) · `add_marker` (debug ball + label in world) · `add_highlight` (real Highlight outline) · `create_beam` (auto-attachments between 2 parts) · `create_particle_burst` (one-shot or continuous emitter, auto-cleanup)

**Screenshots / logs:**
`capture_studio_window` · `take_screenshot` (region crop) · `screenshot_diff` (target: `studio` default / `screen`, pixel delta %) · `get_console_output` (channels/since/pattern) · `clear_console_output` (reset baseline before a test)

**Tags & attributes:**
`apply_tag` · `get_tagged` (CollectionService) · `get_attributes` · `set_attribute` (supports remove) · `find_by_attribute` (by name, optional value filter)

**Terrain / audio / animation / lighting:**
`fill_terrain` (FillBlock/FillBall + Air to dig) · `set_lighting` (presets day/night/sunset/foggy/horror/...) · `play_sound_preview` (global) · `play_sound_in_world` (3D positional + auto-cleanup) · `tween_property` (TweenService with smart type coercion) · `tween_multi` (N properties on one instance, single TweenInfo) · `play_animation` (auto-Animator on Humanoid/AnimationController/Model) · `stop_animations` (cancel all playing tracks)

**Physics:**
`weld_parts` (WeldConstraint/Motor6D) · `set_collision_group` (auto-registers group) · `set_collision_groups_collidable` (pairwise collidability)

**Player / event helpers (Play mode):**
`give_tool` (clone Tool → Backpack/Character) · `fire_remote` (FireClient/FireAllClients/BindableEvent.Fire) · `get_player_info` (Humanoid+HRP+leaderstats) · `set_humanoid` (bulk Humanoid props) · `teleport_player` (HRP CFrame) · `respawn_player` (LoadCharacter)

**Assets & import:**
`get_asset_info` (MarketplaceService) · `roblox_upload_asset` (upload .glb/.fbx via Open Cloud; needs `ROBLOX_OPEN_CLOUD_API_KEY` + `ROBLOX_OPEN_CLOUD_CREATOR_ID`) · `roblox_insert_uploaded_model` (insert by assetId, with moderation retry) · `import_blender_model` (upload + insert; falls back to EditableMesh without an API key)

**Multi-Studio sessions** (see `multi-studio.md`):
`list_studios` · `attach_studio` · `detach_studio` · `session_status`

**State / undo:**
`get_studio_mode` · `get_connection_status` · `undo` · `redo`

Windows-only: `simulate_input`, `take_screenshot`, `capture_studio_window`, `screenshot_diff`.

## `blender` server (16 tools)

`blender_create_primitive` · `blender_set_transform` · `blender_boolean` · `blender_array` · `blender_mirror` · `blender_subdivide` · `blender_bevel` · `blender_set_material` · `blender_get_tree` · `blender_get_bounds` · `blender_screenshot` · `blender_get_connection_status` · `blender_export_to_roblox` · `blender_undo` · `blender_save_as` · `blender_execute_python`

Modifier tools apply immediately by default (`apply=true`). Rules for using them are in the `roblox-mcp:blender-modeling` skill.
