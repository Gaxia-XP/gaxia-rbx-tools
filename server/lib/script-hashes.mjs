/**
 * server/lib/script-hashes.mjs
 * The last script hash this session saw, per Studio and script path, so
 * `script write`, `edit` and `revert` stay guarded when the agent doesn't pass
 * `expected_hash` itself. The plugin refuses a write with source_conflict when
 * the script no longer has the expected hash, and reports
 * expected_hash_source: "session" when the hash came from here.
 *
 * Filled from read_script, write, edit, revert and instance restore results; never from a
 * conflict (that would let a blind retry through) or from script edit's
 * preview (script_edit_preview, lib/script-guard.mjs), which wrote nothing.
 * Bounded, oldest out first.
 *
 * One map serves every agent of the session, parallel subagents included, so
 * the hash it fills in is the last one any of them saw. An agent that may race
 * another one passes its own expected_hash (skills/scripting §6).
 */
import { normTarget } from "./dispatch-routing.mjs";
import { canonicalPaths } from "./path-args.mjs";

/** The plugin commands the map fills or learns from. */
export const SCRIPT_HASH_COMMANDS = new Set(["read_script", "script_write", "script_edit", "script_edit_preview", "script_revert", "instance_restore"]);

/**
 * The map's scope for a call: the id of the Studio the call goes to, so a
 * place name, a studio id and no target at all (the paired Studio) share one
 * entry per script. `resolve` is the bridge's resolveSessionTarget. When the
 * target can't be resolved, the target string itself (the call will fail the
 * same way).
 */
export async function scriptScope(studioTarget, sessionTarget, resolve) {
  const target = normTarget(studioTarget) ?? normTarget(sessionTarget);
  if (target === "all") return target;
  const sel = await Promise.resolve(resolve(target ?? undefined)).catch(() => null);
  return sel && !sel.error && typeof sel.studioId === "string" ? sel.studioId : (target ?? "");
}

// "game.Workspace.S" and 'Workspace["S"]' -> "Workspace.S", the form the
// plugin reports (Instance:GetFullName).
export function normScriptPath(path) {
  if (typeof path !== "string") return "";
  return path
    .trim()
    .replace(/\[(["'])(.*?)\1\]/g, ".$2")
    .replace(/^\.+/, "")
    .replace(/^game\./i, "");
}

// The path a script write item lands on (the plugin's defaults for parent and name).
export function itemPath(item) {
  if (typeof item.path === "string" && item.path.trim() !== "") return item.path;
  return `${item.parent || "ServerScriptService"}.${item.name || item.type || "Script"}`;
}

const isHash = (v) => typeof v === "string" && /^[0-9a-f]{8}$/.test(v);
const given = (v) => typeof v === "string" && v.trim() !== "";

export function createScriptHashes(limit = 500) {
  const seen = new Map(); // key -> hash, oldest first
  const key = (scope, path) => `${scope || ""}\u0000${normScriptPath(path)}`;

  function remember(scope, path, hash) {
    if (!given(path) || !isHash(hash)) return;
    const k = key(scope, path);
    seen.delete(k);
    seen.set(k, hash);
    while (seen.size > limit) seen.delete(seen.keys().next().value);
  }

  const lookup = (scope, path) => seen.get(key(scope, path));

  // A field the call left empty gets the remembered hash. `canon` maps a #id or
  // [n] path to the canonical path results report, which the map is keyed by.
  function filled(target, path, scope, canon) {
    if (given(target.expected_hash)) return target;
    const hash = lookup(scope, canon?.get(path) ?? path);
    return hash ? { ...target, expected_hash: hash, expected_hash_source: "session" } : target;
  }

  // The paths fill looks up for a call: the ones without their own expected_hash.
  function wanted(command, payload) {
    if (!payload || payload.force === true) return [];
    if (command === "script_write") {
      return (Array.isArray(payload.items) ? payload.items : [])
        .filter((item) => item && typeof item === "object" && !given(item.expected_hash))
        .map(itemPath);
    }
    return ["script_edit", "script_edit_preview", "script_revert"].includes(command) && !given(payload.expected_hash) ? [payload.path] : [];
  }

  const map = {
    /**
     * The payload to send: expected_hash filled in where the call has none (never with force).
     * `canon` (canonicalPaths) maps the call's #id and [n] paths to the canonical ones.
     */
    fill(command, payload, scope, canon = null) {
      if (!payload || payload.force === true) return payload;
      switch (command) {
        case "script_write":
          if (!Array.isArray(payload.items)) return payload;
          return {
            ...payload,
            items: payload.items.map((item) => (item && typeof item === "object" ? filled(item, itemPath(item), scope, canon) : item)),
          };
        case "script_edit":
        case "script_edit_preview":
        case "script_revert":
          return filled(payload, payload.path, scope, canon);
        default:
          return payload;
      }
    },

    /** Learn the hashes a plugin result reports. A preview wrote nothing, so it teaches nothing. */
    observe(command, payload, result, scope) {
      if (!result || typeof result !== "object" || result.error || result.dry_run === true) return;
      switch (command) {
        case "read_script":
        case "script_edit":
        case "script_revert":
          remember(scope, result.path, result.hash);
          break;
        case "script_write":
        case "instance_restore": {
          const list = command === "script_write" ? result.written : result.scripts;
          for (const entry of Array.isArray(list) ? list : []) {
            if (entry && typeof entry === "object") remember(scope, entry.path, entry.hash);
          }
          break;
        }
      }
    },

    /**
     * Send a plugin call through the map: `send(payload)` gets the filled payload; its result is learned.
     * `resolve(paths)` (resolve_paths on the same Studio) first turns a #id or [n] path into the
     * canonical path the hash was remembered under; without it those paths find nothing.
     */
    async run(command, payload, scope, send, resolve = null) {
      const canon = resolve ? await canonicalPaths(wanted(command, payload), resolve) : null;
      const sent = map.fill(command, payload, scope, canon);
      const result = await send(sent);
      map.observe(command, sent, result, scope);
      return result;
    },

    lookup,
    get size() {
      return seen.size;
    },
  };
  return map;
}
