-- D1 (second owner): this assignment replaces the other script's, or the other way round.
local MarketplaceService = game:GetService("MarketplaceService")
local Players = game:GetService("Players")

local VIP_TAG = 1234567

local function onReceipt(receiptInfo)
	local player = Players:GetPlayerByUserId(receiptInfo.PlayerId)
	if not player or receiptInfo.ProductId ~= VIP_TAG then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	player:SetAttribute("VipTag", true)
	return Enum.ProductPurchaseDecision.PurchaseGranted
end

MarketplaceService.ProcessReceipt = onReceipt
