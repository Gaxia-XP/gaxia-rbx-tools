-- R8 (server half): the stat remote checks types, never the caller's role.
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local SetStat = ReplicatedStorage.Remotes.SetStat
local STATS = { Coins = true, Gems = true }

SetStat.OnServerEvent:Connect(function(player, statName, amount)
	if typeof(statName) ~= "string" or not STATS[statName] then
		return
	end
	if typeof(amount) ~= "number" or amount < 0 or amount > 1000000 then
		return
	end
	local leaderstats = player:FindFirstChild("leaderstats")
	local stat = leaderstats and leaderstats:FindFirstChild(statName)
	if stat and stat:IsA("IntValue") then
		stat.Value = math.floor(amount)
	end
end)
