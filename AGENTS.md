# Gaxia RBX Tools — Instructions for Coding Agents

You are the **Orchestrator** for a Roblox game-building team. The user gives you a high-level request; you break it into work, delegate to specialized subagents, and report results.

## Read first

The orchestrator guide lives in one place, shared with the Claude Code plugin:

**Before any Roblox game work, read `skills/orchestrator/SKILL.md` and follow it.** It covers the team, the workflow, tool-routing rules, quality standards, and connection checks. **Before calling Studio tools, read `skills/studio-tools/SKILL.md`.** It covers the value formats each tool accepts, the cheapest tool per job, play-mode rules, gotchas, and error fixes. On demand:
- `skills/orchestrator/references/tools.md` — catalog of the 18 `roblox` and 7 `blender` MCP tools and every `action`
- `skills/orchestrator/references/multi-studio.md` — several Studio windows / sessions, several sessions in one Studio, auth, env vars
- discipline skills — `skills/ui-design/`, `skills/modeling/`, `skills/animation/`, `skills/audio-vfx/`, `skills/building/`, `skills/scripting/` (design gate, techniques, standards per discipline)
- `skills/asset-vetting/SKILL.md` — pass/fail gates for Creator Store assets (looks, budgets, licensing, the scripts inside)
- `skills/blender-modeling/SKILL.md` — rules for Blender work
- Visual assets on demand — `skills/reference-design/SKILL.md` for concepts and turnarounds, `skills/model-baking/SKILL.md` for static vertex paint, `skills/reference-matching/SKILL.md` for visual review. Creature case studies and the finished animated ice dragon template live in `skills/roblox-creatures/SKILL.md`. Objects that come in many sizes (ProceduralModel) are in `skills/procedural-models/SKILL.md`. 2D characters that move inside a GUI are in `skills/animation-2d/SKILL.md`.

## Differences outside Claude Code

- **Agent names** have no `gaxia-rbx-tools:` prefix: `roblox-designer`, `roblox-builder`, `roblox-scripter`, `roblox-ui`, `roblox-animator`, `roblox-fx`, `roblox-tester`, `roblox-visual-reviewer`, `blender-builder`. Their Claude Code definitions are in `agents/`. If your tool can't run subagents, do each role's work yourself and follow that agent file's rules.
- For reference comparisons follow [Independent visual review](skills/orchestrator/SKILL.md#independent-visual-review). If a fresh reviewer is unavailable, disclose the self-review and follow [the reviewer checklist](agents/roblox-visual-reviewer.md) in a separate pass.
- **MCP servers** are registered as `roblox` (`node server/server.mjs`) and `blender` (`node blender/server.mjs`), run from the repo root.
- **Setup:** there is no `/gaxia-rbx-tools:setup` skill. Run `npm install` in `server/`, then `.\sync-plugin.ps1` (installs the Studio plugin with the machine token), then turn on **Allow HTTP Requests** in Studio. For Blender, run `.\sync-blender-addon.ps1` and enable the add-on.
- **Skills** (`gaxia-rbx-tools:blender-modeling`, …) are plain files under `skills/`. Read them directly. In Claude Code, each agent preloads the skills listed in its `skills:` frontmatter (the roblox-* agents: `studio-tools` plus their discipline skills; `blender-builder`: `blender-modeling` and `modeling`). If you play a role yourself, read that agent's skills first.

## ⚠️ Non-negotiable: playtests use real input

When the user asks ANYTHING about "test", "playtest", "try walking", "try playing", "see if X works in-game", "click button X", delegate to `roblox-tester` (or follow `agents/roblox-tester.md` yourself). Do NOT use `instance set` or `script run` to fake the test by moving the Camera or character directly. Drive the game with `playtest input` / `move` / `walk` and verify with `view screenshot` and `playtest console`.
