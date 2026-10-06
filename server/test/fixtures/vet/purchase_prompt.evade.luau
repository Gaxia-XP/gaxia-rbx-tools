--! expect purchase_prompt@3
local MS = game:GetService("MarketplaceService")
local prompt = MS.PromptPurchase
return function(player, assetId)
	prompt(MS, player, assetId)
end
