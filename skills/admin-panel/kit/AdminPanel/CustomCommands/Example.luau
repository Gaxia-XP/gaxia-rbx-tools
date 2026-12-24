--!strict
-- Example (ModuleScript, server) — AdminPanel/CustomCommands
-- Your own commands: every ModuleScript in this folder is loaded after the built-in ones.
-- Copy this file, rename it, change the command. Delete it when you don't need it.
--
-- Argument types: "player" (one online player), "players" (also: all, others), "user" (a name or
-- user id, may be offline -> { userId, name }), "number" (min, max, presets), "choice" (choices = { ... }, or
-- list = the key of a live list from Api.registerChoices), "text" (last argument only).
-- If Studio underlines an argument list whose entries have different fields, end the first entry
-- with `:: Api.ArgSpec`.

local Api = require(script.Parent.Parent.Api)

Api.registerCommand({
	name = "hello",
	category = "fun", -- the permission becomes "fun.hello"
	desc = "Say hello to a player",
	args = { { name = "player", type = "player" } },
	guarded = false, -- may target someone with a higher role
	run = function(ctx: Api.Context, target: Player): string?
		ctx.host.notify(target, `Hello from {ctx.actor.DisplayName}!`, "good")
		return `Said hello to {target.Name}`
	end,
})

return true
