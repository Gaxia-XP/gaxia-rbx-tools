--! expect hardcoded_id@3
local MarketplaceService = game:GetService("MarketplaceService")
local GAMEPASS_ID = 1234567
local function hasPass(player)
	return MarketplaceService:UserOwnsGamePassAsync(player.UserId, GAMEPASS_ID)
end
return hasPass
