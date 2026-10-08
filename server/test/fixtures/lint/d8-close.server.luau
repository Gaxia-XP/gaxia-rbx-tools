-- D8: a return in BindToClose's player loop skips every player after the first one with no data.
local DataStoreService = game:GetService("DataStoreService")
local Players = game:GetService("Players")

local store = DataStoreService:GetDataStore("PlayerData")
local loaded = {}
local sessionData = {}

local function save(player)
	if not loaded[player] then
		return
	end
	pcall(function()
		store:SetAsync("Player_" .. player.UserId, sessionData[player])
	end)
end

game:BindToClose(function()
	for _, player in Players:GetPlayers() do
		if not sessionData[player] then
			return
		end
		save(player)
	end
end)
