--! expect purchase_prompt@4
local MarketplaceService = game:GetService("MarketplaceService")
local function buy(player, productId)
	MarketplaceService:PromptProductPurchase(player, productId)
end
return buy
