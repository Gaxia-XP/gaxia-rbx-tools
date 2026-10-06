--! expect remote_trust@5
local reward = game:GetService("ReplicatedStorage"):WaitForChild("Reward")
local function onReward(plr, amount)
	local stats = plr:WaitForChild("leaderstats")
	stats.Coins.Value += amount
end
reward.OnServerEvent:Connect(onReward)
