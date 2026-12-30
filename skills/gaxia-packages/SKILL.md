---
name: gaxia-packages
description: Gaxia Packages, the Luau framework every game built with gaxia-rbx-tools uses — installing it into the place with `script install_gaxia`, the require lines, the rules for game code that uses it, and the playbooks and API reference of the exact version gaxia-rbx-tools bundles (save data, currencies, shops, Robux, quests, UI, zones, NPC dialog, admin, anti-cheat, effects, signals, cleanup, pooling). Use before writing any game code; the scripter, UI, animator, and FX agents preload it.
user-invocable: false
---

# Gaxia packages

Every game built with gaxia-rbx-tools uses Gaxia Packages as its library. gaxia-rbx-tools bundles one version of it (`server/assets/gaxia/manifest.json`); this skill's `AGENTS.md` and `playbooks/` are that version's own guide, copied as is.

## 1. Make sure the place has it

Before the first script of a task:

1. `script install_gaxia`. It checks the place first and changes nothing when the bundled version is already there (`status: "up_to_date"`), so call it freely.
2. `installed`: it put `ReplicatedStorage.__GaxPkgs`, `ServerStorage.__GaxPkgs_Server`, `ServerScriptService.Gaxia_ServerBootstrap` and `StarterPlayer.StarterPlayerScripts.Gaxia_ClientBootstrap` in one undo step. Say so in your report.
3. `GAXIA_PRESENT`: the place has another Gaxia (an older bundle, or one the Companion plugin or Rojo put there). Use the one that is there and report the two versions; replace it (`force: true`) only when the user says so, since edits inside the Gaxia folders are lost.
4. `GAXIA_PRESENT` with `legacy`: the place has Gaxia under its old names, `Gaxia_Packages` and `Gaxia_Packages_Server`, and its game scripts require those. Keep using them as they are unless the user agrees to migrate: then `force: true` removes the old roots and installs the new ones, and you change every require of `Gaxia_Packages` / `Gaxia_Packages_Server` to `__GaxPkgs` / `__GaxPkgs_Server` (`explore grep` finds them).

**An older copy has fewer functions than this guide.** `AGENTS.md` and `playbooks/` describe the bundled version. After `GAXIA_PRESENT`, look the name up in the place before you write code with it: `explore grep` for the function (`function EffectsController.ShowWord`) under `ReplicatedStorage.__GaxPkgs`, or `explore find` for the module. `Gaxia.IsInstalled("Effects")` is true in an old copy too, so it doesn't tell. When the name isn't there, tell the user that the bundled version has it, and write it by hand unless they agree to replace theirs. These came with bundle `1.0.0+2c57923` (2026-12-28):

| Name | In an older copy |
|---|---|
| `GaxiaServer.Hitbox`, `Gaxia.Hitbox` | both are nil and `GaxiaServer.IsInstalled("Hitbox")` is false: the copy is too old, and picking packages won't add it |
| `Gaxia.Dash` | the module `DashController` is missing; by hand: `scripting/references/dash.md` |
| `Gaxia.Effects.ShowWord`, `Gaxia.Effects.ShowLanding` | the call errors (nil) |
| `Gaxia.Spring.Bouncy` | the call errors (nil); `Spring.new` is there but never overshoots |
| the third argument of `Gaxia.Sound.PlayMusic` (volume and speed of one track) | ignored **without an error**: the track plays at volume 1 and speed 1 |

AntiCheat starts in observe mode (it reports, never kicks) until the game turns enforcement on; see `playbooks/game/anticheat-and-bans.md`.

## 2. Write the code

Read `AGENTS.md` (this skill's base directory) before the first script: its rules apply to every script that uses Gaxia, and its table maps each task to a playbook. In short:

- Require lines, exactly: `const Gaxia = require(game:GetService("ReplicatedStorage").__GaxPkgs)` on any side and `const GaxiaServer = require(game:GetService("ServerStorage").__GaxPkgs_Server)` on the server (or the same through a `const ReplicatedStorage = game:GetService("ReplicatedStorage")` alias declared above). Never `.init`, never `:: any`.
- Use only names listed in `playbooks/api/INDEX.md` (types and defaults on `playbooks/api/<Package>.md`); a name that isn't there does not exist.
- Game code goes outside `__GaxPkgs` and `__GaxPkgs_Server`; settings go where `playbooks/game/config-and-flags.md` says.
- Player data through `GaxiaServer.Data`, Robux through `Monetization`, teleports through `GaxiaServer.Player.Teleport`, per-player cleanup in a `Trove`.

Two notes on the copied guide:

- It shows code in ```` ```lua ```` blocks with `local`. In the user's game, also follow the code rules in `scripting` §3 (`--!strict`, `const`, typed, documented).
- `playbooks/start/01-install-packages.md` installs Gaxia with the Companion plugin or Rojo. With gaxia-rbx-tools, `script install_gaxia` does it; the playbook's package choices (`Features`, `GaxiaFeatures`) still apply.

## 3. Updating the bundle (repo maintainers)

`node tools/gaxia-payload/build.mjs <gaxia-packages checkout>` from a clean checkout with `wally install` done rebuilds `server/assets/gaxia/` and this skill's `AGENTS.md` and `playbooks/`. Commit them together; places installed from the old bundle report `GAXIA_PRESENT` until the user agrees to replace them.
