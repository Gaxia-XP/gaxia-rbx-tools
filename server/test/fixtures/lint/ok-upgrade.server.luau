-- No issues: an allow-listed upgrade with integer and range checks on the level.
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local BuyUpgrade = ReplicatedStorage.Remotes.BuyUpgrade
local UPGRADES = {
	Speed = { maxLevel = 10 },
	Jump = { maxLevel = 5 },
}

local Profiles: { [Player]: { Upgrades: { [string]: number } } } = {}

BuyUpgrade.OnServerEvent:Connect(function(player, upgradeName, level)
	if typeof(upgradeName) ~= "string" or typeof(level) ~= "number" then
		return
	end
	local upgrade = UPGRADES[upgradeName]
	if not upgrade then
		return
	end
	if level % 1 ~= 0 or level < 1 or level > upgrade.maxLevel then
		return
	end
	local data = Profiles[player]
	if not data then
		return
	end
	data.Upgrades[upgradeName] = level
end)
