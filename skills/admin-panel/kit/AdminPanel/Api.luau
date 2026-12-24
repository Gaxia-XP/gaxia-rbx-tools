--!strict
-- Api (ModuleScript, server) — AdminPanel
-- The public door for your game's own code:
--   local Admin = require(game.ServerScriptService.AdminPanel.Api)
--   Admin.registerCommand({ name = "hello", category = "fun", desc = "...", args = {...}, run = function(ctx, target) ... end })
--   Admin.setAdapter({ currencies = ..., get = ..., set = ... })   -- your save system
--   Admin.registerEvent("meteor", function() ... return cleanup end)
--   Admin.isStaff(player) / Admin.roleOf(player) / Admin.onLog(function(entry) ... end)
--   Admin.openPanel(player, { open = true })                       -- from your own HUD button

local Root = script.Parent
local Adapter = require(Root.Adapter)
local Events = require(Root.Core.Events)
local Host = require(Root.Core.Host)
local Logs = require(Root.Core.Logs)
local Permissions = require(Root.Core.Permissions)
local Registry = require(Root.Core.Registry)

export type Command = Registry.Command
export type ArgSpec = Registry.ArgSpec
export type Context = Registry.Context
export type User = Registry.User
export type Adapter = Adapter.Adapter
export type LogEntry = Logs.Entry

local Api = {}

--- Adds a command (or replaces a built-in one with the same name).
function Api.registerCommand(def: Command): ()
	Registry.register(def)
end

--- A live list for `choice` arguments: args = { { name = "pet", type = "choice", list = "pet" } }.
function Api.registerChoices(key: string, provider: () -> { string }): ()
	Registry.choices(key, provider)
end

--- Adds a server-wide event for the `event` command. `start` returns its cleanup function.
function Api.registerEvent(name: string, start: Events.Start): ()
	Events.register(name, start)
end

--- Replaces parts of the data Adapter with your game's own functions.
function Api.setAdapter(overrides: { [string]: any }): ()
	for key, value in overrides do
		assert((Adapter :: any)[key] ~= nil and type(value) == "function", `Adapter has no function {key}`)
		;(Adapter :: any)[key] = value
	end
end

--- The data Adapter in use (the default, plus your overrides).
function Api.adapter(): Adapter
	return Adapter
end

--- True when the player has any staff role.
function Api.isStaff(player: Player): boolean
	return Permissions.roleOf(player) ~= nil
end

--- The player's role name, or nil.
function Api.roleOf(player: Player): string?
	local role = Permissions.roleOf(player)
	return if role then role.name else nil
end

--- True when the player's role allows "category.command".
function Api.can(player: Player, permission: string): boolean
	return Permissions.can(player, permission)
end

--- Runs a command as `actor` (permission and rank checks apply). Yields when the command does.
function Api.run(actor: Player, name: string, tokens: { string }): (boolean, string)
	return Registry.execute(actor, name, tokens)
end

--- Shows a short message on a player's screen (kind: "info" | "good" | "bad" | "warn").
function Api.notify(player: Player, text: string, kind: Host.Kind?): ()
	Host.notify(player, text, kind)
end

--- Opens (or changes) a staff member's panel from the server, e.g. from your own HUD button's
--- remote. options: { open = true, bar = "kick ", layout = "Window", theme = "Clean" }.
--- Does nothing for a player who is not staff.
function Api.openPanel(player: Player, options: { open: boolean?, bar: string?, layout: string?, theme: string? }): ()
	if Permissions.roleOf(player) then
		Host.pushTo(player, { kind = "panel", open = options.open, bar = options.bar, layout = options.layout, theme = options.theme })
	end
end

--- Calls `listener` for every staff action on this server.
function Api.onLog(listener: (LogEntry) -> ()): ()
	Logs.onAdd(listener)
end

return Api
