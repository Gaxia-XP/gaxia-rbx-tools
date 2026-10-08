-- D13 (the prompts): two products are sold here.
local MarketplaceService = game:GetService("MarketplaceService")
local Players = game:GetService("Players")

local player = Players.LocalPlayer
local Products = require(game:GetService("ReplicatedStorage").Products)

script.Parent.BuyCoins.Activated:Connect(function()
	MarketplaceService:PromptProductPurchase(player, Products.Coins)
end)

script.Parent.BuySkip.Activated:Connect(function()
	MarketplaceService:PromptProductPurchase(player, 1234567)
end)
