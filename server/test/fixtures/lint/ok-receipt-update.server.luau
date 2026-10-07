-- A receipt handler done right: the PurchaseId is recorded through UpdateAsync before
-- PurchaseGranted, and every unknown product, failure or missing player is NotProcessedYet.
local MarketplaceService = game:GetService("MarketplaceService")
local DataStoreService = game:GetService("DataStoreService")
local Players = game:GetService("Players")

local purchaseHistory = DataStoreService:GetDataStore("PurchaseHistory")

local COIN_PACKS = {
	[123456] = 100,
	[1234567] = 1000,
}

local function grantCoins(player, amount)
	local leaderstats = player:FindFirstChild("leaderstats")
	local coins = leaderstats and leaderstats:FindFirstChild("Coins")
	if not coins then
		return false
	end
	coins.Value += amount
	return true
end

local function processReceipt(receiptInfo)
	local player = Players:GetPlayerByUserId(receiptInfo.PlayerId)
	if not player then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	local amount = COIN_PACKS[receiptInfo.ProductId]
	if not amount then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	local key = receiptInfo.PlayerId .. "_" .. receiptInfo.PurchaseId
	local ok, recorded = pcall(function()
		return purchaseHistory:UpdateAsync(key, function(alreadyGranted)
			if alreadyGranted then
				return true
			end
			if not grantCoins(player, amount) then
				return nil
			end
			return true
		end)
	end)
	if not ok or not recorded then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	return Enum.ProductPurchaseDecision.PurchaseGranted
end

MarketplaceService.ProcessReceipt = processReceipt
