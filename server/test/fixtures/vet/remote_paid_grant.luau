--! expect remote_paid_grant@12
local MarketplaceService = game:GetService("MarketplaceService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local function grantCoins(player, n)
	player.leaderstats.Coins.Value += n
end
MarketplaceService.ProcessReceipt = function(info)
	grantCoins(game:GetService("Players"):GetPlayerByUserId(info.PlayerId), 100)
	return Enum.ProductPurchaseDecision.PurchaseGranted
end
ReplicatedStorage.Claim.OnServerEvent:Connect(function(player)
	grantCoins(player, 100)
end)
