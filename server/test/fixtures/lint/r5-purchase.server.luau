-- R5 (server half): the grant trusts the client's word that it paid.
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local GrantCoins = ReplicatedStorage.Remotes.GrantCoins

GrantCoins.OnServerEvent:Connect(function(player)
	local leaderstats = player:FindFirstChild("leaderstats")
	local coins = leaderstats and leaderstats:FindFirstChild("Coins")
	if coins and coins:IsA("IntValue") then
		coins.Value += 500
	end
end)
