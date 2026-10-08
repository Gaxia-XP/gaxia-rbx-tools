-- D1 (first owner): one of two server scripts that assign ProcessReceipt.
local MarketplaceService = game:GetService("MarketplaceService")
local Players = game:GetService("Players")

local GEM_PACK = 123456

MarketplaceService.ProcessReceipt = function(receiptInfo)
	local player = Players:GetPlayerByUserId(receiptInfo.PlayerId)
	if not player or receiptInfo.ProductId ~= GEM_PACK then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	player:SetAttribute("Gems", (player:GetAttribute("Gems") or 0) + 50)
	return Enum.ProductPurchaseDecision.PurchaseGranted
end
