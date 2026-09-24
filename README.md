# Roblox MCP

[![CI](https://github.com/Gaxia-XP/Roblox-MCP/actions/workflows/ci.yml/badge.svg)](https://github.com/Gaxia-XP/Roblox-MCP/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![MCP tools](https://img.shields.io/badge/MCP%20tools-85-8A2BE2)
![Version](https://img.shields.io/badge/version-6.2.0-green)

**An MCP server + Roblox Studio plugin that lets AI agents build, script, playtest, and visually verify Roblox games.**

It gives an AI agent (Claude Code, or any MCP client) 85 tools inside a live Studio session. The agent can build worlds with real bounding-box math, edit scripts in bulk, walk an NPC through your obby in Play mode, and screenshot the result to check its own work.

🇹🇭 [อ่านภาษาไทย](README.th.md)

![Demo: the agent builds an obby, playtests it with an NPC, moves a pad the NPC can't reach, and re-tests](docs/media/demo.gif)

*The agent builds a 5-stage obby, runs an R15 NPC through every stage in a playtest, finds a jump in stage 2 the NPC can't make, moves that pad, and re-tests until all 5 stages clear. Real Studio footage, sped up.*

## Why this instead of Studio's built-in MCP server?

Roblox Studio now ships a [built-in MCP server](https://create.roblox.com/docs/studio/mcp) that covers the core loop (explore the data model, edit scripts, run Luau, playtest, capture the viewport). Use it if that's all you need.

Roblox MCP is for when you want the agent to do more of the work itself:

- **Spatial building tools.** Use `align_to` (edge snapping), `drop_to_ground` (raycast snapping), `array_clone` (linear/grid/radial), `get_bounds`, `raycast`, `get_parts_in_region`, and `find_path`. Placement is computed from real bounding boxes, not just part centers.
- **Playtests that actually play.** `npc_walk_path` drives a Humanoid through PathfindingService for reliable obby runs. `simulate_input` sends real OS-level keyboard and mouse input. `profile_play_mode` reports FPS and memory.
- **Visual self-verification.** `capture_studio_window`, `screenshot_diff`, `snapshot_camera`/`restore_camera`, plus debug markers, highlights, and beams the agent can draw in the world.
- **Bulk script work.** `script_grep` searches every script in the place. `multi_edit` creates or updates many scripts in one round-trip and one undo step. `luau_typecheck` checks code before it runs.
- **Multi-Studio sessions.** A local broker lets several AI sessions and several open Studio windows run side by side. Sessions pair 1:1 automatically, with optional soft/exclusive claims.
- **Blender → Roblox pipeline.** An optional Blender MCP bridge (16 tools) plus `import_blender_model`, which uploads via Open Cloud or falls back to EditableMesh. A `blender-modeling` skill supplies the topology, UV, rigging, and animation rules.
- **A ready-made agent team.** It ships Claude Code subagents (designer, builder, scripter, UI, tester, Blender builder) that split a game request into parallel work.
- **One-command install.** The whole thing (MCP servers, subagents, skills) installs as a Claude Code plugin.
- **Undo-safe.** Every write is wrapped in `ChangeHistoryService`, so Ctrl+Z works on anything the AI did.

## Requirements

- **Windows 10/11.** The screenshot and input tools use Win32 APIs, and the setup scripts are PowerShell. Other platforms are untested.
- **Roblox Studio**
- **Node.js 20+.** CI tests on 20, 22, and 24.
- **An MCP client.** [Claude Code](https://claude.com/claude-code) is recommended: it installs everything as a plugin, including the subagents and skills. Any MCP client can use the tools.

## Quick start: Claude Code plugin (recommended)

In Claude Code:

```
/plugin marketplace add Gaxia-XP/Roblox-MCP
/plugin install roblox-mcp@roblox-mcp
```

Restart Claude Code, then run:

```
/roblox-mcp:setup
```

The setup skill installs the server's dependencies and the Studio plugin (with your machine's auth token), walks you through turning on **Allow HTTP Requests** in Studio, and checks the connection.

You now have the `roblox` and `blender` MCP servers, the six subagents, and the skills in every project.

## Quick start: manual (any MCP client)

> **Tip:** Clone to a local disk (e.g. `C:\dev`). Running the server from a cloud-synced folder (Google Drive, OneDrive) can make first startup slower than your MCP client's connection timeout.

**1. Clone and install**

```powershell
git clone https://github.com/Gaxia-XP/Roblox-MCP.git C:\dev\roblox-mcp
cd C:\dev\roblox-mcp\server
npm install
```

**2. Install the Studio plugin**

```powershell
cd C:\dev\roblox-mcp
.\sync-plugin.ps1
```

This copies `plugin/MultiAIPlugin.lua` into `%LOCALAPPDATA%\Roblox\Plugins` and bakes in your machine's auth token.

**3. Allow HTTP requests in Studio**

File → Studio Settings → **Security** → **Allow HTTP Requests** = ON.

**4. Register the MCP server**

Claude Code (available in every project):

```powershell
claude mcp add --scope user roblox node "C:\dev\roblox-mcp\server\server.mjs"
```

Other MCP clients:

```json
{
  "mcpServers": {
    "roblox": {
      "command": "node",
      "args": ["C:\\dev\\roblox-mcp\\server\\server.mjs"]
    }
  }
}
```

**5. Verify**

Open Studio. The plugin connects automatically, and the Output window should show:

```
[Roblox MCP] Started - polling http://127.0.0.1:8765
[Roblox MCP] Connected to http://127.0.0.1:8765
```

The **Roblox MCP** toolbar button opens the plugin's panel: connection status with Pause/Resume, the AI sessions that can drive this window, and recent commands.

Then ask your agent to call `get_connection_status`. It should report `"pluginConnected": true`.

See [SETUP.md](SETUP.md) (Thai) for the full walkthrough.

## Example prompts

- "Build a simple 5-stage obby, then playtest it and fix anything the NPC can't clear."
- "Make a coin-collecting simulator with levels and a leaderboard."
- "Add a main menu with Play, Settings, and Shop buttons to the open place."
- "Build a 20×20 brown house with a door that opens."
- "Walk forward in Play mode and tell me if the WalkSpeed feels right."

With the plugin installed, the `orchestrator` skill has Claude Code plan the work and hand it to the subagents (`roblox-designer`, `roblox-builder`, `roblox-scripter`, `roblox-ui`, `roblox-tester`, `blender-builder`), and the results appear in Studio live.

## Plugin contents

| Component | What it is |
|---|---|
| MCP servers | `roblox` (85 tools) and `blender` (16 tools). On first start, they install their own npm dependencies. |
| Subagents | `roblox-designer`, `roblox-builder`, `roblox-scripter`, `roblox-ui`, `roblox-tester`, `blender-builder` |
| Skills | `orchestrator` (plans the work and routes it to the subagents, with quality standards and playtest rules), `/roblox-mcp:setup` (one-time setup), and `blender-modeling` (Blender modeling, texturing, rigging, and animation rules) |

## Tools (85)

| Area (toolset) | Tools |
|---|---|
| **Instances** (`instances`) | `create_part` · `create_parts` · `create_instance` · `create_script` · `duplicate_instance` · `delete_instance` · `set_property` · `batch_set_property` · `rename_instance` · `move_instance` · `insert_model` · `align_to` · `drop_to_ground` · `array_clone` |
| **Explore** (`explore`) | `get_tree` · `get_properties` · `get_bounds` · `find_instances` · `validate_path` · `get_selection` · `workspace_overview` · `diff_workspace` |
| **Scripts & Luau** (`scripts`) | `read_script` · `update_script` · `script_grep` · `multi_edit` · `luau_typecheck` · `run_luau` |
| **Spatial** (`spatial`) | `raycast` · `get_parts_in_region` · `find_path` |
| **Playtest** (`playtest`) | `start_stop_play` · `run_script_in_play_mode` · `simulate_input` · `humanoid_move` · `npc_walk_path` · `create_humanoid_model` · `profile_play_mode` |
| **Camera & visual debug** (`visual`) | `set_camera` · `select_instance` · `snapshot_camera` · `restore_camera` · `add_marker` · `add_highlight` · `create_beam` · `create_particle_burst` |
| **Screenshots & console** (`screenshots`) | `capture_studio_window` · `take_screenshot` · `screenshot_diff` · `get_console_output` · `clear_console_output` |
| **Tags & attributes** (`tags`) | `apply_tag` · `get_tagged` · `get_attributes` · `set_attribute` · `find_by_attribute` |
| **World, audio & animation** (`world`) | `fill_terrain` · `set_lighting` · `play_sound_preview` · `play_sound_in_world` · `tween_property` · `tween_multi` · `play_animation` · `stop_animations` |
| **Physics** (`physics`) | `weld_parts` · `set_collision_group` · `set_collision_groups_collidable` |
| **Player (Play mode)** (`player`) | `give_tool` · `fire_remote` · `get_player_info` · `set_humanoid` · `teleport_player` · `respawn_player` |
| **Assets & import** (`assets`) | `get_asset_info` · `roblox_upload_asset` · `roblox_insert_uploaded_model` · `import_blender_model` |
| **Multi-Studio sessions** (`sessions`) | `list_studios` · `attach_studio` · `detach_studio` · `session_status` |
| **State** (`state`) | `get_studio_mode` · `get_connection_status` · `undo` · `redo` |

`simulate_input`, `take_screenshot`, `capture_studio_window`, and `screenshot_diff` are Windows-only.

## Multi-Studio sessions

The server runs a small broker on `127.0.0.1:8765` by default. Every MCP session (for example, two Claude Code windows in different worktrees) registers with it, and each open Studio registers through the plugin. Sessions pair 1:1 with Studios automatically. Use `list_studios`, `attach_studio`, and `detach_studio` to see or change who is driving which Studio, and use `attach_studio` with a `soft` or `exclusive` claim to reserve one.

To run the old single-session bridge instead, set `ROBLOX_MCP_MODE=inline`.

## Blender bridge (optional)

`blender/` contains a second MCP server (port 8766) and a Blender add-on with 16 tools: primitives, booleans, arrays, mirror, bevel, materials, screenshots, and `blender_export_to_roblox`. It's tested on Blender 4.5 LTS and 5.0. See [blender/addon/README.md](blender/addon/README.md).

## Other MCP clients

The tools work in any MCP client over stdio. The subagents and skills are built for Claude Code. [`AGENTS.md`](AGENTS.md) points other coding agents (Codex, Cursor, Copilot, …) to the same orchestrator guide, and the skills in `skills/` use the open `SKILL.md` format.

| Client | Notes |
|---|---|
| **Cursor** | Cursor caps active tools at about 40 across all servers. Set `ROBLOX_MCP_TOOLSETS=core` (37 tools), and turn off the `blender` server unless you need it. |
| **VS Code (Copilot agent mode)** | VS Code caps a request at 128 tools. All 101 fit on their own; if other servers push you over, narrow with `ROBLOX_MCP_TOOLSETS`. |
| **Gemini CLI / Gemini models** | Tool schemas stay inside the JSON Schema subset Gemini accepts (no `oneOf`/`anyOf`/`allOf`, every array has `items`). A CI test enforces this. |

The limits above are the clients' documented caps. CI and Claude Code are the tested paths. Reports from other clients are welcome.

Start the server through `launch.mjs`, which installs npm dependencies on first run. Cursor example:

```json
{
  "mcpServers": {
    "roblox": {
      "command": "node",
      "args": ["C:\\dev\\roblox-mcp\\launch.mjs", "server/server.mjs"],
      "env": { "ROBLOX_MCP_TOOLSETS": "core" }
    }
  }
}
```

### Toolsets

`ROBLOX_MCP_TOOLSETS` takes a comma-separated list of toolset names (the lowercase names in the [Tools](#tools-85) table), the `core` preset (`state`, `explore`, `scripts`, `instances`, `screenshots` = 37 tools), or single tool names. `state` is always included. Unset or `all` exposes everything.

Examples: `core` · `core,playtest` (44 tools) · `explore,scripts,npc_walk_path`. If something calls a hidden tool, the server answers `tool not enabled`.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `ROBLOX_MCP_PORT` | `8765` | HTTP port for the plugin/broker. The plugin must point to the same port. |
| `ROBLOX_MCP_TOKEN` | machine token | Shared secret between server and plugin. By default, one is generated and stored in `%LOCALAPPDATA%\Roblox-MCP\broker-token`. |
| `ROBLOX_MCP_MODE` | `broker` | `inline` = single-session bridge, no broker |
| `ROBLOX_MCP_TARGET` | — | Pin this session to a specific Studio |
| `ROBLOX_MCP_TOOLSETS` | `all` | Expose only some tools. See [Toolsets](#toolsets). |
| `ROBLOX_OPEN_CLOUD_API_KEY` / `ROBLOX_OPEN_CLOUD_CREATOR_ID` | — | Needed for `roblox_upload_asset` and Open Cloud mesh import |

## Security

The plugin executes whatever the server sends it, including arbitrary Luau via `run_luau`. To limit who can do that:

- The server only listens on `127.0.0.1` and rejects requests whose `Host` header isn't `127.0.0.1`/`localhost`. This blocks DNS-rebinding attacks from browser tabs.
- By default, a per-machine token is required. `sync-plugin.ps1` bakes it into the plugin, so a mismatched plugin gets `401` and won't connect.
- Only run it on a machine you trust, and only connect MCP clients you trust.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Tools return `"timeout"` | Call `get_connection_status`. If `pluginConnected: false`, make sure Studio is open and Output shows `[Roblox MCP] Connected`. The **Roblox MCP** panel (toolbar button) says why when it isn't. |
| Output says `Http requests are not enabled` | Turn on **Allow HTTP Requests** (Quick start step 3). |
| MCP client shows the server failed to connect / timed out | Plugin: run `/roblox-mcp:setup` (it pre-installs dependencies), then reconnect in `/mcp`. Manual: make sure `npm install` ran in `server/`. If the repo is on a cloud-synced drive, move it to a local disk. |
| New features don't show up in Studio | Run `.\sync-plugin.ps1`, then Plugins tab → right-click **MultiAIPlugin** → **Reload**. |
| Plugin can't connect (401) after changing the token | Server and plugin tokens differ. Re-run `.\sync-plugin.ps1` and reload the plugin. |
| Screenshots include the taskbar or other apps | Use `capture_studio_window` instead of `take_screenshot`. |

## Development

```powershell
cd server
npm test
```

To try your working copy as a plugin without installing it:

```powershell
claude --plugin-dir C:\dev\roblox-mcp
claude plugin validate C:\dev\roblox-mcp
```

```
.claude-plugin/  plugin + marketplace manifests
.mcp.json        plugin MCP servers (started through launch.mjs)
launch.mjs       installs a server's npm dependencies on first start, then runs it
agents/          Claude Code subagents
skills/          Claude Code skills (orchestrator, setup, blender-modeling)
server/          MCP server, broker, tool schemas (tools.mjs), OS helpers (os-tools.mjs), tests
plugin/          MultiAIPlugin.lua (the Studio side)
blender/         Blender MCP server + add-on
docs/            design notes and bug reports
```

Issues and pull requests are welcome.

## License

[MIT](LICENSE) © 2026 Gaxia (Gaxia-XP)
