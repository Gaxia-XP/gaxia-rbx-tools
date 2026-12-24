--!strict
-- Moderation (ModuleScript, server) — AdminPanel built-in commands
-- kick, ban, unban, warn, freeze, unfreeze, to, bring, spectate, respawn, heal, role.
-- Bans are Roblox's own (Players:BanAsync): they hold on every server and survive restarts.

local Players = game:GetService("Players")

local Root = script.Parent.Parent
local Api = require(Root.Api)
local Permissions = require(Root.Core.Permissions)
local Settings = require(Root.Settings)

type Context = Api.Context

local function rootOf(player: Player): BasePart?
	local character = player.Character
	local root = if character then character:FindFirstChild("HumanoidRootPart") else nil
	return if root and root:IsA("BasePart") then root else nil
end

local function humanoidOf(player: Player): Humanoid?
	local character = player.Character
	return if character then character:FindFirstChildOfClass("Humanoid") else nil
end

-- text shown to another player goes through Roblox's filter first
local function reasonText(ctx: Context, reason: string?, fallback: string): string
	local shown = if reason then ctx.host.filter(ctx.actor, reason) else ""
	return if shown ~= "" then shown else fallback
end

local freezeToken: { [Player]: number } = {}

local function setFrozen(player: Player, on: boolean): ()
	if on then
		freezeToken[player] = (freezeToken[player] or 0) + 1
	else
		freezeToken[player] = nil :: any
	end
	local root = rootOf(player)
	if root then
		root.Anchored = on
	end
end

Players.PlayerRemoving:Connect(function(player: Player)
	freezeToken[player] = nil :: any
end)

Api.registerChoices("role", Permissions.roleNames)

Api.registerCommand({
	name = "kick",
	category = "moderation",
	desc = "Remove a player from this server",
	args = { { name = "player", type = "player" }, { name = "reason", type = "text", optional = true, max = 120 } },
	run = function(ctx: Context, target: Player, reason: string?): string?
		target:Kick(reasonText(ctx, reason, "You were removed by staff."))
		return `Kicked {target.Name}`
	end,
})

Api.registerCommand({
	name = "ban",
	category = "moderation",
	desc = "Ban from every server (0 days = forever)",
	args = {
		{ name = "user", type = "user" },
		{ name = "days", type = "number", min = 0, max = 3650, presets = { 1, 7, 30, 0 } },
		{ name = "reason", type = "text", optional = true, max = 120 },
	},
	run = function(ctx: Context, user: Api.User, days: number, reason: string?): string?
		local shown = reasonText(ctx, reason, "Banned by staff.")
		local ok, problem = pcall(function()
			Players:BanAsync({
				UserIds = { user.userId },
				Duration = if days > 0 then math.floor(days * 86400) else -1,
				DisplayReason = shown,
				PrivateReason = string.sub(`By {ctx.actor.Name} ({ctx.actor.UserId}): {reason or "-"}`, 1, 400),
				ExcludeAltAccounts = Settings.Bans.ExcludeAltAccounts,
				ApplyToUniverse = Settings.Bans.ApplyToUniverse,
			})
		end)
		if not ok then
			error(`Ban failed: {problem}`, 0)
		end
		return `Banned {user.name} {if days > 0 then `for {days} day(s)` else "forever"}`
	end,
})

Api.registerCommand({
	name = "unban",
	category = "moderation",
	desc = "Lift a ban (name or user id)",
	args = { { name = "user", type = "user" } },
	guarded = false,
	run = function(_ctx: Context, user: Api.User): string?
		local ok, problem = pcall(function()
			Players:UnbanAsync({ UserIds = { user.userId }, ApplyToUniverse = Settings.Bans.ApplyToUniverse })
		end)
		if not ok then
			error(`Unban failed: {problem}`, 0)
		end
		return `Unbanned {user.name}`
	end,
})

Api.registerCommand({
	name = "warn",
	category = "moderation",
	desc = "Show a warning to a player",
	args = { { name = "player", type = "player" }, { name = "reason", type = "text", max = 120 } },
	run = function(ctx: Context, target: Player, reason: string): string?
		local count = ((target:GetAttribute("AdminWarnings") :: number?) or 0) + 1
		target:SetAttribute("AdminWarnings", count)
		ctx.host.notify(target, `Warning from staff: {reasonText(ctx, reason, "Please follow the rules.")}`, "warn")
		return `Warned {target.Name} (warning {count} this session)`
	end,
})

Api.registerCommand({
	name = "freeze",
	category = "moderation",
	desc = "Hold a player in place",
	args = { { name = "player", type = "player" }, { name = "seconds", type = "number", optional = true, min = 1, max = 3600, presets = { 10, 30, 60, 300 } } },
	run = function(_ctx: Context, target: Player, seconds: number?): string?
		setFrozen(target, true)
		if seconds then
			local token = freezeToken[target]
			task.delay(seconds, function()
				if freezeToken[target] == token then
					setFrozen(target, false)
				end
			end)
		end
		return `Froze {target.Name}{if seconds then ` for {seconds} s` else ""}`
	end,
})

Api.registerCommand({
	name = "unfreeze",
	category = "moderation",
	desc = "Let a frozen player move again",
	args = { { name = "player", type = "player" } },
	run = function(_ctx: Context, target: Player): string?
		setFrozen(target, false)
		return `Unfroze {target.Name}`
	end,
})

Api.registerCommand({
	name = "to",
	category = "moderation",
	desc = "Teleport yourself to a player",
	args = { { name = "player", type = "player" } },
	guarded = false,
	run = function(ctx: Context, target: Player): string?
		local mine, theirs = ctx.actor.Character, rootOf(target)
		if not mine or not theirs then
			error("One of you has no character right now", 0)
		end
		mine:PivotTo(theirs.CFrame * CFrame.new(0, 0, 4))
		return `Teleported to {target.Name}`
	end,
})

Api.registerCommand({
	name = "bring",
	category = "moderation",
	desc = "Teleport a player to you",
	args = { { name = "player", type = "player" } },
	run = function(ctx: Context, target: Player): string?
		local theirs, mine = target.Character, rootOf(ctx.actor)
		if not theirs or not mine then
			error("One of you has no character right now", 0)
		end
		theirs:PivotTo(mine.CFrame * CFrame.new(0, 0, -4))
		return `Brought {target.Name}`
	end,
})

Api.registerCommand({
	name = "spectate",
	category = "moderation",
	desc = "Watch a player (spectate me = stop)",
	args = { { name = "player", type = "player" } },
	guarded = false,
	run = function(ctx: Context, target: Player): string?
		ctx.host.pushTo(ctx.actor, { kind = "spectate", userId = target.UserId })
		return if target == ctx.actor then "Stopped spectating" else `Spectating {target.Name}`
	end,
})

Api.registerCommand({
	name = "respawn",
	category = "moderation",
	desc = "Respawn a player",
	args = { { name = "player", type = "player" } },
	run = function(_ctx: Context, target: Player): string?
		local ok = pcall(function()
			target:LoadCharacterAsync()
		end)
		if not ok then
			error(`Could not respawn {target.Name}`, 0)
		end
		return `Respawned {target.Name}`
	end,
})

Api.registerCommand({
	name = "heal",
	category = "moderation",
	desc = "Restore a player's health",
	args = { { name = "player", type = "player" } },
	guarded = false,
	run = function(_ctx: Context, target: Player): string?
		local humanoid = humanoidOf(target)
		if not humanoid then
			error(`{target.Name} has no character right now`, 0)
		end
		humanoid.Health = humanoid.MaxHealth
		return `Healed {target.Name}`
	end,
})

Api.registerCommand({
	name = "role",
	category = "moderation",
	permission = "roles.role",
	desc = "Give a staff role (none = remove)",
	args = { { name = "player", type = "player" }, { name = "role", type = "choice", list = "role" } },
	run = function(ctx: Context, target: Player, roleName: string): string?
		local rank = Permissions.rankOfRole(roleName)
		if not rank or rank >= Permissions.rankOf(ctx.actor) then
			error("You can only give roles below your own", 0)
		end
		local saved = Permissions.assign(target, roleName)
		local now = Permissions.roleOf(target) -- a Settings rule may keep them higher than what was given
		return `{target.Name} is now {if now then now.name else "a normal player"}{if saved then "" else " (this server only, not saved)"}`
	end,
})

return true
