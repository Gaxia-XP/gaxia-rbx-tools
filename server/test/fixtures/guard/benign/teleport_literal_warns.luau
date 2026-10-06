--! warn teleport
-- a warning, never a refusal: the agent checks the place is the user's own
local TeleportService = game:GetService("TeleportService")
local LOBBY = 1234567
local function toLobby(player: Player)
	TeleportService:TeleportAsync(LOBBY, { player })
end
return toLobby
