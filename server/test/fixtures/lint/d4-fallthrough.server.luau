-- D4: a product neither branch handles falls through to PurchaseGranted.
local MarketplaceService = game:GetService("MarketplaceService")
local Players = game:GetService("Players")

local SMALL_PACK = 123456
local BIG_PACK = 1234567

MarketplaceService.ProcessReceipt = function(receiptInfo)
	local player = Players:GetPlayerByUserId(receiptInfo.PlayerId)
	if not player then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	if receiptInfo.ProductId == SMALL_PACK then
		player:SetAttribute("Coins", (player:GetAttribute("Coins") or 0) + 100)
	elseif receiptInfo.ProductId == BIG_PACK then
		player:SetAttribute("Coins", (player:GetAttribute("Coins") or 0) + 1000)
	end
	return Enum.ProductPurchaseDecision.PurchaseGranted
end
