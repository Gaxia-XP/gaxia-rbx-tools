// ── Pure helper functions (no I/O, no state, no side-effects) ──
// Extracted from server.mjs for unit testing.

const DEFAULT_TIMEOUT_MS = 30_000;

/**
 * Force a value to a bounded integer.
 * Defense-in-depth for numeric args passed to OS-level tools (screenshots/input).
 * @param {any} v - Value to coerce
 * @param {number} def - Default if coercion fails
 * @param {{min?: number, max?: number}} opts - Bounds (default: min=0, max=1_000_000)
 * @returns {number}
 */
export function toInt(v, def, { min = 0, max = 1_000_000 } = {}) {
  if (v == null) return def; // null or undefined → default (Number(null) is 0, unwanted)
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}

/**
 * Sanitize a screenshot region object into integer-only fields (or null).
 * @param {any} region
 * @returns {{x: number, y: number, width: number, height: number} | null}
 */
export function sanitizeRegion(region) {
  if (!region || typeof region !== "object") return null;
  return {
    x: toInt(region.x, 0, { min: -100_000 }),
    y: toInt(region.y, 0, { min: -100_000 }),
    width: toInt(region.width, 0, { min: 0 }),
    height: toInt(region.height, 0, { min: 0 }),
  };
}

/**
 * MCP value coercion. Some MCP clients stringify untyped list/object values
 * (e.g. `value: "[1,2,3]"` instead of `[1,2,3]`). Detect and JSON-parse them.
 * Already-typed values pass through unchanged.
 * @param {any} v
 * @returns {any}
 */
export function coerceMcpValue(v) {
  if (typeof v !== "string" || v.length < 2) return v;
  const first = v[0];
  if (first !== "[" && first !== "{") return v;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
}

/**
 * Coerce every value inside a property dict (shallow).
 * Used by tools that accept a `{ propName: value, ... }` map.
 * @param {any} obj
 * @returns {any}
 */
export function coerceProps(obj) {
  if (!obj || typeof obj !== "object") return obj;
  const out = {};
  for (const [k, v] of Object.entries(obj)) out[k] = coerceMcpValue(v);
  return out;
}

// Seconds a `playtest input` step takes without a `duration` (plugin/src/virtual-input.lua).
const INPUT_SECONDS = { wait: 0.5, key_hold: 0.5, mouse_drag: 0.3, touch_move: 0.3, pinch: 0.4 };

/**
 * Per-tool wall-clock timeout (ms). Tools that forward their own `timeout`/`duration`
 * to the plugin get that budget + slack; everything else uses the 30s default.
 * The per-tool budget may only EXTEND the default, never shorten it.
 * @param {string} name - Tool name
 * @param {object} args - Tool arguments
 * @returns {number}
 */
export function toolTimeoutMs(name, args) {
  const SLACK_MS = 15_000;
  const secs = (v, def) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : def;
  };
  let budget;
  switch (name) {
    case "run_script_in_play_mode":
      // With client_code the runner also waits up to client_timeout s for the client's report.
      budget = (secs(args.timeout, 30) + (typeof args.client_code === "string" && args.client_code.trim() ? secs(args.client_timeout, 15) : 0)) * 1000 + SLACK_MS;
      break;
    case "npc_walk_path":
      // The plugin runs the walk in its own Run session with timeout + 15s
      // (session start, R15 rig build, path compute) before the transport slack.
      budget = (secs(args.timeout, 30) + 15) * 1000 + SLACK_MS;
      break;
    case "route_walk":
      // The plugin's own Play test: each run's timeout and 45 s around it (the test's start, the spawn, the
      // plan of up to 20 s), then 20 s for the report.
      budget = ((Array.isArray(args.runs) && args.runs.length ? args.runs : [args]).reduce((sum, run) => sum + secs(run?.timeout, 60) + 45, 0) + 20) * 1000 + SLACK_MS;
      break;
    case "profile_play_mode":
      budget = secs(args.duration, 10) * 1000 + SLACK_MS;
      break;
    case "virtual_input": {
      // The plugin stops itself at 120 s: each step's duration (or its default) plus a little for clicks and drags.
      const steps = Array.isArray(args.actions) ? args.actions : [];
      const total = steps.reduce((sum, a) => sum + (Number(a?.duration) > 0 ? Number(a.duration) : INPUT_SECONDS[a?.type] ?? 0) + 0.2
        + (a?.type === "scroll" ? Math.min(50, Math.abs(Number(a.amount) || 1)) * 0.05 : 0), 0);
      budget = Math.min(120, total) * 1000 + SLACK_MS;
      break;
    }
    case "humanoid_move":
      // The plugin may wait up to wait_for_character TWICE (player join, then
      // character/Humanoid/HRP spawn) before driving for `duration`. Budget all three.
      budget = (secs(args.duration, 1) + 2 * secs(args.wait_for_character, 10)) * 1000 + SLACK_MS;
      break;
    case "anim_preview":
      budget = secs(args.play_seconds, 0) * 1000 + 30_000;
      break;
    case "route_plan":
      // The plan stops itself at the plugin's timeout_s less 15 s, at most 45 s (scans and checks included).
      budget = 60_000 + SLACK_MS;
      break;
    case "audio_preview":
      // Waits for the sound to load (up to 10 s) before starting playback.
      budget = 10_000 + SLACK_MS;
      break;
    case "anim_rig":
    case "asset_collect":
    case "resolve_image_id":
    case "build_scatter":
    case "build_texture":
    case "instance_create":
    case "ui_build":
      // Network loads (avatars, assets) and big batches.
      budget = 60_000;
      break;
    case "build_csg":
    case "asset_insert":
      // asset_insert: an upload still in moderation is retried for ~10 s first.
      budget = 90_000;
      break;
    case "mesh_create":
    case "mesh_edit":
    case "mesh_restore":
      // Big meshes (up to 20k triangles) and several ops rebuild in seconds, not ms.
      budget = 60_000;
      break;
    case "mesh_publish":
      // Upload, then up to ~60 s of retries while the new asset becomes loadable.
      budget = 120_000;
      break;
    case "build_lint":
      // Pathfinding from up to 3 spawns to 10 goals, and scenes of 20,000+ parts.
      budget = 120_000;
      break;
    case "diff_workspace":
      // A deep snapshot or diff walks up to 20,000 instances, yielding every few ms.
      budget = 60_000;
      break;
    case "instance_restore":
      // Up to 20,000 instances, plus script writes that may wait for the editor (90 s in all).
      budget = 120_000;
      break;
    case "terrain_generate":
      budget = 180_000;
      break;
    default:
      budget = DEFAULT_TIMEOUT_MS;
  }
  // A per-tool budget may only EXTEND the default wall, never shorten it — so a
  // new/under-counted case can't make a tool time out earlier than before.
  return Math.max(DEFAULT_TIMEOUT_MS, budget);
}
