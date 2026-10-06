-- a places table, and a teleport back to this place
local TeleportService = game:GetService("TeleportService")
local Lobby = { PlaceId = 1234567 }
local function rejoin(player: Player)
	TeleportService:TeleportAsync(game.PlaceId, { player })
end
return { Lobby = Lobby, rejoin = rejoin }
