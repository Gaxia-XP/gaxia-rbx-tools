-- No issues: the number is typed, floored and range-checked before the loop and the stat.
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local BuyPotions = ReplicatedStorage.Remotes.BuyPotions
local PRICE = 25

BuyPotions.OnServerEvent:Connect(function(player, amount)
	if typeof(amount) ~= "number" then
		return
	end
	amount = math.floor(amount)
	if amount < 1 or amount > 10 then
		return
	end
	local leaderstats = player:FindFirstChild("leaderstats")
	local coins = leaderstats and leaderstats:FindFirstChild("Coins")
	if not coins or not coins:IsA("IntValue") or coins.Value < amount * PRICE then
		return
	end
	coins.Value -= amount * PRICE
	local potions = player:GetAttribute("Potions") or 0
	for _ = 1, amount do
		potions += 1
	end
	player:SetAttribute("Potions", potions)
end)
