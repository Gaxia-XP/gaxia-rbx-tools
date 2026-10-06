--! clean
-- Saves coins per player in a DataStore. GetAsync here is a DataStore call, not HTTP.
local DataStoreService = game:GetService("DataStoreService")
local Players = game:GetService("Players")

local store = DataStoreService:GetDataStore("Coins_v1")

local function load(player)
	local key = "player_" .. player.UserId
	local ok, value = pcall(function()
		return store:GetAsync(key)
	end)
	local stats = Instance.new("Folder")
	stats.Name = "leaderstats"
	local coins = Instance.new("IntValue")
	coins.Name = "Coins"
	coins.Value = ok and value or 0
	coins.Parent = stats
	stats.Parent = player
end

local function save(player)
	local stats = player:FindFirstChild("leaderstats")
	if not stats then
		return
	end
	pcall(function()
		store:UpdateAsync("player_" .. player.UserId, function()
			return stats.Coins.Value
		end)
	end)
end

Players.PlayerAdded:Connect(load)
Players.PlayerRemoving:Connect(save)
game:BindToClose(function()
	for _, player in Players:GetPlayers() do
		save(player)
	end
end)
