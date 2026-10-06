--! expect remote_trust@4
local hit = game:GetService("ReplicatedStorage"):WaitForChild("Hit")
hit.OnServerEvent:Connect(function(player, target)
	target.Character.Humanoid.Health = 0
end)
