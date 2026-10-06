-- a big number in the teleport data is not a place id
local TeleportService = game:GetService("TeleportService")
local function rejoin(player: Player)
	TeleportService:Teleport(game.PlaceId, player, { coins = 1500000 })
end
return rejoin
