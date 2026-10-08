-- D4 (delegation through self): a service's ProcessReceipt method, assigned through a wrapper.
local MarketplaceService = game:GetService("MarketplaceService")
local Players = game:GetService("Players")

local ShopService = {}

local REVIVE = 123456

function ShopService:Revive(player)
	player:LoadCharacter()
end

function ShopService:ProcessReceipt(receiptInfo)
	local player = Players:GetPlayerByUserId(receiptInfo.PlayerId)
	if not player then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	if receiptInfo.ProductId == REVIVE then
		self:Revive(player)
		return Enum.ProductPurchaseDecision.PurchaseGranted
	end
	return Enum.ProductPurchaseDecision.PurchaseGranted
end

function ShopService:Start()
	MarketplaceService.ProcessReceipt = function(receiptInfo)
		return self:ProcessReceipt(receiptInfo)
	end
end

return ShopService
