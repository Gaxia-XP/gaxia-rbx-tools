--! expect remote_paid_grant@9
local MarketplaceService = game:GetService("MarketplaceService")
local Shop = require(script.Parent.Shop)
local function onReceipt(info)
	Shop.Give(info.PlayerId, "Sword")
	return Enum.ProductPurchaseDecision.PurchaseGranted
end
local function onClaim(player)
	Shop.Give(player.UserId, "Sword")
end
MarketplaceService.ProcessReceipt = onReceipt
script.Parent.Claim.OnServerEvent:Connect(onClaim)
