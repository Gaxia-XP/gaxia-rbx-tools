---
name: roblox-project-setup
description: "Use when starting agent work on a Roblox game, or when luau-code-search reports missing pieces. Installs Rojo + git + codegraph, turns the game into a Rojo project and syncs it into Studio with gaxia-rbx-tools script sync (no rojo serve)."
---

<!-- Copied from github.com/Gaxia-XP/luau-code-search at f0bc741 by tools/update-luau-code-search.mjs. Edit it there. -->

# Roblox project setup

Gets a Roblox game ready for an agent to work on: every tool installed, the scripts on disk as a Rojo project under git, indexed by codegraph and luau-code-search, and synced into Studio by the agent (no `rojo serve`). Run it once per machine (tools) and once per game (project); after that, use "Every work session" at the end.

`<lcs>` below is the `luau-code-search` folder next to this skill's folder. Use its full path.

Ask before you install anything or create files in the user's project. Say what is missing and why in a few lines, then do it all in one pass.

## 1. Ask two things

- **New game or existing game?** An existing game is one whose scripts currently live only in Studio (or in a `.rbxl` file).
- **Which folder** should hold the project? (For an existing Rojo project: where is it?)

If the folder already has a `*.project.json`, skip to step 4.

## 2. Tools (once per machine)

Check each one, install only what is missing:

| Tool | Check | Install |
|---|---|---|
| Node.js 18+ | `node --version` | https://nodejs.org (LTS). Stop and ask the user to install it. |
| git | `git --version` | https://git-scm.com |
| Rokit | `rokit --version` | https://github.com/rojo-rbx/rokit (installer on the releases page) |
| Rojo 7.7+ | `rojo --version` | `rokit add rojo-rbx/rojo --global` (if it asks, `rokit trust rojo-rbx/rojo` first) |
| gaxia-rbx-tools (syncs the files into Studio) | the `script` tool is available and `studio list` shows Studio | its `gaxia-rbx-tools:setup` skill. No Rojo Studio plugin is needed (section 6); if one is installed from an older setup, it can be removed. |
| codegraph | `codegraph --version` | `npm install -g @colbymchenry/codegraph` |
| luau-code-search | `node <lcs>/scripts/code-search.mjs check` | comes with this plugin; it needs a `gx-` key from the user: `node <lcs>/scripts/code-search.mjs config <key>` |

Rojo pitfalls:
- `rojo --version` prints an **Aftman error** when an old Aftman shim is earlier in PATH than Rokit's. Fix it by putting `~/.rokit/bin` before `~/.aftman/bin` in the user's PATH (Windows: user environment variables), or by deleting `~/.aftman/bin/rojo(.exe)`. Ask first.
- Older than 7.7: `rokit update rojo`. 7.7 is needed for `rojo syncback`.

## 3. Make it a Rojo project

### New game
```bash
rojo init <folder>
```
This creates `default.project.json`, `src/{server,client,shared}`, a `.gitignore`, and runs `git init`.

### Existing game
`rojo init`'s default project does not match a real place, so syncback fails with it. Use the template:

1. Create `<folder>`, copy `<lcs>/templates/existing-place.project.json` to `<folder>/default.project.json`, and create the folders it maps (empty): `src/ReplicatedFirst`, `src/ReplicatedStorage`, `src/ServerScriptService`, `src/ServerStorage`, `src/StarterGui`, `src/StarterPlayer/StarterPlayerScripts`, `src/StarterPlayer/StarterCharacterScripts`.
2. Ask the user to open the game in Studio and save a copy as `<folder>/place.rbxl`: **File > Download a Copy** for a published game (the usual case; there is no Save to File for cloud places), or **File > Save to File As** for a place that is already a local file. Give the exact folder path to save into. This file is also the backup if anything goes wrong.
3. Preview: `rojo syncback . --input place.rbxl --dry-run --list` (in `<folder>`). If it says a child "is present only in a project file", remove that service from `default.project.json` and its folder, and preview again.
4. Scripts inside Workspace (in parts or models): if the game has them, add `"Workspace": {"$path": "src/Workspace"}` to the tree, create the folder, and preview again.
5. Write the files: `rojo syncback . --input place.rbxl -y`. Look at `src/` and tell the user how many scripts came out.

## 4. git

In `<folder>`, if `git rev-parse --show-toplevel` fails, run `git init`. Make sure `.gitignore` contains:

```
*.rbxl
*.rbxlx
*.rbxl.lock
*.rbxlx.lock
sourcemap.json
.codegraph/
```

Then `git add -A` and `git commit -m "Rojo project setup"`.

## 5. Index

```bash
codegraph init -i <folder>
node <lcs>/scripts/code-search.mjs check <folder>
node <lcs>/scripts/code-search.mjs index <folder>
```

`check` must print `ok` for both lines. Run `index` in the background or with a long timeout: the first run embeds every script (about 400 chunks a minute).

## 6. Sync with Studio

Nobody runs `rojo serve` and no Rojo Studio plugin is needed: the agent puts the files into Studio itself with the gaxia-rbx-tools `script` tool, right before it tests. It needs only the `rojo` CLI (section 2) and the gaxia-rbx-tools plugin connected to Studio. Load the `gaxia-rbx-tools:studio-tools` skill first: its section 9 ("Projects kept in files") has every rule.

1. Ask the user to open the place in Studio:
   - New game: any new place, or one built from the files: `rojo build -o game.rbxl`, then open `game.rbxl`.
   - Existing game: the original game, the same one saved as `place.rbxl`.
2. If several Studio windows are open, attach to this game's: `studio list`, then `studio attach studio=<id>`.
3. Preview: `script sync project=<folder, absolute> dry_run=true`. The first sync of a place records its model files as they are (`baseline`) and only compares scripts. For an existing game whose files came from `rojo syncback` of this same place, it should change little; if it wants to `delete` or `replace` things, show the user the list before going on.
4. Sync: `script sync project=<folder>`. One undo step. The result lists `set`, `create`, `replace`, `models`, `delete`, `failed` and `skipped`.
5. Verify: create a small module in a synced folder, e.g. `src/shared/SyncCheck.luau` containing `return 1` (path depends on the project file), sync, and read it back (`script read`). Delete the file, sync again, and confirm the instance is gone.
6. When done testing: `script sync_release project=<folder>`, so another checkout of the same game can sync.

A project that maps only some children of a service (a node without `$path`, or `$ignoreUnknownInstances`) keeps whatever Studio has there; only folders that come from a directory (`$path`) lose scripts no file describes.

## 7. Report and the rules from now on

Tell the user, briefly: what was installed, the project folder, and that it is synced. Then these rules, which matter for every later session:

- **Edit scripts in the files, not in Studio.** The sync goes from files into Studio, never back. A script edited in Studio is not saved to the file, and the next sync puts the file back over it.
- Studio doesn't follow file saves: sync again after each edit you want to test.
- Building, terrain and UI layout can still be done in Studio. Anything inside a folder that comes from `src/` belongs to the files; if the user builds something there in Studio, pull it into the files with a fresh `place.rbxl` and `rojo syncback` before the next sync.
- One checkout holds the place at a time: another checkout's sync gets `SYNC_HELD` until the holder runs `script sync_release` or 30 minutes pass. Before the user publishes, `script sync_status project=<folder>` must say `publish_ready`.
- Commit with git before and after each change.

## Every work session

1. In the project folder: `git status` (start clean or know what is pending).
2. Attach to the game's Studio, then `script sync project=<folder>` before testing, and again after each edit you test. `script sync_release` when done.
3. `codegraph sync <folder>`. luau-code-search refreshes its own index on each search.
4. Work: luau-code-search to find code, `codegraph impact` before editing, git commits.
