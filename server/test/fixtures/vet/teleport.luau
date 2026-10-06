--! expect teleport@2 teleport@4
local TeleportService = game:GetService("TeleportService")
return function(placeId, player)
	TeleportService:Teleport(placeId, player)
end
