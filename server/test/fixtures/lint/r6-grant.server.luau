-- R6: a reward handler with no per-player cooldown.
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local ClaimReward = ReplicatedStorage.Remotes.ClaimReward

ClaimReward.OnServerEvent:Connect(function(player)
	local leaderstats = player:FindFirstChild("leaderstats")
	local gems = leaderstats and leaderstats:FindFirstChild("Gems")
	if gems and gems:IsA("IntValue") then
		gems.Value += 10
	end
end)
