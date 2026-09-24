# DevForum launch post — draft

- **Category:** Resources → Community Resources
- **Tags:** `ai`, `plugin`, `studio`, `open-source` (pick whatever the category allows)
- **Title:** Roblox MCP: let an AI agent build, playtest, and screenshot-check your game in Studio (open source)
- **Before posting:** upload `docs/media/demo.gif` (3.3 MB) where `[DEMO GIF]` is. `docs/media/demo.mp4` (1.6 MB) is the same clip in higher quality if you'd rather post a video. Delete this header block.
- **Release first:** publish the v7.0.0 release on GitHub before posting; the release-notes link below points to it.
- **Re-recording:** open a new Baseplate in Studio (never a real project), start `.\docs\launch\record-demo.ps1 -Out demo.gif`, run the demo in Claude Code, and press `q` in the recording console when it finishes. Don't kill ffmpeg: it drops the last few seconds.

---

Hi everyone,

I've been building **Roblox MCP**, an open-source MCP server and Studio plugin that gives an AI coding agent (Claude Code, Cursor, VS Code, Gemini CLI, or any MCP client) 15 tools inside a live Studio session, one for each kind of work: building, terrain, lighting, scripting, UI, animation, VFX, audio, assets, playtesting, and design. It's MIT-licensed, and v7.0.0 just shipped.

[DEMO GIF]

*The agent builds a 5-stage obby, runs an R15 NPC through every stage in a playtest, finds a jump in stage 2 the NPC can't make, moves that pad, and re-tests until all 5 stages clear. Real Studio footage, sped up.*

## Why not just use Studio's built-in MCP server?

Studio now ships a [built-in MCP server](https://create.roblox.com/docs/studio/mcp) that covers the core loop: explore the data model, edit scripts, run Luau, playtest, and capture the viewport. If that's all you need, use it.

Roblox MCP is for when you want the agent to do more of the work itself and check its own results:

- **Design first.** Before it builds a UI, a model, or a map, the agent finds references on the web, generates a concept image, or sketches a wireframe or pixel-art plan (`design`), and you pick one.
- **Spatial building.** `build align`, `drop`, and `pivot` place parts from real bounding boxes instead of guessing from part centers. `build voxels` turns a character grid into pixel or voxel art, `build scatter` dresses a map, and `terrain generate` makes rolling landscapes.
- **Playtests that actually play.** `playtest run` runs server code inside a real playtest and returns its output, so the agent can send an NPC through your obby and see which jumps fail (that's the demo above). `playtest input` sends real keyboard and mouse input, and `playtest profile` reports FPS and memory.
- **Visual self-checks.** `view screenshot`, `view diff`, and camera presets let the agent look at what it built. It can also put highlights and labeled markers in the world to show you what it means, and they're never saved with the place.
- **UI that holds up.** `ui build` makes a whole screen from a short spec with theme tokens, and `ui lint` flags text that overflows, low contrast, touch targets that are too small, and elements off screen.
- **Animation and effects.** R15, R6, or custom rigs, keyframes with easing and markers, and an Edit-mode preview. The agent can also add tuned VFX presets and sounds whose ids it checked first.
- **Bulk script work.** `explore grep` searches every script in the place. `script write` creates or updates many scripts in one call and one undo step, and syntax-checks each one before writing.
- **Several Studios at once.** A local broker pairs several AI sessions with several open Studio windows.
- **Blender to Roblox (optional).** A 7-tool Blender bridge models low-poly, voxel, and rigged assets, renders previews, checks them against Roblox's limits, and imports them into Studio.
- **Undo-safe.** Every write goes through `ChangeHistoryService`, so Ctrl+Z undoes anything the agent did.

## Install (Claude Code)

```
/plugin marketplace add Gaxia-XP/Roblox-MCP
/plugin install roblox-mcp@roblox-mcp
```

Restart Claude Code, then run `/roblox-mcp:setup`. It installs the server's dependencies and the Studio plugin, walks you through turning on **Allow HTTP Requests**, and checks the connection.

The plugin also installs eight subagents (designer, builder, scripter, UI, animator, FX, tester, Blender builder) and an `orchestrator` skill that settles the design with you, then splits the work between them.

**Other MCP clients** (Cursor, VS Code, Gemini CLI, Codex): see the [manual install](https://github.com/Gaxia-XP/Roblox-MCP#quick-start-manual-any-mcp-client). Cursor limits you to about 40 active tools; all 22 (15 Studio, 7 Blender) fit, and `ROBLOX_MCP_TOOLSETS` can narrow them further.

## Things to know before you try it

- **Windows only for now.** The screenshot and input tools use Win32, and setup is PowerShell. Other platforms are untested.
- **The Studio plugin is installed locally** by the setup script, not from the Creator Store, because it needs a per-machine auth token baked in.
- **It can run any Luau you let it run.** The server only listens on `127.0.0.1`, rejects other `Host` headers, and requires that per-machine token. Still, only connect MCP clients you trust.
- **Concept images are optional.** Web references and sketches work out of the box. Generated concepts need an OpenAI or Gemini API key.
- Claude Code is the tested path. The other clients follow their documented limits, but I haven't run all of them end to end yet. Reports are very welcome.

## Try these prompts

- "Build a simple 5-stage obby, then playtest it and fix anything the NPC can't clear."
- "Make a coin-collecting simulator with levels and a leaderboard."
- "Add a main menu with Play, Settings, and Shop buttons."

## Links

- GitHub: https://github.com/Gaxia-XP/Roblox-MCP
- Release notes (v7.0.0): https://github.com/Gaxia-XP/Roblox-MCP/releases/tag/v7.0.0
- License: MIT

I'd love to hear what you build with it, what breaks, and which tools you wish it had. Bug reports and PRs on GitHub are welcome too.

[poll type=regular results=always public=false chartType=bar]
* I'd use this
* I'm using Studio's built-in MCP instead
* I don't use AI in Studio
[/poll]
