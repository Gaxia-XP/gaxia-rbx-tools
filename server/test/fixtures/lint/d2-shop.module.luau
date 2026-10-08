-- D2 (module): assigns ProcessReceipt when started. Its context is that of the scripts that require it.
local MarketplaceService = game:GetService("MarketplaceService")
local Players = game:GetService("Players")

local Shop = {}

local SPEED_COIL = 123456

function Shop.start()
	MarketplaceService.ProcessReceipt = function(receiptInfo)
		local player = Players:GetPlayerByUserId(receiptInfo.PlayerId)
		if not player or receiptInfo.ProductId ~= SPEED_COIL then
			return Enum.ProductPurchaseDecision.NotProcessedYet
		end
		player:SetAttribute("SpeedCoil", true)
		return Enum.ProductPurchaseDecision.PurchaseGranted
	end
end

return Shop
