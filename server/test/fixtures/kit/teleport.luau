local TeleportService = game:GetService("TeleportService")

local function sendToArena(player)
	TeleportService:TeleportAsync(1234567, { player })
end

return sendToArena
