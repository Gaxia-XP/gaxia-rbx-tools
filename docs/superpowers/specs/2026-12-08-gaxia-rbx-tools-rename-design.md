# Rename Roblox MCP to gaxia-rbx-tools (v8.0.0)

**Date:** 2026-12-08 · **Branch:** `chore/rename-gaxia-rbx-tools` · **Decided by the owner:** full rename, including the Claude Code plugin id ("เปลี่ยนทั้งหมดรวม plugin id").
Blast-radius survey: `C:\dev\Roblox\reports\2026-12-08 gaxia-rbx-tools rename blast radius.md` (Tier 3).

## Goal

The repo, the plugin id, the brand and the file names all say `gaxia-rbx-tools` / "Gaxia RBX Tools". Runtime state that already lives on users' machines (token, refs board, env vars, ports) keeps working without a re-setup beyond reinstalling the plugin.

## Name mapping

| Old | New | Where |
|---|---|---|
| plugin `name` `roblox-mcp` | `gaxia-rbx-tools` | `.claude-plugin/plugin.json`, `marketplace.json` `plugins[0].name` |
| marketplace `name` `roblox-mcp` | `gaxia-rbx-tools` | `marketplace.json` (decision 1) |
| `mcp__plugin_roblox-mcp_<server>__<tool>` | `mcp__plugin_gaxia-rbx-tools_<server>__<tool>` | `agents/*.md`, `.claude/settings.json`, `CLAUDE.md`, skills, tests |
| `roblox-mcp:<skill\|agent>`, `/roblox-mcp:<skill>` | `gaxia-rbx-tools:<…>` | skills, README, AGENTS.md, server hint strings |
| `plugin:roblox-mcp:<server>` | `plugin:gaxia-rbx-tools:<server>` | docs (`/mcp` output) |
| `roblox-mcp@roblox-mcp` | `gaxia-rbx-tools@gaxia-rbx-tools` | install commands |
| `Gaxia-XP/Roblox-MCP` | `Gaxia-XP/gaxia-rbx-tools` | manifests, README, SETUP, skills |
| "Roblox MCP" (brand, UI text, log prefix `[Roblox MCP]`) | "Gaxia RBX Tools" (`[Gaxia RBX Tools]`) | docs, Studio toolbar/panel/log, Blender bl_info/panel/log |
| `plugin/RobloxMCP.lua` | `plugin/GaxiaRbxTools.lua` | file + every reader (tests, CI, sync, embed, bench) |
| `blender/addon/RobloxMCP_Blender.py` | `blender/addon/GaxiaRbxTools_Blender.py` | file + readers |
| installed `RobloxMCP.lua` / `RobloxMCP_Blender.py` / `RobloxMCP_PFDev.lua` | `GaxiaRbxTools.lua` / `GaxiaRbxTools_Blender.py` / `GaxiaRbxTools_PFDev.lua` | sync scripts remove the old copies (decision 3) |
| CoreGui folder `RobloxMCP_Pathfinder`, Blender `ROBLOXMCP_PT_panel` | `GaxiaRbxTools_Pathfinder`, `GAXIARBX_PT_panel` | plugin, add-on |
| server log prefix `[roblox-mcp]`, `[roblox-mcp:broker]` | `[gaxia-rbx-tools]`, `[gaxia-rbx-tools:broker]` | `server/` |
| npm package names `roblox-mcp-server`, `blender-roblox-mcp-server` | `gaxia-rbx-tools-server`, `gaxia-rbx-tools-blender-server` | private packages, not published |
| install markers `.roblox-mcp-installed`, `.roblox-mcp-install.lock` | `.gaxia-rbx-tools-installed`, `.gaxia-rbx-tools-install.lock` | `launch.mjs`, `.gitignore`, tests (first launch reinstalls once; the new cache dir does anyway) |
| user agent, MCP client name, temp-dir prefixes | new name | `server/lib/*` |
| example clone folder `C:\dev\roblox-mcp` | `C:\dev\gaxia-rbx-tools` | README |

## Keep unchanged

- `%LOCALAPPDATA%\Roblox-MCP` data dir: holds the broker token baked into installed Studio plugins, the refs board and the luau-lsp cache. Renaming it gives "Auth token mismatch" until every Studio plugin is re-synced.
- `ROBLOX_MCP_*` / `BLENDER_MCP_*` env vars, ports 8765/8766, `.mcp.json` server keys `roblox` / `blender`, `/health` payload.
- Dock widget id `MultiAISessionPicker`, `MultiAI_*` setting keys, the panel frame name `RobloxMCPPanel` (internal, never shown; keeps saved layouts).
- Historical records: `docs/superpowers/**` (except this spec), `docs/launch/devforum-post.md` (the v7.0.0 launch post), `docs/BUGREPORT-*.md`, the version entries v7.21.0 and older in `README.th.md`, and the dated `[roblox-mcp]` project tags in `skills/roblox-dev/LESSONS.md`.
- Mentions that describe the old name on purpose (the migration section, the old-file cleanup in the sync scripts, the `renames` map).

## Decisions

1. **Marketplace renamed too** (`gaxia-rbx-tools@gaxia-rbx-tools`). Trade-off: keeping the marketplace key `roblox-mcp` would let Claude Code's `renames` map move `enabledPlugins` on auto-update, but the install string would stay `gaxia-rbx-tools@roblox-mcp` forever. The owner asked for everything renamed, and only two machines (GAXIA, Gaxia-NB) need the manual remove/add. `marketplace.json` still carries `"renames": {"roblox-mcp": "gaxia-rbx-tools"}`: it is append-only, costs one line, and covers a machine whose marketplace entry is still registered under the old key. **The owner may switch this to "keep the marketplace key"; that is a one-line change in `marketplace.json` plus the install strings.**
2. **v8.0.0.** Tool names change, so every agent allowlist and permission entry in other projects breaks: a major. All version sources move together (`plugin.json`, `marketplace.json` ×2, `server/package.json`, `server/server.mjs`, `blender/package.json`, `blender/server.mjs`, Studio `PLUGIN_VERSION`, add-on `ADDON_VERSION` + `bl_info`, `SETUP.md`, `blender/test/addon_headless.py`, package-lock).
3. **File renames with cleanup**, the way #49 (`86e596a`) did MultiAI → Roblox MCP: `sync-plugin.ps1` removes an installed `RobloxMCP.lua` (else Studio loads two plugins that both poll the broker); `sync-blender-addon.ps1` removes `RobloxMCP_Blender.py` and tells the user to disable "Roblox MCP Blender Bridge"; `install-dev-plugin.ps1` removes an old `RobloxMCP_PFDev.lua`. The `setup` skill does the same.
4. **The prefix in tests is derived from `plugin.json` `name`** (`plugin-contract.test.mjs`, `uikit-docs.test.mjs`), so a half-done rename (agents on one name, manifest on the other) fails the suite instead of silently stripping subagents of their tools.
5. **Coupled strings change together:** the Studio own-log filter compares the prefix by length (`string.sub(msg, 1, #LOG_PREFIX)`), the poll-loop fixture's end marker comment, and the bench script's one-match toolbar replacement.

## Migration (per machine) — goes in SETUP.md and README.th.md

1. `claude plugin uninstall roblox-mcp@roblox-mcp`, `claude plugin marketplace remove roblox-mcp`.
2. `claude plugin marketplace add Gaxia-XP/gaxia-rbx-tools`, `claude plugin install gaxia-rbx-tools@gaxia-rbx-tools`.
3. Check `~/.claude/settings.json`: `enabledPlugins` has `gaxia-rbx-tools@gaxia-rbx-tools`, no `roblox-mcp@roblox-mcp`; `extraKnownMarketplaces` has no `roblox-mcp` entry.
4. Restart every Claude Code session (the first launch installs npm deps in the new cache dir).
5. Re-sync the Studio plugin (`/gaxia-rbx-tools:setup` or `.\sync-plugin.ps1`) and the Blender add-on; the scripts remove the old files. Reload in each Studio window; re-enable the add-on in Blender.
6. Other projects' `.claude/settings*.json` allow entries and scripts that name `mcp__plugin_roblox-mcp_*` must be updated by hand (list in the report).
7. Optional: `git remote set-url origin https://github.com/Gaxia-XP/gaxia-rbx-tools.git` in each clone (GitHub redirects anyway).

## Out of scope (owner's word needed)

`gh repo rename`, push, PR, merge, release, updating the installed Claude plugin, re-syncing Studio, and editing files outside this repo.

## Verification

`cd server && npm test`; plugin checks from `CLAUDE.md` (compile, locals, unit tests, selene, type-check baseline); `claude plugin validate .claude-plugin/plugin.json`; `git grep -i -E "roblox-mcp|roblox mcp|robloxmcp"` shows only the KEEP list.

## Coordination

Open PRs that touch `plugin/RobloxMCP.lua`, the add-on, `agents/*.md` or the renamed docs will conflict or need the sweep re-run. This branch changes only ~30 lines of the 31k-line plugin file, so git's rename detection carries a PR's edits from `plugin/RobloxMCP.lua` onto `plugin/GaxiaRbxTools.lua` in a merge; conflicts come only where both sides touched the same lines. Whichever of this branch and `feat/pixel-fx` (or any other open PR) merges second re-runs the name sweep (`node tools/rename-sweep.mjs`, idempotent) and then `cd server && npm test`.

The sweep leaves alone the files in "Keep unchanged", any line containing `rename-sweep: keep` (the old-file cleanup in the sync scripts and the setup skill), and any span between `rename-sweep: keep-start` and `rename-sweep: keep-end` (the migration notes in README, README.th and SETUP).
