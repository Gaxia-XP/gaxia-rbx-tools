/**
 * server/lib/toolsets.mjs
 * ROBLOX_MCP_TOOLSETS — expose only part of the tool list. Some MCP clients cap
 * the number of tools (Cursor ~40 across all servers, VS Code 128) and every
 * definition costs context, so users can name toolsets, presets, or single
 * tools, comma-separated. Unset, empty, or "all" = every tool (the default).
 * The `state` toolset is always included so connection checks and undo work.
 */

export const TOOLSETS = {
  instances: [
    "create_part", "create_parts", "create_instance", "create_script", "duplicate_instance",
    "delete_instance", "set_property", "batch_set_property", "rename_instance", "move_instance",
    "insert_model", "align_to", "drop_to_ground", "array_clone",
  ],
  explore: [
    "get_tree", "get_properties", "get_bounds", "find_instances", "validate_path",
    "get_selection", "workspace_overview", "diff_workspace",
  ],
  scripts: ["read_script", "update_script", "script_grep", "multi_edit", "luau_typecheck", "run_luau"],
  spatial: ["raycast", "get_parts_in_region", "find_path"],
  playtest: [
    "start_stop_play", "run_script_in_play_mode", "simulate_input", "humanoid_move",
    "npc_walk_path", "create_humanoid_model", "profile_play_mode",
  ],
  visual: [
    "set_camera", "select_instance", "snapshot_camera", "restore_camera",
    "add_marker", "add_highlight", "create_beam", "create_particle_burst",
  ],
  screenshots: [
    "capture_studio_window", "take_screenshot", "screenshot_diff",
    "get_console_output", "clear_console_output",
  ],
  tags: ["apply_tag", "get_tagged", "get_attributes", "set_attribute", "find_by_attribute"],
  world: [
    "fill_terrain", "set_lighting", "play_sound_preview", "play_sound_in_world",
    "tween_property", "tween_multi", "play_animation", "stop_animations",
  ],
  physics: ["weld_parts", "set_collision_group", "set_collision_groups_collidable"],
  player: ["give_tool", "fire_remote", "get_player_info", "set_humanoid", "teleport_player", "respawn_player"],
  assets: ["get_asset_info", "roblox_upload_asset", "roblox_insert_uploaded_model", "import_blender_model"],
  sessions: ["list_studios", "attach_studio", "detach_studio", "session_status"],
  state: ["get_studio_mode", "get_connection_status", "undo", "redo"],
};

export const PRESETS = {
  // 37 tools: fits under Cursor's ~40-tool cap.
  core: ["state", "explore", "scripts", "instances", "screenshots"],
};

/**
 * @param {Array<{name: string}>} tools  the full tool list
 * @param {string | undefined} spec      ROBLOX_MCP_TOOLSETS value
 * @returns {{ tools: Array<{name: string}>, unknown: string[] }}
 */
export function selectTools(tools, spec) {
  const items = (spec ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (items.length === 0 || items.includes("all")) return { tools, unknown: [] };

  const toolNames = new Set(tools.map((t) => t.name));
  const enabled = new Set(TOOLSETS.state);
  const unknown = [];
  for (const item of items) {
    if (PRESETS[item]) PRESETS[item].forEach((set) => TOOLSETS[set].forEach((n) => enabled.add(n)));
    else if (TOOLSETS[item]) TOOLSETS[item].forEach((n) => enabled.add(n));
    else if (toolNames.has(item)) enabled.add(item);
    else unknown.push(item);
  }
  return { tools: tools.filter((t) => enabled.has(t.name)), unknown };
}
