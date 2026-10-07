-- D8 (medium): the saves run on their own threads, and nothing waits for them before the server closes.
local DataStoreService = game:GetService("DataStoreService")
local Players = game:GetService("Players")

local store = DataStoreService:GetDataStore("PlayerData")
local loaded = {}
local sessionData = {}

local function savePlayer(player)
	if not loaded[player] then
		return
	end
	pcall(function()
		store:SetAsync("Player_" .. player.UserId, sessionData[player])
	end)
end

game:BindToClose(function()
	for _, player in Players:GetPlayers() do
		task.spawn(savePlayer, player)
	end
end)
