--!strict
-- Comms (ModuleScript, server) — AdminPanel built-in commands
-- announce, countdown, poll, msg. Every text shown to other players is filtered by Roblox first.

local Root = script.Parent.Parent
local Api = require(Root.Api)
local Permissions = require(Root.Core.Permissions)
local Polls = require(Root.Core.Polls)
local Settings = require(Root.Settings)

type Context = Api.Context

local function filtered(ctx: Context, text: string): string
	local shown = ctx.host.filter(ctx.actor, text)
	if shown == "" then
		error("Roblox could not filter that text right now. Try again.", 0)
	end
	return shown
end

local function trim(text: string): string
	return (string.gsub(string.gsub(text, "^%s+", ""), "%s+$", ""))
end

Api.registerCommand({
	name = "announce",
	category = "comms",
	desc = "Show a banner to everyone",
	args = { { name = "text", type = "text", max = 160 } },
	run = function(ctx: Context, text: string): string?
		local role = Permissions.roleOf(ctx.actor)
		ctx.host.push({
			kind = "announce",
			text = filtered(ctx, text),
			from = ctx.actor.DisplayName,
			color = if role then role.color else nil, -- the name takes the sender's role colour
			verified = ctx.actor.HasVerifiedBadge,
			seconds = 8,
		})
		return "Announced to everyone"
	end,
})

Api.registerCommand({
	name = "countdown",
	category = "comms",
	desc = "Show a big timer to everyone",
	args = {
		{ name = "seconds", type = "number", min = 3, max = 600, presets = { 10, 30, 60 } } :: Api.ArgSpec,
		{ name = "title", type = "text", optional = true, max = 40 },
	},
	run = function(ctx: Context, seconds: number, title: string?): string?
		ctx.host.push({ kind = "countdown", seconds = math.floor(seconds), title = if title then filtered(ctx, title) else "" })
		return `Countdown started: {math.floor(seconds)} s`
	end,
})

Api.registerCommand({
	name = "poll",
	category = "comms",
	desc = "Ask everyone: question | option | option",
	args = { { name = "question | option | option", type = "text", max = 200 } },
	run = function(ctx: Context, text: string): string?
		local parts: { string } = {}
		for _, part in string.split(text, "|") do
			local clean = trim(part)
			if clean ~= "" then
				table.insert(parts, filtered(ctx, clean))
			end
		end
		if #parts < 3 or #parts > 5 then
			error("Write it as: question | option | option (2 to 4 options)", 0)
		end
		local question = table.remove(parts, 1) :: string
		Polls.start(question, parts, Settings.PollSeconds)
		return `Poll started for {Settings.PollSeconds} s`
	end,
})

Api.registerCommand({
	name = "msg",
	category = "comms",
	desc = "Send a private notice to a player",
	args = { { name = "player", type = "player" }, { name = "text", type = "text", max = 160 } },
	guarded = false,
	run = function(ctx: Context, target: Player, text: string): string?
		ctx.host.notify(target, `{ctx.actor.DisplayName}: {filtered(ctx, text)}`, "info")
		return `Sent to {target.Name}`
	end,
})

return true
