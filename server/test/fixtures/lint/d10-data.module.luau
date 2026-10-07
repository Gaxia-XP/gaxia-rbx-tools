-- D10: data code in ReplicatedStorage is copied to every client.
local DataStoreService = game:GetService("DataStoreService")

local PlayerData = {}

local store = DataStoreService:GetDataStore("PlayerData")

function PlayerData.load(userId)
	local ok, data = pcall(function()
		return store:GetAsync("Player_" .. userId)
	end)
	return if ok then data else nil
end

return PlayerData
