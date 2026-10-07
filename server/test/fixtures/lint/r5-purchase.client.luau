-- R5 (client half): the client fires the grant remote once the purchase prompt closes.
local MarketplaceService = game:GetService("MarketplaceService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local GrantCoins = ReplicatedStorage:WaitForChild("Remotes"):WaitForChild("GrantCoins") :: RemoteEvent
local COINS_PRODUCT = 1234567

MarketplaceService.PromptProductPurchaseFinished:Connect(function(userId, productId, purchased)
	if purchased and productId == COINS_PRODUCT then
		GrantCoins:FireServer()
	end
end)
