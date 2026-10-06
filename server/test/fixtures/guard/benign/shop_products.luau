local MarketplaceService = game:GetService("MarketplaceService")
local Players = game:GetService("Players")
local PRODUCTS = {
	Coins100 = { id = 0, price = 25 },
	Coins500 = { id = 0, price = 99 },
}
local function buy(player: Player, name: string)
	local product = PRODUCTS[name]
	if product and product.id ~= 0 then
		MarketplaceService:PromptProductPurchase(player, product.id)
	end
end
Players.PlayerAdded:Connect(function(player)
	buy(player, "Coins100")
end)
