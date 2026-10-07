-- No issues (server half): role and pass checks on the server, read-only and
-- reply-only handlers, and remotes whose names only sound privileged.
local MarketplaceService = game:GetService("MarketplaceService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Remotes = ReplicatedStorage.Remotes
local DEVS = { 123456, 1234567 }
local VIP_PASS = 1234567
local PASS_REWARDS = { [123456] = "Sword" }
local WEAPONS = { Staff = true, Wand = true }
local lastCheck: { [Player]: number } = {}

-- a UserId list that isn't named admin is still a role check
Remotes.AdminCommand.OnServerEvent:Connect(function(player, targetName)
	if not table.find(DEVS, player.UserId) then
		return
	end
	if typeof(targetName) ~= "string" then
		return
	end
	local target = Players:FindFirstChild(targetName)
	if not target then
		return
	end
	target:Kick("Removed by a developer")
end)

-- the server checks the game pass itself
Remotes.VipEmote.OnServerEvent:Connect(function(player)
	local ok, owns = pcall(MarketplaceService.UserOwnsGamePassAsync, MarketplaceService, player.UserId, VIP_PASS)
	if not ok or not owns then
		return
	end
	player:SetAttribute("Emote", "Vip")
end)

-- only reads and answers
Remotes.GetServerInfo.OnServerInvoke = function(player)
	return { players = #Players:GetPlayers() }
end

-- fired after a purchase prompt closes, and grants nothing
Remotes.PromptClosed.OnServerEvent:Connect(function(player)
	player:SetAttribute("InShop", false)
end)

-- fired after a game pass prompt, and checks ownership before granting
Remotes.CheckGamePass.OnServerEvent:Connect(function(player, passId)
	if typeof(passId) ~= "number" or not PASS_REWARDS[passId] then
		return
	end
	if lastCheck[player] and os.clock() - lastCheck[player] < 5 then
		return
	end
	lastCheck[player] = os.clock()
	local ok, owns = pcall(MarketplaceService.UserOwnsGamePassAsync, MarketplaceService, player.UserId, passId)
	if ok and owns then
		player:SetAttribute(PASS_REWARDS[passId], true)
	end
end)

-- names that sound like staff or cheats, with no role check in any client
Remotes.AntiCheatReport.OnServerEvent:Connect(function(player, reason)
	if typeof(reason) ~= "string" then
		return
	end
	warn(player.Name, reason)
end)

Remotes.EquipStaff.OnServerEvent:Connect(function(player, weaponName)
	if typeof(weaponName) ~= "string" or not WEAPONS[weaponName] then
		return
	end
	player:SetAttribute("Weapon", weaponName)
end)

Remotes.DebugPing.OnServerInvoke = function(player)
	return os.clock()
end
