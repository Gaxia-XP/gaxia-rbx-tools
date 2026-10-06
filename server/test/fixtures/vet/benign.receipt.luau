--! clean
--! absent remote_paid_grant
-- ProcessReceipt done right next to free remotes. Both sides call library
-- functions (os.time, string.format, math.floor) and a shared profile getter;
-- none of those is a grant.
local MarketplaceService = game:GetService("MarketplaceService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local profiles = {}
local COINS_PER_PACK = 100

local function getProfile(player)
	return profiles[player]
end

local function addCoins(profile, amount)
	profile.Coins = math.floor(profile.Coins + amount)
end

MarketplaceService.ProcessReceipt = function(info)
	local player = Players:GetPlayerByUserId(info.PlayerId)
	local profile = player and getProfile(player)
	if not profile then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	local key = string.format("%d_%s", info.PlayerId, info.PurchaseId)
	profile.Receipts[key] = os.time()
	addCoins(profile, COINS_PER_PACK)
	return Enum.ProductPurchaseDecision.PurchaseGranted
end

ReplicatedStorage.DailyReward.OnServerEvent:Connect(function(player)
	local profile = getProfile(player)
	if profile and os.time() - profile.LastDaily >= 86400 then
		profile.LastDaily = os.time()
	end
end)

ReplicatedStorage.SetVolume.OnServerEvent:Connect(function(player, volume)
	local profile = getProfile(player)
	if profile and typeof(volume) == "number" then
		profile.Volume = math.floor(math.clamp(volume, 0, 10))
	end
end)
