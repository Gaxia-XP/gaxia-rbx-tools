--! grep self
--! path ServerScriptService.Receipts
-- the place's one ProcessReceipt owner, rewritten: the grep finds only itself
local MarketplaceService = game:GetService("MarketplaceService")
local handlers = {}
MarketplaceService.ProcessReceipt = function(receipt)
	local grant = handlers[receipt.ProductId]
	if grant and grant(receipt) then
		return Enum.ProductPurchaseDecision.PurchaseGranted
	end
	return Enum.ProductPurchaseDecision.NotProcessedYet
end
