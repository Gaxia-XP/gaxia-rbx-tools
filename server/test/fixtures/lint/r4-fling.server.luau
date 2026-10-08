-- R4: the client names the player to fling, and the server never asks whether it may.
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Fling = ReplicatedStorage.Remotes.Fling

Fling.OnServerEvent:Connect(function(player, target)
	if typeof(target) ~= "Instance" or not target:IsA("Player") then
		return
	end
	local character = target.Character
	if not character then
		return
	end
	local root = character:FindFirstChild("HumanoidRootPart")
	if root and root:IsA("BasePart") then
		root:ApplyImpulse(Vector3.new(0, 5000, 0))
	end
end)
