# Gaxia RBX Tools

[![CI](https://github.com/Gaxia-XP/gaxia-rbx-tools/actions/workflows/ci.yml/badge.svg)](https://github.com/Gaxia-XP/gaxia-rbx-tools/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![MCP tools](https://img.shields.io/badge/MCP%20tools-17%20%2B%207%20Blender-8A2BE2)
![Version](https://img.shields.io/badge/version-8.24.0-green)

**An MCP server + Roblox Studio plugin that lets AI agents design, build, script, animate, playtest, and visually verify Roblox games.**

It gives an AI agent (Claude Code, or any MCP client) 18 tools inside a live Studio session, one per discipline (world building, terrain, lighting, scripting, UI, animation, VFX, audio, assets, mesh modeling, playtesting, design references, monetization), each with a set of actions. A Blender bridge adds 7 more for custom meshes. The agent builds with real bounding-box math, writes and syntax-checks scripts, rigs and keys animations, lints UI, walks an NPC through your obby, and screenshots the result to check its own work.

🇹🇭 [อ่านภาษาไทย](README.th.md)

![Demo: the agent builds an obby, playtests it with an NPC, moves a pad the NPC can't reach, and re-tests](docs/media/demo.gif)

*The agent builds a 5-stage obby, runs an R15 NPC through every stage in a playtest, finds a jump in stage 2 the NPC can't make, moves that pad, and re-tests until all 5 stages clear. Real Studio footage, sped up.*

## Why this instead of Studio's built-in MCP server?

Roblox Studio ships a [built-in MCP server](https://create.roblox.com/docs/studio/mcp) that covers the core loop (explore the data model, edit scripts, run Luau, playtest, capture the viewport). Use it if that's all you need.

Gaxia RBX Tools is for when you want the agent to do more of the work itself, in every discipline:

- **Design first.** The `design` tool pulls references from the web, generates concept images (your Codex CLI on your ChatGPT plan, or `agy` on your Google plan), and draws wireframes and pixel art locally. The agents agree the look with you before building UI, models, or maps.
- **World building.** Nested instance specs, smart value conversion (hex colors, UDim2, CFrames, sequences, enums), align/drop/pivot on parts and models, CSG, welds, collision groups, pixel/voxel art, scatter on terrain, tiling grid textures on parts, noise terrain generation, and lighting presets.
- **Mesh modeling in Studio.** The `mesh` tool builds and sculpts MeshParts with EditableMesh: quad primitives, sculpt brushes (draw, crease, grab, inflate, …), deformers (twist, bend, taper, noise), extrude and inset, subdivision, mirror, vertex colors, UVs, and custom Luau. The editable source is saved with the place, every call is one undo step, and `mesh publish` uploads the result so it shows in live games.
- **UI that holds up.** Styled like the web: a StyleSheet holds the tokens and rules (sizes, colors, fonts, hover states, container queries) and the GUI tree holds only structure, so one rule restyles every screen. `ui lint` lays the UI out on phone, tablet, desktop, and VR sizes and catches overflowing text, low contrast, tiny buttons, off-screen and overlapping elements, and style rules that don't apply. `ui export` moves an existing GUI onto a sheet in place, and checks that nothing on screen changed. `ui convert` turns an approved HTML mockup into the ScreenGui: same places, letters and colors on a phone and on a desktop, its art uploaded once (your yes to the page covers it), and pictures of the page and Studio side by side.
- **Animation end to end.** Build R15/R6 or custom Motor6D rigs, author KeyframeSequences with easing and sync markers, preview poses in Edit mode, and publish through Open Cloud.
- **Sound and VFX.** Verify sound ids before using them, mix with SoundGroups, and drop in 16 tuned effect presets (fire, explosion, rain, beams, trails, …) or templates for scripts.
- **Playtests that actually play.** Real OS keyboard and mouse input, NPC path walks, whole tests in one call with logs and a return value, FPS/memory profiling.
- **Visual self-verification.** Screenshots of Studio's 3D view taken by the plugin (local and cloud), whole-window shots with click mapping, camera presets fitted to a target, highlights and markers that are never saved with the place.
- **Blender → Roblox pipeline.** Build at stud scale, low-poly and voxel models with one palette texture, rigs and keyframes, renders and reference planes, a Roblox-readiness check, and import via Open Cloud or EditableMesh.
- **A design-first agent team.** Claude Code subagents (designer, builder, scripter, UI, animator, FX, tester, visual reviewer, Blender builder) with a skill per discipline. The [visual reviewer](agents/roblox-visual-reviewer.md) independently checks Blender renders and Studio captures against the approved reference and flags regressions.
- **Code rules for the game code it writes.** Typed APIs with doc comments (Studio autocompletes them), performance first (`const`, tables sized once, pooling instead of per-event clones, buffers, Parallel Luau for heavy work, measured before and after), and Gaxia Packages in every game: gaxia-rbx-tools bundles them and `script install_gaxia` puts them into the place. That one is mandatory: in a place without them, new scripts are refused until they are installed or your reason for going without is recorded in the place, and a reusable system they lack is added to Gaxia Packages for the next game. Agents propose performance refactors of your existing code instead of applying them unasked.
- **Selling, wired to the code.** Create and price developer products and game passes, set the server size, and check that the ids in your scripts are this game's items and on sale, through Open Cloud.
- **Few tools, full coverage.** 18 tools instead of 85: less context for the model, fewer wrong picks, and a clear error naming the missing parameter when a call is incomplete.
- **Multi-Studio sessions and undo safety.** A local broker routes several AI sessions and Studio windows; every write is one `ChangeHistoryService` step, script text included (except text that `script run` code writes itself).

## Requirements

- **Windows 10/11.** The screenshot and input actions use Win32 APIs, and the setup scripts are PowerShell. Other platforms are untested.
- **Roblox Studio**
- **Node.js 20+.** CI tests on 20, 22, and 24. `ui convert` (an HTML mockup page to a ScreenGui) needs Node 22 or newer, and Chrome, Chromium or Edge.
- **An MCP client.** [Claude Code](https://claude.com/claude-code) is recommended: it installs everything as a plugin, including the subagents and skills. Any MCP client can use the tools.
- Optional: **Blender 4.5 LTS or 5.0** for the Blender bridge; **Open Cloud API keys** for uploads; the **[Codex CLI](https://learn.chatgpt.com/docs/codex/cli)**, signed in with ChatGPT, for concept images, with the [Antigravity CLI](https://antigravity.google/docs/getting-started/?tab=cli) (`agy`) as its backup.

## Quick start: Claude Code plugin (recommended)

In Claude Code:

```
/plugin marketplace add Gaxia-XP/gaxia-rbx-tools
/plugin install gaxia-rbx-tools@gaxia-rbx-tools
```

Restart Claude Code, then run:

```
/gaxia-rbx-tools:setup
```

The setup skill installs the server's dependencies and the Studio plugin (with your machine's auth token), walks you through turning on **Allow HTTP Requests** in Studio, and checks the connection.

You now have the `roblox` and `blender` MCP servers, the eight subagents, and the skills in every project.

## Quick start: manual (any MCP client)

> **Tip:** Clone to a local disk (e.g. `C:\dev`). Running the server from a cloud-synced folder (Google Drive, OneDrive) can make first startup slower than your MCP client's connection timeout.

**1. Clone and install**

```powershell
git clone https://github.com/Gaxia-XP/gaxia-rbx-tools.git C:\dev\gaxia-rbx-tools
cd C:\dev\gaxia-rbx-tools\server
npm install
```

**2. Install the Studio plugin**

```powershell
cd C:\dev\gaxia-rbx-tools
.\sync-plugin.ps1
```

This copies `plugin/GaxiaRbxTools.lua` into `%LOCALAPPDATA%\Roblox\Plugins` and bakes in your machine's auth token.

**3. Allow HTTP requests in Studio**

File → Studio Settings → **Security** → **Allow HTTP Requests** = ON.

**4. Register the MCP server**

Claude Code (available in every project):

```powershell
claude mcp add --scope user roblox node "C:\dev\gaxia-rbx-tools\server\server.mjs"
```

Other MCP clients:

```json
{
  "mcpServers": {
    "roblox": {
      "command": "node",
      "args": ["C:\\dev\\gaxia-rbx-tools\\server\\server.mjs"]
    }
  }
}
```

**5. Verify**

Open Studio. The plugin connects automatically, and the Output window should show:

```
[Gaxia RBX Tools] Plugin v8.24.0 started - polling http://localhost:8765
[Gaxia RBX Tools] Connected to http://localhost:8765
```

The **Gaxia RBX Tools** island floats over the viewport and shows the connection status and the command running now. Click it to open the panel: Pause/Resume, the local server, the **Cloud** row of the optional [companion](#companion-cloud-sessions-optional) that links this PC with the [cloud server](server/cloud/README.md), the AI sessions that can drive this window, and recent commands. Drag it anywhere; the toolbar button hides it or brings it back. It shows in Edit mode only: a playtest hides it, and it comes back when you stop.

Then ask your agent to call the `studio` tool with `action: "status"`. It should report `"pluginConnected": true` and a plugin version matching `serverVersion`.

See [SETUP.md](SETUP.md) (Thai) for the full walkthrough.

## Example prompts

- "Build a simple 5-stage obby, then playtest it and fix anything the NPC can't clear."
- "Make a coin-collecting simulator with levels, a shop, and a leaderboard."
- "Design a main menu like the ones in popular tycoon games, show me two options, then build the one I pick."
- "Make a pixel-art sword and shield set, 16×16, and put them on display stands in the lobby."
- "Rig this robot model, give it an idle and a wave animation, and play a servo sound on each wave."
- "Add rain, thunder with a lightning flash, and footstep sounds on the wooden bridge."

With the plugin installed, the `orchestrator` skill has Claude Code agree the design with you, plan the work, and hand it to the subagents; the results appear in Studio live.

## Plugin contents

| Component | What it is |
|---|---|
| MCP servers | `roblox` (18 tools) and `blender` (7 tools). On first start, they install their own npm dependencies. |
| Subagents | `roblox-designer`, `roblox-builder`, `roblox-scripter`, `roblox-ui`, `roblox-animator`, `roblox-fx`, `roblox-tester`, `roblox-visual-reviewer`, `blender-builder`, `roblox-trend-researcher` |
| Skills | `orchestrator` (the design gate, planning, routing, quality standards), `studio-tools` (tool mechanics), one skill per discipline (`ui-design`, `modeling`, `animation`, `audio-vfx`, `building`, `scripting`), `mesh-modeling` (rules, patterns, and tested blueprints for `mesh` props; soft and curvy models sculpted in Luau, with shadows baked in), `asset-vetting` (pass/fail gates for Creator Store assets: looks, budgets, licensing, and the scripts inside), `ui-polish` (the craft pass for a finished GUI: subtract, remove generated-UI tells, usability checks, details and motion), `game-thumbnails` (game icon and thumbnail sets: Roblox's specs and content rules, a hook that survives card size, honest gameplay captures, a set for thumbnail personalization), `/gaxia-rbx-tools:ui-handbook` (a game-neutral UI kit: a guide to sizes, safe areas, phone dead zones and the UI bugs that come back in every project, plus drop-in Luau components SafeArea, WindowStack, SideRail, CardGrid, Motion and Toast with use cases), `/gaxia-rbx-tools:roblox-creatures` (creature studies, and a finished animated ice dragon to reuse or turn into another creature: skinned mesh, 16 clips, effects, sounds, controller kit, build scripts and playbook), `/gaxia-rbx-tools:procedural-models` (one object in any size, count or colour with Roblox's ProceduralModel: a kit that assembles ready mesh pieces, a finished market stall and bridge, a checker, a playbook and pitfalls), `/gaxia-rbx-tools:admin-panel` (a game-neutral staff panel kit: roles and permissions, 30 commands, a command bar, four layouts and themes; `script install kit="admin-panel"` puts it in the place, and a Settings file, a data Adapter and a CustomCommands folder make it the game's own), `roblox-dev` (the owner's playbook from real projects: persistent Blender meshes via Open Cloud or CreateAssetAsync, water and waterfall Beams, race-course rules, obby and anti-cheat patterns, UGC item making and fees, quality gates with check scripts for z-fighting and flush joints, a step-by-step feature/defect workflow, Studio gotchas, and a running lessons log), `blender-modeling` (Blender tool facts plus modeling, texturing, rigging, and animation references), `/gaxia-rbx-tools:roblox-vfx-compose` and `/gaxia-rbx-tools:roblox-vfx-art` (pro-grade effects: starter cards per effect type, placement and timing gates, a lint, a 3D preview, and our own texture generators; need Python with numpy, scipy and Pillow), `/gaxia-rbx-tools:pixel-fx` (pixelfx effects as Roblox sprite sheets and particle flipbooks: find, recolour, preview, export, upload and record, plus the `PixelSprite` and `PixelFlipbook` Luau runtime; needs Node 18+ and git, fetches the pinned pixelfx on first use), `/gaxia-rbx-tools:roblox-trends` (trend scans, social scouting, game concepts, a hit-game scorecard, live-game metrics, zero-budget launch, and strategy Q&A), `/gaxia-rbx-tools:roblox-game-builder` (a chosen concept → design doc, balancing spreadsheet, and pitch deck; needs Python with `openpyxl` and `python-pptx`), `luau-code-search` (find Luau code by meaning, in Thai or English, in a Rojo project; needs a `gx-` API key, saved once per machine, and sends code chunks to Gaxia's embedding server), `roblox-project-setup` (turns a game into a Rojo + git + codegraph project and syncs it with Studio), and `/gaxia-rbx-tools:setup` |
| Hooks | `hooks/agent-board.mjs`: the agent board (below). Sessions on one repo coordinate through a shared board instead of waking each other with messages. |
| Knowledge base | `knowledge/`: 15 modules on how Roblox discovery, virality, retention, and monetization work for a small studio, which the trend and game-builder skills cite |

## Tools

Every tool takes an `action`. A call that's missing a parameter is refused before it reaches Studio, with a message naming what's needed.

| Tool | Actions |
|---|---|
| `studio` | `status` · `list` · `attach` · `detach` · `join` · `name` · `lease` · `release` · `who` |
| `explore` | `overview` · `tree` · `inspect` · `find` · `selection` · `read_script` · `grep` · `raycast` · `region` · `pathfind` · `route` · `snapshot` (`deep`: a restorable copy) · `diff` |
| `instance` | `create` · `set` · `delete` · `clone` · `undo` · `redo` · `restore` (back to a deep snapshot, as one undo step) |
| `build` | `align` · `drop` · `pivot` · `group` · `csg` · `weld` · `collision` · `voxels` · `scatter` · `texture` · `lint` |
| `terrain` | `fill` · `replace` · `clear` · `generate` |
| `environment` | `apply` · `inspect` |
| `script` | `write` · `edit` · `revert` · `check` · `lint` · `typecheck` · `install` · `install_gaxia` · `sync` · `sync_pull` · `sync_status` · `sync_release` · `run` · `test` |
| `ui` | `build` · `style` · `theme` · `lint` · `inspect` · `export` · `convert` |
| `animation` | `rig` · `joints` · `create` · `preview` · `stop` · `info` · `publish` |
| `vfx` | `create` · `emit` · `presets` |
| `audio` | `preview` · `create` · `inspect` · `stop` |
| `asset` | `search` · `info` · `insert` · `scan` · `kit_audit` · `upload` · `import` |
| `mesh` | `create` · `edit` · `info` · `restore` · `publish` |
| `playtest` | `start` · `stop` · `run` · `console` · `input` · `player` · `move` · `walk` · `npc` · `give_tool` · `fire_remote` · `profile` · `debug` |
| `view` | `screenshot` · `diff` · `camera` · `select` · `highlight` · `marker` · `clear` |
| `design` | `fetch` · `generate` · `sketch` · `list` · `show` |
| `monetize` | `list` · `create` · `update` · `check` · `settings` |
| `uikit` | `catalog` · `build` · `check` · `retheme` |

Blender: `blender_scene`, `blender_model`, `blender_material`, `blender_animation`, `blender_view`, `blender_export`, `blender_python`. The full catalog with what each action does is [skills/orchestrator/references/tools.md](skills/orchestrator/references/tools.md).

`view screenshot`/`diff` with `source: "window"` and `playtest input` are Windows-only.

<!-- rename-sweep: keep-start -->
### Upgrading from v7 (`roblox-mcp`)

v8.0.0 renames the repo, the plugin and the marketplace from `roblox-mcp` to `gaxia-rbx-tools`, so the tools are now `mcp__plugin_gaxia-rbx-tools_roblox__*` / `mcp__plugin_gaxia-rbx-tools_blender__*` and the skills and agents `gaxia-rbx-tools:<name>`. Once per machine:

```
claude plugin uninstall roblox-mcp@roblox-mcp
claude plugin marketplace remove roblox-mcp
claude plugin marketplace add Gaxia-XP/gaxia-rbx-tools
claude plugin install gaxia-rbx-tools@gaxia-rbx-tools
```

Then check `~/.claude/settings.json` (`enabledPlugins` has `gaxia-rbx-tools@gaxia-rbx-tools` and no `roblox-mcp@roblox-mcp`; `extraKnownMarketplaces` has no `roblox-mcp`), restart every Claude Code session, and reinstall the Studio plugin (`/gaxia-rbx-tools:setup` or `.\sync-plugin.ps1`, which removes the old `RobloxMCP.lua`) and the Blender add-on (`.\sync-blender-addon.ps1`, then disable **Roblox MCP Blender Bridge** and enable **Gaxia RBX Tools Blender Bridge**). Permission entries and scripts in other projects that name `mcp__plugin_roblox-mcp_*` need the new names. The `%LOCALAPPDATA%\Roblox-MCP` folder, the `ROBLOX_MCP_*` / `BLENDER_MCP_*` variables and ports 8765/8766 are unchanged.
<!-- rename-sweep: keep-end -->

### Upgrading from v6

v7 replaces the 85 single-purpose tools with the ones above. Reinstall the Studio plugin (`/gaxia-rbx-tools:setup` or `.\sync-plugin.ps1`) and reload it; `studio status` says so if the plugin is older than the server. Common mappings:

| v6 | v7 |
|---|---|
| `get_connection_status` / `get_studio_mode` | `studio status` |
| `get_tree`, `get_properties`, `get_bounds`, `find_instances`, `get_tagged`, `find_by_attribute` | `explore tree`, `explore inspect`, `explore find` |
| `create_part(s)`, `create_instance`, `set_property`, `batch_set_property`, `set_attribute`, `apply_tag`, `rename_instance`, `move_instance` | `instance create` / `instance set` |
| `duplicate_instance`, `array_clone` | `instance clone` |
| `align_to`, `drop_to_ground`, `weld_parts`, collision tools | `build align` / `drop` / `weld` / `collision` |
| `fill_terrain`, `set_lighting` | `terrain fill`, `environment apply` |
| `create_script`, `update_script`, `multi_edit`, `luau_typecheck`, `run_luau` | `script write` / `edit` / `check` / `run` |
| `play_animation`, `stop_animations` | `animation preview` / `stop` |
| `create_particle_burst`, `create_beam`, `play_sound_*` | `vfx create`/`emit`, `audio preview`/`create` |
| `insert_model`, `roblox_upload_asset`, `import_blender_model` | `asset insert` / `upload` / `import` |
| `start_stop_play`, `run_script_in_play_mode`, `simulate_input`, `get_console_output` | `playtest start`/`stop`/`run`/`input`/`console` |
| `capture_studio_window`, `take_screenshot`, `screenshot_diff`, `set_camera`, `add_highlight`, `add_marker` | `view screenshot` / `diff` / `camera` / `highlight` / `marker` |
| `list_studios`, `attach_studio`, `detach_studio`, `session_status` | `studio list` / `attach` / `detach` / `status` |
| `undo`, `redo` | `instance undo` / `redo` |

## Multi-Studio sessions

The server runs a small broker on `127.0.0.1:8765` by default. Every MCP session (for example, two Claude Code windows in different worktrees) registers with it, and each open Studio registers through the plugin. Sessions pair 1:1 with Studios automatically. Use `studio list`, `studio attach`, and `studio detach` to see or change who is driving which Studio, and `studio attach` with a `soft` or `exclusive` claim to reserve one. Any Studio tool takes `studio_target` to route one call.

Several sessions can also share one Studio: the others `studio join` it, `studio lease` the parts of the place they will change (another session's write there is refused), and see each other with `studio who`. Undo only steps back your own session's changes, and only the session that started a playtest can stop it or act in it. In a Studio window's panel, Connect adds a session beside the ones already connected and Disconnect removes one; a disconnected session stays out until you connect it again. Before it joins, a second session's `studio status` already shows the Studio's owner and members with a `studio join` hint. If the broker restarts (the session hosting it exited), each session gets its Studio, membership and leases back by itself; the owner stays owner even when a member reconnects first. The lease idle time, `ROBLOX_MCP_LEASE_IDLE_MS`, goes in the shell that starts Claude Code, since any session may host the broker.

To run the old single-session bridge instead, set `ROBLOX_MCP_MODE=inline`.

### Agent board (sessions on one repo)

A message to another Claude session (SendMessage) starts a turn there; if that session has been idle, its whole context is read again. The plugin's hooks give sessions a board to pull from instead, read only while they are already working. Each repo has one board, shared by all its worktrees, at `<git common dir>/agent-board/board.jsonl` (never committed). Agents learn the commands at session start: `read`, `claim <paths, globs or resources like git:main>`, `release`, and `note "..."`. New entries from other sessions appear with your next prompt or edit. An edit, or a git push, merge, rebase or commit, that lands on another session's live claim is stopped once with the claim shown; a retry goes through. Claims expire (default 2 h), so a session that dies leaves nothing locked. A broken board never blocks work.

## Companion (cloud sessions, optional)

The companion is a small program on a Windows PC that lets a cloud session (claude.ai, Claude Code on the web) drive Studio while no Claude session runs on that PC. It starts at sign-in, keeps the local broker up, links to the [cloud server](server/cloud/README.md), and starts the local server for each cloud session. It opens no port to the network.

You can pair several PCs with one account. Each chat works on one of them: tell the AI the PC's name, or it asks. See [several PCs](server/cloud/README.md).

Cloud sessions can use Blender on that PC too, and send the models into Studio: `blender_export export` and `asset import` take a model name instead of a path, and the import uploads to your Roblox account (or to the group that owns the open place) with the Open Cloud key set on the PC. Not available: `blender_scene save`, `blender_material texture`, `blender_view reference`, or `blender_python` (see [what works through the companion](server/cloud/README.md#what-works-through-the-companion)).

Cloud sessions can also run PowerShell commands on that PC with the `shell` tool, but only after you turn it on there: run the installed copy's `companion\install.mjs allow-shell` and type yes. A cloud session can then do everything you can do on that PC, without asking before each command, and see picture files on it (`picture`). Every command and picture is written to `%LOCALAPPDATA%\Roblox-MCP\shell.log`; `deny-shell` or Disconnect ends what runs and turns it off. See the [design](docs/superpowers/specs/2026-12-22-companion-shell-design.md).

Cloud sessions can read and change files on that PC with the `files` tool, and use the agent board of its projects with `board`, in the folders you allow and nowhere else: run the installed copy's `companion\install.mjs allow-folder "C:\dev\Roblox" --except private` and type yes. They can't delete; the old text is kept in `%LOCALAPPDATA%\Roblox-MCP\file-backups` for 30 days, and every file they open is in `files.log` beside it. `remove-folder` or Disconnect stops it. While shell access is on, commands still reach the whole PC. See the [design](docs/superpowers/specs/2026-12-29-cloud-files-design.md).

Cloud sessions can open Studio on that PC by themselves too: a place by its id, a blank Baseplate, or a place file sent from the cloud session's own machine. At most 3 windows that they opened run at once; yours don't count and they can't close yours. A window that may hold unsaved work closes only after you agree to lose it. See [Studio windows](server/cloud/README.md#studio-windows).

Run the install in a PowerShell you open from the Start menu, outside the Claude desktop app: not in the app's Terminal tab, and not by Claude. Programs the app starts see a private copy of `%LOCALAPPDATA%` and of part of `HKCU`, so the companion installed from there may never start.

```powershell
node "<plugin folder>\companion\install.mjs" install
```

It copies the program to `%USERPROFILE%\.gaxia-rbx-tools\<version>` and adds the start-at-sign-in entry `GaxiaRbxCompanion` under `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`. Then pair it once with **Connect** on the island's **Cloud** row. `status` and `stop` do what they say; `uninstall` stops it, unpairs the PC, and removes the entry and the folder. Run `install` again after the plugin updates: `studio status` hints while the companion is older. Its log is `%LOCALAPPDATA%\Roblox-MCP\companion.log`.

## Blender bridge (optional)

`blender/` contains a second MCP server (port 8766) and a Blender add-on with 7 tools: scene management, modeling (exact-size primitives, any modifier, booleans, voxels, low-poly), materials (face colors, palette baking, textures), rigging and keyframes, renders and reference images, a Roblox-readiness check and export, and guarded Python. It's tested on Blender 4.5 LTS and 5.0. See [blender/addon/README.md](blender/addon/README.md).

With Blender installed and no window open, the first Blender command starts one without a window (Windows; the newest under `C:\Program Files\Blender Foundation`, or `BLENDER_EXE`). It has a 5-stud scale dummy, renders but takes no viewport screenshot, and quits after 30 minutes without a command, when you open a Blender window, or when the session that started it ends. Its scene is saved after each command (`%LOCALAPPDATA%\Roblox-MCP\blender\windowless.blend`) and opened again at the next start; `blender_scene clear` starts over. `BLENDER_HEADLESS=off` turns it off.

## Other MCP clients

The tools work in any MCP client over stdio. The subagents and skills are built for Claude Code. [`AGENTS.md`](AGENTS.md) points other coding agents (Codex, Cursor, Copilot, …) to the same orchestrator guide, and the skills in `skills/` use the open `SKILL.md` format.

| Client | Notes |
|---|---|
| **Cursor** | Cursor caps active tools at about 40 across all servers. All 24 tools fit; narrow with `ROBLOX_MCP_TOOLSETS` if other servers push you over. |
| **VS Code (Copilot agent mode)** | VS Code caps a request at 128 tools; all 24 fit. |
| **Gemini CLI / Gemini models** | Tool schemas stay inside the JSON Schema subset Gemini accepts (no `oneOf`/`anyOf`/`allOf`, every array has `items`). A CI test enforces this. |

The limits above are the clients' documented caps. CI and Claude Code are the tested paths. Reports from other clients are welcome.

Start the server through `launch.mjs`, which installs npm dependencies on first run. Cursor example:

```json
{
  "mcpServers": {
    "roblox": {
      "command": "node",
      "args": ["C:\\dev\\gaxia-rbx-tools\\launch.mjs", "server/server.mjs"],
      "env": { "ROBLOX_MCP_TOOLSETS": "core" }
    }
  }
}
```

### Toolsets

`ROBLOX_MCP_TOOLSETS` takes a comma-separated list of tool names or presets: `core` (studio, explore, instance, script, view, playtest), `world` (studio, explore, instance, build, terrain, environment, view, asset, mesh), `art` (studio, explore, instance, ui, animation, vfx, audio, asset, mesh, design, view). `studio` is always included. Unset or `all` exposes everything. A call to a hidden tool gets `tool not enabled`.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `ROBLOX_MCP_PORT` | `8765` | HTTP port for the plugin/broker. The plugin must point to the same port. |
| `ROBLOX_MCP_TOKEN` | machine token | Shared secret between server and plugin. By default, one is generated and stored in `%LOCALAPPDATA%\Roblox-MCP\broker-token`. |
| `ROBLOX_MCP_MODE` | `broker` | `inline` = single-session bridge, no broker |
| `ROBLOX_MCP_TARGET` | — | Pin this session to a specific Studio |
| `ROBLOX_MCP_TOOLSETS` | `all` | Expose only some tools. See [Toolsets](#toolsets). |
| `ROBLOX_OPEN_CLOUD_API_KEY` / `ROBLOX_OPEN_CLOUD_CREATOR_ID` / `ROBLOX_OPEN_CLOUD_CREATOR_TYPE` | — | Open Cloud uploads: `asset upload`/`import`, `animation publish` (in a group's open place the group owns the file, not this creator). `monetize` needs only the key, with scopes `developer-product:read`/`write`, `game-pass:read`/`write`, and `universe.place:write` for the experience. On Windows, when the server is started with none of the three, it reads them from the Windows user environment; setting one, even to an empty value, turns that off. |
| `ROBLOX_MCP_REFS_DIR` | `%LOCALAPPDATA%\Roblox-MCP\refs` | Where `design` keeps references and concepts |
| `ROBLOX_MCP_FLOW_CLI` | — | Full path of a script of your own that makes pictures with Google Flow. When set, `design generate` tries it first, and the Codex CLI and then `agy` when it can't. It is run as `node <path> image --size 1k --ratio <1:1, 3:2 or 2:3> --count 1 [--ref <image>] --out <folder> "<prompt>"`. It saves the picture in the folder and exits with 0, or prints why it can't and exits with another code; "unusual activity" or "daily limit" in that text stops it for a day. Automating Flow can get the Google account limited |
| `OPENAI_API_KEY` / `GEMINI_API_KEY` | — | Pay-per-image alternatives for `design generate`, used only when named (`provider`, or `ROBLOX_MCP_IMAGE_PROVIDER` as the default) |

The full list, including the Blender and multi-session variables, is in [skills/orchestrator/references/multi-studio.md](skills/orchestrator/references/multi-studio.md).

## Security

The plugin executes whatever the server sends it, including arbitrary Luau via `script run`. To limit who can do that:

- The server only listens on `127.0.0.1` and rejects requests whose `Host` header isn't `127.0.0.1`/`localhost`. This blocks DNS-rebinding attacks from browser tabs.
- By default, a per-machine token is required. `sync-plugin.ps1` bakes it into the plugin, so a mismatched plugin gets `401` and won't connect.
- `design fetch` only fetches public http(s) addresses. The address is checked when the connection opens (so a second DNS answer can't rebind it), every redirect hop is re-checked, and loopback, private, link-local, and IPv4-in-IPv6 forms of them are refused, so a web page can't make the server reach the broker or your LAN. Downloads are time-limited and size-capped while they stream. `design generate` only sends images saved on the design board to the provider.
- `blender_python` parses code before running it and refuses file, process, and eval-style access and Blender's own script runners. It's a guard against accidents, not a sandbox: Python has too many indirect routes to close them all statically.
- `asset insert` vets an asset before it's parented: the plugin collects its instances and script sources, and the server's judge (`server/lib/luau/vet.mjs`) returns a verdict and line-numbered findings. Scripts are stripped by default from assets you don't own; `keep` releases someone else's asset from quarantine only on a clean verdict, or a review one with `allow_live`; never a reject. `asset scan` vets what's already in the place. `asset kit_audit` audits a kit already in the place without changing it: where its folders go, remote code, allow-lists, foreign ids, notices and setup instructions, with a plan that starts with rebuilding its scripts.
- `script lint` checks the place's RemoteEvent and RemoteFunction handlers (types, allow-lists, ranges, client-chosen targets, cooldowns, client-only role checks, paid grants without a receipt, `InvokeClient`), its `ProcessReceipt` handlers (one owner, server only, the PurchaseId saved before `PurchaseGranted`, no default grant, every prompted product handled) and its data saving (OrderedDataStores, loaded flags, `BindToClose`, `pcall`, session locks) in the server (`server/lib/luau/luau-lint.mjs`), and `script write`/`edit` warn on the high issues in what they write. It reports "N issues found": a heuristic, not a proof that a handler is safe.
- `script typecheck` and the Luau language server (`.lsp.json`: diagnostics, definitions and hover for local `.luau`/`.lua` files in Claude Code; on macOS and Linux only after the download below) run the luau-lsp release bundled in `luau-lsp/`. The language server reads the project's `sourcemap.json`; without one, it reports `require`s of instances as unknown. On macOS and Linux `script typecheck` downloads it only when called with `install: true`, which agents send after the user agrees: the pinned release from github.com/JohnnyMorganz/luau-lsp, checked against pinned SHA-256s, into `~/.local/share/Roblox-MCP/luau-lsp`. It type-checks temporary copies of the scripts; it never runs them.
- `script run`, `playtest run`, `script write`/`edit`, `instance create`/`set` and `ui build` are checked before they reach Studio. A change to a security setting (`HttpEnabled`, `LoadStringEnabled`, `Sandboxed`, `Capabilities`), remote code (`require` by asset id, `loadstring`, `getfenv()[...]`) or a runtime asset load (`LoadAsset`, `GetObjects`) returns `needs_user_approval` until the user approves it: in a dialog when the MCP client supports elicitation (`ROBLOX_MCP_ELICIT=0` turns the dialog off), otherwise by the agent asking in chat and repeating the call with `approve`. HTTP requests, teleports to a hard-coded place id and a second `ProcessReceipt` owner only warn. It's a guard against accidents and injected instructions, not a sandbox: code can still reach these through routes a static check can't see.
- Only run it on a machine you trust, and only connect MCP clients you trust.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Tools return `"timeout"` | Call `studio status`. If `pluginConnected: false`, make sure Studio is open and Output shows `[Gaxia RBX Tools] Connected`. The **Gaxia RBX Tools** panel (click the island over the viewport) says why when it isn't. |
| `unknown command: …` or a hint that the plugin is older than the server | Reinstall the plugin (`/gaxia-rbx-tools:setup` or `.\sync-plugin.ps1`), then Plugins tab → right-click **GaxiaRbxTools** → **Reload**. |
| Output says `Http requests are not enabled` | Turn on **Allow HTTP Requests** (Quick start step 3). |
| MCP client shows the server failed to connect / timed out | Plugin: run `/gaxia-rbx-tools:setup` (it pre-installs dependencies), then reconnect in `/mcp`. Manual: make sure `npm install` ran in `server/`. If the repo is on a cloud-synced drive, move it to a local disk. |
| Plugin can't connect (401) after changing the token | Server and plugin tokens differ. Re-run `.\sync-plugin.ps1` and reload the plugin. |
| `design generate` says Codex wasn't found or isn't signed in | `npm install -g @openai/codex`, then `codex login` with your ChatGPT account. At its usage limit, the message says when it resets. With the Antigravity CLI installed and signed in (`agy login`), `agy` makes the picture when Codex can't. `design fetch` and `design sketch` need neither. |
| `design generate` says Flow refused | Flow answered "unusual activity" or a daily limit, so every session leaves it alone for a day and Codex or `agy` makes the pictures. To allow it sooner, delete `%LOCALAPPDATA%\Roblox-MCP\flow-refused.txt` yourself. |
| Imported meshes have no colors | Without Open Cloud keys, `asset import` brings geometry only. Add the keys, or color it with `mesh edit` (`paint`, `gradient`). |
| `mesh` parts show as boxes | The shown mesh lasts the Studio session. After reopening the place, run `mesh restore`. Playtests and live games need `mesh publish` (it uploads a Mesh asset). |

## Development

```powershell
cd server
npm test
```

CI also checks the Studio plugin. To run the same checks locally, install [Luau](https://github.com/luau-lang/luau/releases), [selene](https://github.com/Kampfkarren/selene/releases), and [luau-lsp](https://github.com/JohnnyMorganz/luau-lsp/releases) (the versions are pinned in `.github/workflows/ci.yml`):

```powershell
node plugin/build.mjs                           # builds plugin/GaxiaRbxTools.lua from plugin/src
luau-compile --null plugin/GaxiaRbxTools.lua   # compiles the plugin
node plugin/test/locals.mjs                     # live locals per function: Studio refuses more than 200
node plugin/test/run.mjs                        # unit tests for the pure helpers
cd plugin; selene generate-roblox-std; selene GaxiaRbxTools.lua; cd ..
node plugin/test/typecheck.mjs --defs <globalTypes.PluginSecurity.d.luau from luau-lsp>   # no new type diagnostics
node plugin/test/skill-examples.mjs --defs <same file>   # the Luau examples in skills/ compile and type-check; each kit (skills/<skill>/kit) as one project
```

The Blender add-on has a headless test that runs every handler inside Blender's Python module: `blender/test/addon_headless.py` (needs `pip install bpy`; not part of CI).

To try your working copy as a plugin without installing it:

```powershell
claude --plugin-dir C:\dev\gaxia-rbx-tools
claude plugin validate C:\dev\gaxia-rbx-tools
```

```
.claude-plugin/  plugin + marketplace manifests
.mcp.json        plugin MCP servers (started through launch.mjs)
launch.mjs       installs a server's npm dependencies on first start, then runs it
agents/          Claude Code subagents
skills/          Claude Code skills (orchestrator, studio-tools, discipline skills, mesh-modeling, procedural-models, asset-vetting, roblox-dev, mocking-up-game-ui, previewing-game-scenes, admin-panel, ui-handbook, ui-polish, game-thumbnails, roblox-vfx-compose, roblox-vfx-art, pixel-fx, luau-code-search, roblox-project-setup, setup, blender-modeling); third-party credits in THIRD_PARTY_NOTICES.md
server/          MCP server, broker, tool schemas (tools.mjs), action translator (lib/actions.mjs), design board, tests
plugin/          the Studio side: source in src/, built into GaxiaRbxTools.lua by build.mjs; selene config, Luau unit tests and type-check baseline
blender/         Blender MCP server + add-on
docs/            design notes and bug reports
```

Issues and pull requests are welcome.

## License

[MIT](LICENSE) © 2026 Gaxia (Gaxia-XP)
