local MarketplaceService = game:GetService("MarketplaceService")
local Players = game:GetService("Players")
local VIP_PASS = 0
Players.PlayerAdded:Connect(function(player)
	if VIP_PASS == 0 then
		return
	end
	local ok, owns = pcall(MarketplaceService.UserOwnsGamePassAsync, MarketplaceService, player.UserId, VIP_PASS)
	if ok and owns then
		player:SetAttribute("VIP", true)
	end
end)
