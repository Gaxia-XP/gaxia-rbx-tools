# Customizing the admin panel

Everything here is done in `Settings`, in the game's own server code through `Api`, or in
`CustomCommands/`. `Core/` stays as shipped.

```lua
local Admin = require(game.ServerScriptService.AdminPanel.Api)
```

## 1. Roles: who may do what

`Settings.Roles` is a list; a player gets the highest-rank role one of whose `members` rules matches.

```lua
{
	name = "Moderator",
	rank = 50, -- higher outranks lower; a command never hits the same or a higher rank
	color = Color3.fromRGB(64, 118, 255),
	permissions = { "moderation.*", "comms.msg", "-moderation.ban" },
	members = { creator = false, studio = false, users = { 123456 }, group = { id = 0, minRank = 255 } },
},
```

- A permission is `category.command`. `*` = everything, `moderation.*` = a category, a leading `-`
  takes one away and wins over the rest. `role` is `roles.role`.
- `members`: `creator` (the place owner; for a group place, the group owner), `studio` (anyone in a
  Studio test, while `Settings.StudioIsOwner`), `users` (user ids), `group` (`id` 0 = off).
- Every role keeps all four `members` fields, so the list type-checks and each knob is visible.
- In game, `role <player> <role>` gives a role below your own and saves it
  (`Settings.RolesDataStore`); `role <player> none` removes it. A Settings rule that gives more wins.
- A tag-only role (VIP): give it `permissions = {}`. It shows in lists and counts for rank, and runs
  nothing.

## 2. Adapter: the game's own data

The data commands only call the Adapter. Replace the functions the game needs; the rest keep the
`leaderstats` default.

```lua
Admin.setAdapter({
	currencies = function(): { string }
		return { "Coins", "Gems" }
	end,
	get = function(player: Player, currency: string): number?
		return PlayerData.get(player, currency)
	end,
	set = function(player: Player, currency: string, value: number): boolean
		return PlayerData.set(player, currency, value) -- go through the save system, never around it
	end,
	items = function(): { string }
		return ItemCatalog.names()
	end,
	giveItem = function(player: Player, item: string): boolean
		return Inventory.add(player, item)
	end,
	view = function(player: Player): { [string]: string | number }
		return { Coins = PlayerData.get(player, "Coins") or 0, Stage = PlayerData.get(player, "Stage") or 0 }
	end,
	reset = function(player: Player): boolean
		return PlayerData.wipe(player)
	end,
})
```

- Return `false` (or `nil` from `get`) when it can't be done: the staff member sees why, nothing is
  half-written.
- A game with an anti-cheat or an earn cap: have `set` tell that system the change came from staff,
  or the next check flags the player.
- `Settings.Limits.MaxAmount` caps `give` and `set`.

## 3. Your own commands

One ModuleScript per group of commands in `CustomCommands/`:

```lua
--!strict
local Api = require(script.Parent.Parent.Api)

Api.registerCommand({
	name = "skipstage", -- lower-case letters and digits
	category = "game", -- the permission is "game.skipstage"; a new category gets its own tab
	desc = "Move a player to a stage",
	args = {
		{ name = "player", type = "player" },
		{ name = "stage", type = "number", min = 1, max = 70, presets = { 1, 10, 25, 50 } },
	},
	run = function(ctx: Api.Context, target: Player, stage: number): string?
		if not Stages.teleport(target, math.floor(stage)) then
			error(`{target.Name} can't go there`, 0) -- shown to the staff member, logged as failed
		end
		return `{target.Name} is on stage {math.floor(stage)}` -- shown and logged
	end,
})

return true
```

| Argument `type` | The run function gets | Notes |
|---|---|---|
| `player` | `Player` | one online player: name, display name, a unique prefix, or `me` |
| `players` | `{ Player }` | also `all`, `others` |
| `user` | `{ userId, name }` | a whole username or a user id, may be offline (bans); part of a name is refused, so nobody else is hit. Refused for the same or a higher role, like a player; `target = false` when the command does nothing to them (`morph` only copies their look) |
| `number` | `number` | `min`, `max`; `presets` are the picker's shortcuts |
| `choice` | `string` | `choices = { "a", "b" }`, or `list = "key"` of a live list (`Api.registerChoices`) |
| `text` | `string` | last argument only; `max` characters |

- `optional = true` on trailing arguments; the function gets `nil`.
- `guarded = false` lets a command target someone with a higher role (a message, a teleport to them).
  Leave it on for anything that changes the target.
- `permission = "roles.role"` puts a command under another permission than `category.name`.
- Text another player will see: `ctx.host.filter(ctx.actor, text)` first; `""` means Roblox could
  not filter it, so show nothing.
- Tell a player something: `ctx.host.notify(player, text, "info" | "good" | "bad" | "warn")`.
- If Studio underlines an argument list whose entries have different fields, end the first entry
  with `:: Api.ArgSpec`.

A live pick list:

```lua
Api.registerChoices("pet", function(): { string }
	return PetCatalog.names()
end)
-- args = { { name = "pet", type = "choice", list = "pet" } }
```

## 4. Events

`event <name> [seconds]` starts a server-wide effect; it stops by itself. An event is a function
that starts the effect and returns its cleanup:

```lua
Admin.registerEvent("doublecoins", function(): () -> ()
	Economy.setMultiplier(2)
	return function()
		Economy.setMultiplier(1)
	end
end)
```

Built in, with no assets: `night`, `lowgravity`, `disco`. An event that changes what players earn is
an economy change: ask the owner.

## 5. Look and layout

- `Settings.Layout`: `"Cards"` (the default: one window with a grid of command cards; a card opens
  that command's page of bars to fill; Players, Logs and Settings are cards too), `"Palette"` (command palette + a small drawer; fastest with a keyboard),
  `"Window"` (one window, command cards on the right; easiest to browse), `"Guided"` (the command
  split into slots you fill by tapping; best on phones). Staff can switch on the Settings page (Cards) or the Server
  page (the others); the setting is the default.
- The Cards window, the poll and the event cards use `Client/ui/Blocks`: block colours are the
  `ColorSequence`s at its top, and `Blocks.THEMES` is the list staff pick a card colour from.
  `Settings.Credit` is the yellow line under the window.
- Icons: `Client/ui/Icons`. `Icons.MAP` gives each command (and page, and event) an emoji or an
  image id (`"rbxassetid://..."`); `Icons.STUDS` is a white seamless tile laid over every block.
  A new command gets an icon by adding its name there.
- `Settings.Theme` (the other layouts): `"Studs"` (the default: chunky outlined text on see-through panels), `"Cartoon"`, `"Clean"`, `"Neon"`. A game's own look: copy a preset in
  `Client/ui/Theme`, change its tokens (font, colours, outline, shadow, corner), give it a new name
  and put that name in Settings. Depth stays on UIStroke / UIGradient / UIShadow; no shine bands.
- Category colours and the chip text: `CATEGORIES` in `Client/ui/Kit`.
- A layout is a module with `build(stage, rebuild)` returning `{ destroy, isOpen, togglePanel,
  openBar }`, listed in `LAYOUTS` at the top of `Client/Staff`. It is drawn in px on a 1280 x 720
  stage that one UIScale fits to the screen, so it looks the same on every device.
- Open the panel from the game's own HUD: on the client
  `PlayerGui.AdminPanelStaff.Control:Fire({ open = true })` (the gui exists only for staff, so
  `FindFirstChild` it and hide your button when it is missing); from the server
  `Admin.openPanel(player, { open = true, bar = "kick " })`.

## 6. Logs

Every command that ran, whether it worked or failed, is kept in memory
(`Settings.Limits.LogEntries`) and shown on the Logs page; a request refused before it ran (no
permission, a bad argument) is not. Keep them longer:

```lua
Admin.onLog(function(entry: Admin.LogEntry)
	-- entry: time, actor, actorId, command, args, ok, message
	AuditStore.append(entry)
end)
```
