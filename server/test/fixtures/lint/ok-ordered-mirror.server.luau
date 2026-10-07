-- An OrderedDataStore only as a leaderboard mirror: wins live in the standard store,
-- and the ordered one is written from it and read only as a sorted page.
local DataStoreService = game:GetService("DataStoreService")
local Players = game:GetService("Players")

local stats = DataStoreService:GetDataStore("Stats")
local leaderboard = DataStoreService:GetOrderedDataStore("WinsLeaderboard")

local loaded = {}
local wins = {}

Players.PlayerAdded:Connect(function(player)
	local ok, saved = pcall(function()
		return stats:GetAsync("Wins_" .. player.UserId)
	end)
	if not ok then
		player:Kick("Your data couldn't load. Please rejoin.")
		return
	end
	wins[player] = saved or 0
	loaded[player] = true
end)

local function saveWins(player)
	if not loaded[player] then
		return
	end
	local total = wins[player]
	pcall(function()
		stats:UpdateAsync("Wins_" .. player.UserId, function()
			return total
		end)
	end)
	pcall(function()
		leaderboard:SetAsync(tostring(player.UserId), total)
	end)
end

Players.PlayerRemoving:Connect(function(player)
	saveWins(player)
	loaded[player] = nil
	wins[player] = nil
end)

local function topTen()
	local ok, pages = pcall(function()
		return leaderboard:GetSortedAsync(false, 10)
	end)
	return if ok then pages:GetCurrentPage() else {}
end

task.spawn(function()
	while true do
		print(#topTen())
		task.wait(60)
	end
end)
