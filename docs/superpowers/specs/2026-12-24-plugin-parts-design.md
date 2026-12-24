# Studio plugin: edit in parts, ship one file

Status: proposed 2026-12-24, waiting for the owner's OK. Part 2 of 2; part 1 is
[the folder structure](2026-12-24-repo-structure-design.md).

## Why

`plugin/GaxiaRbxTools.lua` is 35,222 lines. About 6,100 are generated copies of `plugin/pathfinder/` and
`plugin/follower/`; the other 29,000 are written by hand in one file. Finding code means searching for a
banner, and an agent or editor that opens the file gets all of it.

Studio needs one file, so the parts are joined again before they ship.

## The design

```
plugin/
  GaxiaRbxTools.lua   built; still committed, installed, and tested
  build.mjs           joins the parts and embeds pathfinder/ and follower/
  src/                the hand-written code, cut at banners that are there today
```

Parts, in the order they are joined:

| Part | Lines, about |
|---|---|
| `core` (services, identity, paths, values, undo, shared helpers) | 1,900 |
| `explore`, `pathfinder`, `instance`, `checkpoints`, `build` | 660, 400, 340, 1,480, 2,810 |
| `terrain`, `environment`, `script`, `gaxia`, `sync` | 210, 230, 1,010, 180, 1,660 |
| `ui`, `uikit`, `animation`, `vfx`, `audio`, `asset` | 3,690, 660, 810, 430, 220, 930 |
| `mesh-kit`, `mesh-tools` | 3,170, 4,110 |
| `view`, `virtual-input`, `client-relay`, `playtest`, `play-control`, `run-in-play` | 430, 320, 80, 350, 80, 960 |
| `connection` (command and control loops, results) | 360 |
| `panel` (the island, then `startPolling` and the start-up code) | 1,610 |

- **The build only joins text.** `build.mjs` holds the order as a list. The parts share one scope, as the
  code does now, so nothing is rewritten and nothing moves.
- **The built file stays in git.** Users copy it from the repo, and the Claude plugin syncs from GitHub with
  no build step. Everything that reads it keeps its path.
- **`build.mjs` replaces `plugin/pathfinder/embed.mjs`.** `src/pathfinder.lua` holds one placeholder line for
  each embedded block. The ASCII check and the exact-`require` check move over with it.
- **Line endings:** compare as LF, and write in the style the built file already has, as `embed.mjs` does.
  Several checkouts of this repo have the plugin as CRLF.
- **`node plugin/build.mjs --where 23405`** prints the part and line behind a line of the built file, for
  errors from Studio and the checks.

### Nobody ships or tests an old build

- `sync-plugin.ps1` and `server/bench/install-dev-plugin.ps1` run the build first.
- A server test fails when the built file is stale, so `npm test` catches it before CI does. In CI,
  `build.mjs --check` replaces the `embed.mjs --check` step.
- The built file starts with "Built from plugin/src by plugin/build.mjs; do not edit".
- A release bumps `PLUGIN_VERSION` in `src/core.lua` and builds. The version test names that file.
- `CLAUDE.md`, the README, and the scripts' messages say to edit `plugin/src`.

### Commits

1. Add the parts and `build.mjs`. The built file is the same, byte for byte as LF, including the old marker
   lines that name `embed.mjs`.
2. Add the "do not edit" line, rename the markers, remove `embed.mjs`, and change the scripts, CI, and docs.

## Limits

- A part is not a script of its own. It uses locals from parts before it, and two `do` blocks run across
  parts: `script` opens one that `sync` closes, with `gaxia` inside; `mesh-kit` opens one that `mesh-tools`
  closes. An editor marks those as errors. The checks run on the built file.
- Merges: two branches that change the same section now conflict in the part and in the built file. Resolve the
  part, then build; never resolve the built file by hand.
- A branch that already changed the built file has to carry its change over to the part.
  On 2026-12-24 that is one branch on GitHub, `feat/agent-guardrails` (183 added lines).
- The largest parts are still long, `mesh-tools` and `ui` above all.
- The 200-local limit does not move. The peak is 196 today.

## Approaches

- **Join text (recommended).** Nothing changes at run time, and the byte comparison proves it.
- **Real modules,** each a ModuleScript made from an embedded string, as pathfinder is now. Each part gets its
  own 200 locals and stands alone, but every shared local becomes an explicit import across 29,000 lines. That is
  a rewrite with real risk. The parts from the first approach make it possible later, one section at a time.
- **Rojo or darklua into an `.rbxmx`.** The install path, the token baking in `sync-plugin.ps1`, and every test
  that reads the Lua file would have to change.

## Done when

- After commit 1 the built file, as LF, has the SHA-256 it had before.
- `build.mjs --check` passes, and fails on a hand edit of the built file and on a changed part.
- The CI `plugin` job's checks and the server tests pass.
- The plugin loads in Studio and `studio status` answers. That reloads the plugin in every open Studio window, so
  it waits for a time the owner picks.
