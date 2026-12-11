// PreToolUse reminders (hooks/hooks.json). Reads the hook's JSON on stdin and,
// when the call is a known wrong turn, prints additionalContext for the model.
// Never blocks and never answers a permission: no output means no opinion.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const PLAY_HOME = /(^|\.)(StarterPlayerScripts|StarterCharacterScripts|ServerScriptService)(\.|$)/;

const TEMP_SCRIPT =
  "Reminder (gaxia-rbx-tools): a temporary `__` script in StarterPlayerScripts or ServerScriptService to test in Play isn't needed. " +
  "playtest run takes `code` (server) and `client_code` (the player's client) and returns both results with their logs and errors, " +
  "then removes its own runner; add `device: \"phone\"` for the phone view. If you write this script anyway, delete it after the test.";

const STUDIO_ACCESS =
  "Reminder (gaxia-rbx-tools): the `roblox` MCP tools already drive Roblox Studio. Screenshots: view screenshot (frames/interval for a burst). " +
  "Phone view: view device or playtest start/run `device: \"phone\"`. Clicks and keys in a test: playtest input. Client errors: playtest run client_code. " +
  "Use computer-use on Studio only for what none of these covers, and say which.";

// The reminder for one PreToolUse input, or null.
export function reminderFor(input) {
  const name = input && input.tool_name;
  const args = (input && input.tool_input) || {};
  if (name === "mcp__computer-use__request_access") {
    return /roblox\s*studio/i.test(JSON.stringify(args)) ? STUDIO_ACCESS : null;
  }
  if (name === "mcp__plugin_gaxia-rbx-tools_roblox__script" && args.action === "write") {
    let items = args.items;
    if (typeof items === "string") {
      try { items = JSON.parse(items); } catch { items = []; }
    }
    for (const it of Array.isArray(items) ? items : []) {
      if (!it || typeof it !== "object") continue;
      const full = typeof it.path === "string" ? it.path : `${it.parent ?? ""}.${it.name ?? ""}`;
      const leaf = full.split(".").pop() || "";
      const home = typeof it.path === "string" ? full.split(".").slice(0, -1).join(".") : String(it.parent ?? "");
      if (leaf.startsWith("__") && PLAY_HOME.test(home)) return TEMP_SCRIPT;
    }
  }
  return null;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  let input = null;
  try { input = JSON.parse(readFileSync(0, "utf8")); } catch { process.exit(0); }
  const text = reminderFor(input);
  if (text) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: text } }));
}
