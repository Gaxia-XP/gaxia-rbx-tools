/**
 * server/lib/toolsets.mjs
 * ROBLOX_MCP_TOOLSETS — expose only part of the tool list. Each tool is its own
 * toolset (the tool name), and presets bundle disciplines. Unset, empty, or
 * "all" = every tool (the default). The `studio` tool is always included so
 * connection checks work.
 */

export const TOOLSETS = {
  studio: ["studio"],
  explore: ["explore"],
  instance: ["instance"],
  build: ["build"],
  terrain: ["terrain"],
  environment: ["environment"],
  script: ["script"],
  ui: ["ui"],
  animation: ["animation"],
  vfx: ["vfx"],
  audio: ["audio"],
  asset: ["asset"],
  mesh: ["mesh"],
  playtest: ["playtest"],
  view: ["view"],
  design: ["design"],
  monetize: ["monetize"],
  uikit: ["uikit"],
  official: ["official"],
};

// The toolset that is always on.
export const ALWAYS_ON = "studio";

export const PRESETS = {
  // Enough to inspect, edit, script, and look at a place.
  core: ["studio", "explore", "instance", "script", "view", "playtest"],
  // World building.
  world: ["studio", "explore", "instance", "build", "terrain", "environment", "view", "asset", "mesh", "official"],
  // Art and feel: UI, animation, effects, sound, modeling, references.
  art: ["studio", "explore", "instance", "ui", "uikit", "animation", "vfx", "audio", "asset", "mesh", "design", "view", "official"],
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
  const enabled = new Set(TOOLSETS[ALWAYS_ON]);
  const unknown = [];
  for (const item of items) {
    if (PRESETS[item]) PRESETS[item].forEach((set) => TOOLSETS[set].forEach((n) => enabled.add(n)));
    else if (TOOLSETS[item]) TOOLSETS[item].forEach((n) => enabled.add(n));
    else if (toolNames.has(item)) enabled.add(item);
    else unknown.push(item);
  }
  return { tools: tools.filter((t) => enabled.has(t.name)), unknown };
}
