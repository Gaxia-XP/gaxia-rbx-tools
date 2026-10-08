-- D13 (the handler): handles the coins product only, so the skip is never granted.
local MarketplaceService = game:GetService("MarketplaceService")
local Players = game:GetService("Players")

local Products = require(game:GetService("ReplicatedStorage").Products)

local handlers = {
	[Products.Coins] = function(player)
		player:SetAttribute("Coins", (player:GetAttribute("Coins") or 0) + 100)
	end,
}

MarketplaceService.ProcessReceipt = function(receiptInfo)
	local player = Players:GetPlayerByUserId(receiptInfo.PlayerId)
	local handler = handlers[receiptInfo.ProductId]
	if not player or not handler then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	handler(player)
	return Enum.ProductPurchaseDecision.PurchaseGranted
end
