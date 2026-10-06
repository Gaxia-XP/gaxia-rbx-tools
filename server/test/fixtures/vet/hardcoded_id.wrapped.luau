--! expect hardcoded_id@6 hardcoded_id@12
--! absent foreign_id
-- Ids that reach a teleport or a purchase through a wrapper or a re-binding.
local TeleportService = game:GetService("TeleportService")
local MarketplaceService = game:GetService("MarketplaceService")
local LOBBY_PLACE_ID = 9876543
local function teleportWithRetry(placeId, players)
	return pcall(TeleportService.TeleportAsync, TeleportService, placeId, players)
end
local Config = {}
local passId
Config.VIP_PASS_ID = 3456789
passId = Config.VIP_PASS_ID
game:GetService("Players").PlayerAdded:Connect(function(player)
	MarketplaceService:PromptGamePassPurchase(player, passId)
	teleportWithRetry(LOBBY_PLACE_ID, { player })
end)
