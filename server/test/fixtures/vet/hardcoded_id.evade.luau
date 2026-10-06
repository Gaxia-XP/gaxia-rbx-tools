--! expect hardcoded_id@4
local TeleportService = game:GetService("TeleportService")
game:GetService("Players").PlayerAdded:Connect(function(player)
	TeleportService:TeleportAsync(9876543, { player })
end)
