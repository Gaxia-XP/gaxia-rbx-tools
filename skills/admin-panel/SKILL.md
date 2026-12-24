---
name: admin-panel
description: "Game-neutral staff / admin panel kit for any Roblox game: roles and permissions, 30 commands (kick, ban, warn, freeze, teleport, announce, countdown, poll, give currency, events...), a card-grid panel plus three other switchable layouts, an on-screen poll, announcement bands and event cards, no uploaded assets needed. Installed with one call (script install kit admin-panel) and customized through one Settings file, a data Adapter and a CustomCommands folder. Use when a game needs an admin panel, moderation tools, staff commands, a dev/test console, an event host panel, or when changing an installed AdminPanel. Thai triggers: admin panel, แผงแอดมิน, ระบบแอดมิน, คำสั่งแอดมิน, แบนผู้เล่น, เตะผู้เล่น, ประกาศทั้งเซิร์ฟ, ให้เงินผู้เล่น, ยศแอดมิน, เครื่องมือผู้ดูแล."
user-invocable: true
---

# Admin panel

A kit, not a game: the same folder serves an obby, a simulator, a round game or a roleplay world.
It runs as installed; a game makes it its own by editing three places, never the core.

## Install

```
script install kit="admin-panel"
```

This puts `ServerScriptService.AdminPanel` in the place (30 scripts). An existing copy is refused:
ask the user before `force: true` (it overwrites the kit's own scripts; scripts they added stay).
Then press Play: the place creator, and anyone in a Studio test, is Owner. Click the square on the
right edge of the screen or press F2.

Keep one copy per place, and don't rename the folder's children: the scripts find each other by path.
`ReplicatedStorage.AdminPanel` is the kit's: when the place already has something by that name, the
panel doesn't start and Output says so.

## What is in the folder

| Part | What it is | Change it when |
|---|---|---|
| `Settings` | keys, default layout and theme, roles and permissions, limits, sounds | always: this is the game's own file |
| `Adapter` | how `give` / `set` / `item` / `data` / `resetdata` reach the game's data | the game saves with its own system (it nearly always does) |
| `CustomCommands/` | the game's own commands, one ModuleScript each | the game has anything staff should trigger |
| `Commands/` | built-ins: Moderation, Comms, Data, Fun | a built-in must go (delete its file) or behave differently (register the same name) |
| `Api` | the door for the game's code: register commands and events, ask "is this player staff?", open the panel | read-only |
| `Core/` | Permissions, Registry (the one place a command is checked and run), Logs, Host, Events, Polls | don't, unless the rule itself must change |
| `Client/Staff` | the staff UI: `State`, the default layout `Cards` (a grid of command cards, a page per command, Players / Logs / Settings pages), and the layouts `Palette`, `Window`, `Guided` with their `Entry` (command line logic) and `Pages` | a new layout or page |
| `Client/Player` | what every player sees: announcement, countdown and notice bands, the poll, a card per running event | the game wants its own banners |
| `Client/ui` | `Blocks` (the studded-block look of the Cards window and the poll), `Icons` (one picture per command, and the stud tile), `Theme` (looks of the other layouts, from ui-handbook) and `Kit` (the small builders) | a new look, or your own icons |

## Customize, in the order games need it

1. **Who is staff**: `Settings.Roles` (`guide/customize.md` §1). Never hard-code user ids anywhere else.
2. **The game's data**: `Api.setAdapter` from the game's own server code (§2). The default only knows
   `leaderstats`; a game with a save system must route `give` and `set` through it, or admin changes
   are lost on the next save.
3. **The game's commands**: copy `CustomCommands/Example` (§3). A command is a table: name, category,
   arguments, `run`. The panel, the command bar, permissions and the log pick it up by themselves.
4. **Look and layout**: `Settings.Theme` and `Settings.Layout`; a game with its own style copies a
   Theme preset and changes its tokens (§5).

Whole setups by genre, and what to delete for a smaller panel: `guide/use-cases.md`.

## Rules that hold for every change

- **The server decides.** A client sends a command name and text, nothing else. Every new command
  goes through `Api.registerCommand`, so `Core/Registry` checks the role, parses the arguments,
  refuses a target with the same or a higher role, rate-limits and logs. Never add a RemoteEvent of
  your own for an admin action.
- **Players who are not staff never get the staff code.** The Loader clones `Client/Staff` only into
  staff members' PlayerGui. Keep staff-only UI under `Client/Staff`.
- **Text shown to other players is filtered** (`ctx.host.filter`). A custom command that shows
  typed text to anyone else must do the same.
- **Money and bans are the owner's call.** Don't raise `Limits.MaxAmount`, add currency commands or
  change who may `ban` / `role` without asking.
- **Icons are the kit's own images** (`Client/ui/Icons`: one id per command, plus the stud tile).
  A value there may also be an emoji, which needs no upload. If a game can't load the kit's images,
  swap in its own uploads or emoji; uploading is the owner's call. Avatars are Roblox thumbnails
  and sounds ship with Roblox.

Before shipping: `guide/security.md` (the checklist) and a two-player test, since rank rules can't be
seen alone.

## Check it

- `script lint scope="ServerScriptService.AdminPanel"` reports 0 issues on the kit as shipped.
- One `playtest run` proves a command end to end without clicking anything:

```lua
local Api = require(game.ServerScriptService.AdminPanel.Api)
local player = game.Players:GetPlayers()[1] or game.Players.PlayerAdded:Wait()
repeat task.wait(0.2) until Api.isStaff(player)
return table.pack(Api.run(player, "announce", { "Hello" }))
```

- To see a layout without OS clicks (another Studio window may be in front): start a play test and
  fire `ReplicatedStorage.AdminPanel.Push` with `{ kind = "panel", open = true, layout = "Window" }`
  (`playtest fire_remote`, with `studio_target` set to the play session's own studio id).

Related skills: `ui-handbook` (the Theme and the screen rules the UI follows), `scripting` (code
rules; remote validation), `studio-tools` (`script install`).
