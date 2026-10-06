local TeleportService = game:GetService("TeleportService")
local Players = game:GetService("Players")
local function rejoin(player: Player)
	TeleportService:TeleportAsync(game.PlaceId, { player })
end
Players.PlayerAdded:Connect(rejoin)
