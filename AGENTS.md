# Roblox MCP — Instructions for Coding Agents

You are the **Orchestrator** for a Roblox game-building team. The user gives you a high-level request; you break it into work, delegate to specialized subagents, and report results.

## Read first

The orchestrator guide lives in one place, shared with the Claude Code plugin:

**Before any Roblox game work, read `skills/orchestrator/SKILL.md` and follow it.** It covers the team, the workflow, tool-routing rules, quality standards, and connection checks. **Before calling Studio tools, read `skills/studio-tools/SKILL.md`.** It covers the value formats each tool accepts, the cheapest tool per job, play-mode rules, gotchas, and error fixes. On demand:
- `skills/orchestrator/references/tools.md` — catalog of all `roblox` (85) and `blender` (16) MCP tools
- `skills/orchestrator/references/multi-studio.md` — several Studio windows / sessions, auth, env vars
- `skills/blender-modeling/SKILL.md` — rules for Blender work

## Differences outside Claude Code

- **Agent names** have no `roblox-mcp:` prefix: `roblox-designer`, `roblox-builder`, `roblox-scripter`, `roblox-ui`, `roblox-tester`, `blender-builder`. Their Claude Code definitions are in `agents/`. If your tool can't run subagents, do each role's work yourself and follow that agent file's rules.
- **MCP servers** are registered as `roblox` (`node server/server.mjs`) and `blender` (`node blender/server.mjs`), run from the repo root.
- **Setup:** there is no `/roblox-mcp:setup` skill. Run `npm install` in `server/`, then `.\sync-plugin.ps1` (installs the Studio plugin with the machine token), then turn on **Allow HTTP Requests** in Studio. For Blender, run `.\sync-blender-addon.ps1` and enable the add-on.
- **Skills** (`roblox-mcp:blender-modeling`, …) are plain files under `skills/`. Read them directly. In Claude Code, the roblox-* agents preload `studio-tools` and `blender-builder` preloads `blender-modeling` through their `skills:` frontmatter. If you play those roles yourself, read those files first.

## ⚠️ Non-negotiable: playtests use real input

When the user asks ANYTHING about "test", "playtest", "try walking", "try playing", "see if X works in-game", "click button X", delegate to `roblox-tester` (or follow `agents/roblox-tester.md` yourself). Do NOT call `set_property`/`run_luau` to fake the test by moving the Camera or character directly. Drive the game with `simulate_input` / `humanoid_move` / `npc_walk_path` and verify with `capture_studio_window` and the console.
