-- BindToClose that saves every player on its own thread and waits on a counter until all are done.
local DataStoreService = game:GetService("DataStoreService")
local Players = game:GetService("Players")

local store = DataStoreService:GetDataStore("PlayerData")
local loaded = {}
local sessionData = {}

local function savePlayer(player)
	if not loaded[player] then
		return
	end
	local data = sessionData[player]
	pcall(function()
		store:UpdateAsync("Player_" .. player.UserId, function()
			return data
		end)
	end)
end

Players.PlayerRemoving:Connect(savePlayer)

game:BindToClose(function()
	local pending = 0
	for _, player in Players:GetPlayers() do
		pending += 1
		task.spawn(function()
			savePlayer(player)
			pending -= 1
		end)
	end
	while pending > 0 do
		task.wait()
	end
end)
