--!strict
-- Fun (ModuleScript, server) — AdminPanel built-in commands
-- speed, jump, size, morph, unmorph, sound, event, stopevents, and three events that need no assets
-- (night, lowgravity, disco). Add your own events with Api.registerEvent.

local Lighting = game:GetService("Lighting")
local Players = game:GetService("Players")

local Root = script.Parent.Parent
local Api = require(Root.Api)
local Events = require(Root.Core.Events)
local Settings = require(Root.Settings)

type Context = Api.Context

local LIMITS = Settings.Limits

local function humanoidOf(player: Player): Humanoid?
	local character = player.Character
	return if character then character:FindFirstChildOfClass("Humanoid") else nil
end

-- runs `apply` on every target that has a humanoid; returns how many
local function each(targets: { Player }, apply: (Humanoid, Model) -> ()): number
	local count = 0
	for _, target in targets do
		local humanoid = humanoidOf(target)
		if humanoid and target.Character then
			apply(humanoid, target.Character)
			count += 1
		end
	end
	return count
end

local function morph(target: Player, userId: number): ()
	local humanoid = humanoidOf(target)
	if not humanoid then
		error(`{target.Name} has no character right now`, 0)
	end
	local ok, description = pcall(function()
		return Players:GetHumanoidDescriptionFromUserIdAsync(userId)
	end)
	if not ok then
		error("Could not load that avatar", 0)
	end
	humanoid:ApplyDescriptionAsync(description)
end

Api.registerChoices("sound", function(): { string }
	local names: { string } = {}
	for _, sound in Settings.Sounds do
		table.insert(names, sound.name)
	end
	return names
end)
Api.registerChoices("event", Events.names)

Api.registerCommand({
	name = "speed",
	category = "fun",
	desc = "Set walk speed (16 = normal)",
	args = { { name = "players", type = "players" }, { name = "speed", type = "number", min = 0, max = LIMITS.MaxSpeed, presets = { 16, 32, 64, 100 } } },
	run = function(_ctx: Context, targets: { Player }, speed: number): string?
		local count = each(targets, function(humanoid: Humanoid)
			humanoid.WalkSpeed = speed
		end)
		return `Speed {speed} for {count} player(s)`
	end,
})

Api.registerCommand({
	name = "jump",
	category = "fun",
	desc = "Set jump power (50 = normal)",
	args = { { name = "players", type = "players" }, { name = "power", type = "number", min = 0, max = LIMITS.MaxJump, presets = { 50, 100, 200 } } },
	run = function(_ctx: Context, targets: { Player }, power: number): string?
		local count = each(targets, function(humanoid: Humanoid)
			humanoid.UseJumpPower = true
			humanoid.JumpPower = power
		end)
		return `Jump {power} for {count} player(s)`
	end,
})

Api.registerCommand({
	name = "size",
	category = "fun",
	desc = "Scale a character (1 = normal)",
	args = { { name = "players", type = "players" }, { name = "scale", type = "number", min = 0.25, max = LIMITS.MaxSize, presets = { 0.5, 1, 2, 3 } } },
	run = function(_ctx: Context, targets: { Player }, scale: number): string?
		local count = each(targets, function(_humanoid: Humanoid, character: Model)
			character:ScaleTo(scale)
		end)
		return `Size {scale} for {count} player(s)`
	end,
})

Api.registerCommand({
	name = "morph",
	category = "fun",
	desc = "Make a player look like another user",
	args = { { name = "player", type = "player" } :: Api.ArgSpec, { name = "user", type = "user", target = false } },
	run = function(_ctx: Context, target: Player, user: Api.User): string?
		morph(target, user.userId)
		return `{target.Name} now looks like {user.name}`
	end,
})

Api.registerCommand({
	name = "unmorph",
	category = "fun",
	desc = "Give a player their own look back",
	args = { { name = "player", type = "player" } },
	run = function(_ctx: Context, target: Player): string?
		morph(target, target.UserId)
		return `{target.Name} looks like themselves again`
	end,
})

Api.registerCommand({
	name = "sound",
	category = "fun",
	desc = "Play a sound for everyone",
	args = { { name = "sound", type = "choice", list = "sound" } },
	run = function(ctx: Context, name: string): string?
		for _, sound in Settings.Sounds do
			if sound.name == name then
				ctx.host.push({ kind = "sound", id = sound.id })
				return `Played {name}`
			end
		end
		error(`No sound called {name}`, 0)
	end,
})

Api.registerCommand({
	name = "event",
	category = "fun",
	desc = "Start a server-wide event",
	args = {
		{ name = "event", type = "choice", list = "event" } :: Api.ArgSpec,
		{ name = "seconds", type = "number", optional = true, min = 5, max = 600, presets = { 30, 60, 120 } },
	},
	run = function(_ctx: Context, name: string, seconds: number?): string?
		local length = seconds or 60
		if not Events.start(name, length) then
			error(`No event called {name}`, 0)
		end
		return `Event {name} for {length} s`
	end,
})

Api.registerCommand({
	name = "stopevents",
	category = "fun",
	desc = "Stop every running event",
	run = function(): string?
		return `Stopped {Events.stopAll()} event(s)`
	end,
})

-- ── Built-in events (no assets) ────────────────────────────────────────

Events.register("night", function(): () -> ()
	local before = Lighting.ClockTime
	Lighting.ClockTime = 0
	return function()
		Lighting.ClockTime = before
	end
end)

Events.register("lowgravity", function(): () -> ()
	local before = workspace.Gravity
	workspace.Gravity = before * 0.25
	return function()
		workspace.Gravity = before
	end
end)

Events.register("disco", function(): () -> ()
	local tint = Instance.new("ColorCorrectionEffect")
	tint.Name = "AdminPanelDisco"
	tint.Saturation = 0.3
	tint.Parent = Lighting
	local running = true
	task.spawn(function()
		local hue = 0
		while running do
			hue = (hue + 0.13) % 1
			tint.TintColor = Color3.fromHSV(hue, 0.45, 1)
			task.wait(0.4)
		end
	end)
	return function()
		running = false
		tint:Destroy()
	end
end)

return true
