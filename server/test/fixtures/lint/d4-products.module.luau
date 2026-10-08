-- D4 (the module delegated to): its last branch grants whatever product it was given.
local Players = game:GetService("Players")

local Products = {}

local DOUBLE_JUMP = 123456

function Products.handle(receiptInfo)
	local player = Players:GetPlayerByUserId(receiptInfo.PlayerId)
	if not player then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	if receiptInfo.ProductId == DOUBLE_JUMP then
		player:SetAttribute("DoubleJump", true)
		return Enum.ProductPurchaseDecision.PurchaseGranted
	else
		warn("unknown product", receiptInfo.ProductId)
		return Enum.ProductPurchaseDecision.PurchaseGranted
	end
end

return Products
