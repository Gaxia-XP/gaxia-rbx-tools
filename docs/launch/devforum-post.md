# DevForum launch post — draft

- **Category:** Resources → Community Resources
- **Tags:** `ai`, `plugin`, `studio`, `open-source` (pick whatever the category allows)
- **Title:** Roblox MCP: let an AI agent build, playtest, and screenshot-check your game in Studio (open source)
- **Before posting:** upload `docs/media/demo.gif` (3.3 MB) where `[DEMO GIF]` is. `docs/media/demo.mp4` (1.6 MB) is the same clip in higher quality if you'd rather post a video. Delete this header block.
- **Re-recording:** open a new Baseplate in Studio (never a real project), start `.\docs\launch\record-demo.ps1 -Out demo.gif`, run the demo in Claude Code, and press `q` in the recording console when it finishes. Don't kill ffmpeg: it drops the last few seconds.

---

Hi everyone,

I've been building **Roblox MCP**, an open-source MCP server and Studio plugin that gives an AI coding agent (Claude Code, Cursor, VS Code, Gemini CLI, or any MCP client) 85 tools inside a live Studio session. It's MIT-licensed, and v6.2.0 just shipped.

[DEMO GIF]

*The agent builds a 5-stage obby, runs an R15 NPC through every stage in a playtest, finds a jump in stage 2 the NPC can't make, moves that pad, and re-tests until all 5 stages clear. Real Studio footage, sped up.*

## Why not just use Studio's built-in MCP server?

Studio now ships a [built-in MCP server](https://create.roblox.com/docs/studio/mcp) that covers the core loop: explore the data model, edit scripts, run Luau, playtest, and capture the viewport. If that's all you need, use it.

Roblox MCP is for when you want the agent to do more of the work itself and check its own results:

- **Spatial building.** `align_to`, `drop_to_ground`, `array_clone`, `get_bounds`, `raycast`, and `find_path` place parts from real bounding boxes instead of guessing from part centers.
- **Playtests that actually play.** `run_script_in_play_mode` runs server code inside a real playtest and returns its output, so the agent can send an NPC through your obby and see which jumps fail (that's the demo above). `simulate_input` sends real keyboard and mouse input. `profile_play_mode` reports FPS and memory.
- **Visual self-checks.** `capture_studio_window`, `screenshot_diff`, and camera snapshots let the agent look at what it built. It can also draw markers, highlights, and beams in the world to show you what it means.
- **Bulk script work.** `script_grep` searches every script in the place. `multi_edit` creates or updates many scripts in one call and one undo step. `luau_typecheck` checks code before it runs.
- **Several Studios at once.** A local broker pairs several AI sessions with several open Studio windows.
- **Blender to Roblox (optional).** A Blender bridge with 16 tools, plus `import_blender_model`.
- **Undo-safe.** Every write goes through `ChangeHistoryService`, so Ctrl+Z undoes anything the agent did.

## Install (Claude Code)

```
/plugin marketplace add Gaxia-XP/Roblox-MCP
/plugin install roblox-mcp@roblox-mcp
```

Restart Claude Code, then run `/roblox-mcp:setup`. It installs the server's dependencies and the Studio plugin, walks you through turning on **Allow HTTP Requests**, and checks the connection.

The plugin also installs six subagents (designer, builder, scripter, UI, tester, Blender builder) and an `orchestrator` skill that splits a game request between them.

**Other MCP clients** (Cursor, VS Code, Gemini CLI, Codex): see the [manual install](https://github.com/Gaxia-XP/Roblox-MCP#quick-start-manual-any-mcp-client). Cursor limits you to about 40 active tools, so set `ROBLOX_MCP_TOOLSETS=core` to get a 37-tool subset.

## Things to know before you try it

- **Windows only for now.** The screenshot and input tools use Win32, and setup is PowerShell. Other platforms are untested.
- **The Studio plugin is installed locally** by the setup script, not from the Creator Store, because it needs a per-machine auth token baked in.
- **It can run any Luau you let it run.** The server only listens on `127.0.0.1`, rejects other `Host` headers, and requires that per-machine token. Still, only connect MCP clients you trust.
- Claude Code is the tested path. The other clients follow their documented limits, but I haven't run all of them end to end yet. Reports are very welcome.

## Try these prompts

- "Build a simple 5-stage obby, then playtest it and fix anything the NPC can't clear."
- "Make a coin-collecting simulator with levels and a leaderboard."
- "Add a main menu with Play, Settings, and Shop buttons."

## Links

- GitHub: https://github.com/Gaxia-XP/Roblox-MCP
- Release notes (v6.2.0): https://github.com/Gaxia-XP/Roblox-MCP/releases/tag/v6.2.0
- License: MIT

I'd love to hear what you build with it, what breaks, and which tools you wish it had. Bug reports and PRs on GitHub are welcome too.

[poll type=regular results=always public=false chartType=bar]
* I'd use this
* I'm using Studio's built-in MCP instead
* I don't use AI in Studio
[/poll]
