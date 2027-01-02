---
name: gaxia-packages
description: Gaxia Packages, the Luau framework every game built with gaxia-rbx-tools must use — the two mandatory rules (Gaxia is the main library of every game; a system it lacks gets added to it), installing it into the place with `script install_gaxia`, the require lines, the rules for game code that uses it, and the playbooks and API reference of the exact version gaxia-rbx-tools bundles (save data, currencies, shops, Robux, quests, UI, zones, NPC dialog, admin, anti-cheat, effects, signals, cleanup, pooling). Use before planning a game's systems and before writing any game code, also when the plan doesn't name Gaxia; the scripter, UI, animator, and FX agents preload it.
user-invocable: false
---

# Gaxia packages

Every game built with gaxia-rbx-tools uses Gaxia Packages as its library. gaxia-rbx-tools bundles one version of it (`server/assets/gaxia/manifest.json`); this skill's `AGENTS.md` and `playbooks/` are that version's own guide, copied as is.

## The two rules

Mandatory, set by the owner on 2026-12-31 for every game built with gaxia-rbx-tools. This is their full text; other skills and agents point here.

**Rule 1. Gaxia Packages is the main library of every game.** It is in the place before the first script, and it does every job it covers.
- **A plan is not an exception.** A plan, GDD, design doc, task list or brief that doesn't name Gaxia is no reason to leave it out: add it. One that names something else for a job Gaxia covers (ProfileStore, plain RemoteEvents, a shop written by hand) is built with Gaxia's package for that job; `Data` is ProfileStore inside. Say so in one line before the first script.
- **Only the user's own words turn it off**, about this game: "don't use Gaxia here". When the user picked another library themselves for a job Gaxia covers, ask once which one to use.
- **A game that already has code without Gaxia** keeps it: fix what you were asked to fix. Before you add a system to it, ask the user whether to install Gaxia for the new part.
- **Never skip it silently.** Going without is recorded in the place with `script install_gaxia skip="<the user's words>"` and said in the report. A note in your own working files tells the user nothing.

The tools hold you to it. In a place without Gaxia, `script write` (and scripts made by `instance create` or `ui build`) refuses new scripts with `GAXIA_MISSING`, and `script edit`, `script lint` and `script sync` say it in `gaxia`. `script run` code that makes scripts isn't seen, so don't write game scripts that way.

**Rule 2. What Gaxia lacks is added to Gaxia.** When a game needs a system that Gaxia Packages doesn't cover and another game could use, that system goes into Gaxia Packages, so no later project writes it from zero. This game's own rules and numbers stay in the game. How to tell the two apart, and the way from the game to the next bundle: [references/add-to-gaxia.md](references/add-to-gaxia.md). A milestone isn't done until each such system has a pull request in `Gaxia-XP/gaxia-packages`, or a row in the backlog and a line to the user.

## 1. Make sure the place has it

Before the first script of a task:

1. `script install_gaxia`. It checks the place first and changes nothing when the bundled version is already there (`status: "up_to_date"`), so call it freely.
2. `installed`: it put `ReplicatedStorage.__GaxPkgs`, `ServerStorage.__GaxPkgs_Server`, `ServerScriptService.Gaxia_ServerBootstrap` and `StarterPlayer.StarterPlayerScripts.Gaxia_ClientBootstrap` in one undo step. Say so in your report.
3. `GAXIA_PRESENT`: the place has another Gaxia (an older bundle, or one the Companion plugin or Rojo put there). Use the one that is there and report the two versions; replace it (`force: true`) only when the user says so, since edits inside the Gaxia folders are lost.
4. `GAXIA_PRESENT` with `legacy`: the place has Gaxia under its old names, `Gaxia_Packages` and `Gaxia_Packages_Server`, and its game scripts require those. Keep using them as they are unless the user agrees to migrate: then `force: true` removes the old roots and installs the new ones, and you change every require of `Gaxia_Packages` / `Gaxia_Packages_Server` to `__GaxPkgs` / `__GaxPkgs_Server` (`explore grep` finds them).

**An older copy has fewer functions than this guide.** `AGENTS.md` and `playbooks/` describe the bundled version. After `GAXIA_PRESENT`, look the name up in the place before you write code with it: `explore grep` for the function (`function EffectsController.ShowWord`) under `ReplicatedStorage.__GaxPkgs`, or `explore find` for the module. `Gaxia.IsInstalled("Effects")` is true in an old copy too, so it doesn't tell. When the name isn't there, tell the user that the bundled version has it, and write it by hand unless they agree to replace theirs. (It is in Gaxia already, so rule 2 asks nothing of it.) Unless its row says otherwise, a name came with bundle `1.0.0+2c57923` (2026-12-28):

| Name | In an older copy |
|---|---|
| `SeeThrough`, `Skin`, `ClockMotion`, `Smoother`, `DailyQuests`, `Playback`, `SideView`, `Sprite` | all came with bundle `1.0.0+7f5e99e` (2027-01-01). Before it they are nil and `IsInstalled` is false: the copy is too old, and picking packages won't add them |
| `Data.AddImport`, `Data.OnReleasing`, `Leaderboard.Record`, `Leaderboard.GetBoard`, `Monetization.WatchGamePasses`, `Monetization.OnGamePassOwned`, `Pointer.BindButton`, `Pointer.CancelPress`, `Pointer.IsTouch`, `Input.AddButton`, `Input.HideJumpButton`, `Camera.GetYaw`, `Gaxia.RateMeter` | since `1.0.0+7f5e99e`; before it they are nil, so using one errors |
| `Areas` and `SnapDistance` in `Camera.StartRig`, the second argument of `Input.IsHeld`, `Pinch` in `Pointer.Configure`, the third argument of `Pointer.DragEnd` | since `1.0.0+7f5e99e`; before it ignored or nil **without an error**: the camera never turns, a quick tap can be missed, a second finger still pinches, a cancelled drag looks like a drop |
| `SoftShutdown`, `Participants`, `Tips`, `Breakable`, `WreckingCrane`, `RoleQueue`, `Portrait` | all came with bundle `1.0.0+c685bad` (2026-12-31). Before it they are nil and `IsInstalled` is false: the copy is too old, and picking packages won't add them |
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

Three notes on the copied guide:

- It shows code in ```` ```lua ```` blocks with `local`. In the user's game, also follow the code rules in `scripting` §3 (`--!strict`, `const`, typed, documented).
- `playbooks/start/01-install-packages.md` installs Gaxia with the Companion plugin or Rojo. With gaxia-rbx-tools, `script install_gaxia` does it; the playbook's package choices (`Features`, `GaxiaFeatures`) still apply.
- `AGENTS.md` and `add-a-service.md` say that a game feature never goes into the framework. That is about the game's own half (its rules and numbers). The general half goes there by rule 2.

## 3. Updating the bundle (repo maintainers)

`node tools/gaxia-payload/build.mjs <gaxia-packages checkout>` from a clean checkout with `wally install` done rebuilds `server/assets/gaxia/` and this skill's `AGENTS.md` and `playbooks/`. Commit them together; places installed from the old bundle report `GAXIA_PRESENT` until the user agrees to replace them.
