local MarketplaceService = game:GetService("MarketplaceService")
local VIP_PASS = 2345678
local COINS_PRODUCT = 3456789

local function hasVip(player)
	return MarketplaceService:UserOwnsGamePassAsync(player.UserId, VIP_PASS)
end

local function buyCoins(player)
	MarketplaceService:PromptProductPurchase(player, COINS_PRODUCT)
end

MarketplaceService.ProcessReceipt = function(receipt)
	if receipt.ProductId == 4567890 then
		return Enum.ProductPurchaseDecision.PurchaseGranted
	end
	return Enum.ProductPurchaseDecision.NotProcessedYet
end

return { hasVip = hasVip, buyCoins = buyCoins }
