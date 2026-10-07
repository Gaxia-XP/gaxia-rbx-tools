-- D2: a LocalScript's ProcessReceipt never runs, and coins added on the client aren't saved or trusted.
local MarketplaceService = game:GetService("MarketplaceService")
local Players = game:GetService("Players")

local player = Players.LocalPlayer
local COIN_PACK = 123456

MarketplaceService.ProcessReceipt = function(receiptInfo)
	if receiptInfo.ProductId == COIN_PACK then
		player.leaderstats.Coins.Value += 100
		return Enum.ProductPurchaseDecision.PurchaseGranted
	end
	return Enum.ProductPurchaseDecision.NotProcessedYet
end

MarketplaceService.PromptProductPurchaseFinished:Connect(function(userId, productId, bought)
	if bought and productId == COIN_PACK then
		local coins = player.leaderstats.Coins
		coins.Value = coins.Value + 100
	end
end)
