# Studio plugin: edit in parts, ship one file

Status: proposed 2026-12-24, waiting for the owner's OK. Part 2 of 2; part 1 is
[the folder structure](2026-12-24-repo-structure-design.md).

## Why

`plugin/GaxiaRbxTools.lua` is 35,222 lines. About 6,100 of them are generated copies of `plugin/pathfinder/`
and `plugin/follower/`; the other 29,000 are edited by hand in one file. Two sessions that touch the
plugin always touch the same file, and finding a section means searching for its banner.

Studio needs one file, so the parts have to be joined again before they ship.

## The design

```
plugin/
  GaxiaRbxTools.lua   built; still committed, installed, and tested
  build.mjs           joins the parts; --check fails when the built file is stale
  src/                the hand-written code, cut at the banners that are there today
    core.lua          services, identity, paths, value coercion, undo, shared helpers   ~1,900 lines
    explore.lua  pathfinder.lua  instance.lua  checkpoints.lua  build.lua  terrain.lua
    environment.lua  script.lua  gaxia.lua  sync.lua  ui.lua  uikit.lua  animation.lua
    vfx.lua  audio.lua  asset.lua  mesh-kit.lua  mesh-tools.lua  view.lua  virtual-input.lua
    playtest.lua  run-in-play.lua  panel.lua
```

- **The build only joins text.** `build.mjs` holds the order as a list. The parts share one scope, as they
  do now, so no code changes and no function moves.
- **The first commit proves itself:** the built file is byte for byte the file from before. A second commit
  adds a "built from plugin/src; do not edit" line at the top.
- **The built file stays in git.** Users copy it from the repo, and the plugin syncs from GitHub without a
  build step. The checks and tests that read it (`luau-compile`, `selene`, `locals.mjs`, `run.mjs`,
  `typecheck.mjs`, the server's contract tests, `sync-plugin.ps1`) keep reading the same path.
- **`build.mjs` also embeds the pathfinder and follower,** the job of `embed.mjs` today, so there is one
  command to run and one `--check` in CI.
- **Errors point at the part.** Studio and the checks report lines of the built file;
  `node plugin/build.mjs --where 23405` prints the part and its line.

## Limits

- A part is not a script of its own: it uses locals from the parts before it, and `mesh-kit.lua` opens a
  `do` block that `mesh-tools.lua` closes. An editor marks those as errors. The checks run on the built file.
- The largest parts are still long: mesh-tools about 4,100 lines, ui 3,700, mesh-kit 3,200, build 2,800.
- The 200-local limit does not move. The chunk is at 196 today, so a new top-level local is still scarce.
- Someone who edits the built file by hand loses the edit at the next build. `--check` in CI catches it.

## Approaches

- **Join text (recommended).** Nothing changes at run time, and the byte comparison proves it.
- **Real modules,** each a ModuleScript the plugin creates from an embedded string, as pathfinder does now.
  Each part gets its own 200 locals and stands alone. Every shared local has to become an explicit import
  across 29,000 lines, so it is a rewrite with real risk. The parts from the first approach are a good
  starting point for doing it later, one section at a time.
- **Build with Rojo or darklua into an `.rbxmx`.** The install path, the token baking in
  `sync-plugin.ps1`, and every test that reads the Lua file would have to change.

## Done when

- The built file after the first commit has the same SHA-256 as before it.
- `build.mjs --check` passes in CI, and fails on a hand edit of the built file and on a stale part.
- The CI `plugin` job and the server tests pass unchanged.
- The plugin loads in Studio and `studio status` answers.
