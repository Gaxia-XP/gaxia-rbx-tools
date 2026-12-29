# Docs

How to install and use the tools is in the repo's [README](../README.md) ([Thai](../README.th.md)) and
[SETUP](../SETUP.md). How to work on the repo is in [CLAUDE.md](../CLAUDE.md). This folder holds the rest.

| Folder or file | What is in it |
|---|---|
| `superpowers/specs/` | One design per feature, `YYYY-MM-DD-<topic>-design.md`: what was decided and why |
| `superpowers/plans/` | The build steps that came from a design |
| `superpowers/notes/` | Measurements: pathfinding facts, `pathfinding-bench/` results, `pathfinding-probes/` scripts |
| `launch/` | The DevForum post and the script that recorded the demo |
| `media/` | The README's demo clips |
| `ui-concepts/` | UI mockups the owner picked from, one folder per kit, with what was picked |
| `BUGREPORT-multistudio-concurrent-routing.md` | How two Studio windows came to share one queue (fixed 2026-09-05) |

Designs, plans, and bug reports are records of their date. Paths in them can be older than the code:
`server/lib` and `server/test` were grouped into folders on 2026-12-24.

## Designs by area

- **Broker and sessions:** [multi-session broker](superpowers/specs/2026-06-24-roblox-mcp-multisession-broker-design.md),
  [session picker](superpowers/specs/2026-06-26-roblox-mcp-plugin-session-picker-design.md),
  [Shared Studio](superpowers/specs/2026-11-09-shared-studio-design.md)
- **Cloud and companion:** [companion](superpowers/specs/2026-12-20-companion-design.md),
  [shell access](superpowers/specs/2026-12-22-companion-shell-design.md),
  [Studio windows and place files](superpowers/specs/2026-12-28-cloud-studio-windows-design.md),
  [files and the agent board](superpowers/specs/2026-12-29-cloud-files-design.md)
- **Studio plugin:** [floating island](superpowers/specs/2026-12-20-studio-island-design.md),
  [script sync](superpowers/specs/2026-12-10-sync-studio-safe-design.md)
- **Pathfinding:** [overview](superpowers/specs/2026-11-09-super-pathfinding-design.md),
  [follower](superpowers/specs/2026-11-14-super-pathfinding-m2-follower-design.md),
  [M3](superpowers/specs/2026-11-27-super-pathfinding-m3-design.md),
  [platforms](superpowers/specs/2026-11-27-super-pathfinding-m4-platforms-design.md),
  [prompts](superpowers/specs/2026-11-27-super-pathfinding-m5-prompts-design.md)
- **UI:** [HTML mockup to ScreenGui](superpowers/specs/2026-12-26-ui-convert-design.md)
- **Blender:** [bridge](superpowers/specs/2026-06-22-blender-mcp-bridge-design.md)
- **Pixel FX:** [toolkit](superpowers/specs/2026-12-08-pixel-fx-toolkit-design.md)
- **The repo:** [rename](superpowers/specs/2026-12-08-gaxia-rbx-tools-rename-design.md),
  [folder structure](superpowers/specs/2026-12-24-repo-structure-design.md),
  [plugin in parts](superpowers/specs/2026-12-24-plugin-parts-design.md)
