-- No issues (client half): fires behind client role checks whose server
-- handlers check again or only read, fires after purchase prompts whose
-- handlers grant nothing or check the pass, and an ungated report.
local MarketplaceService = game:GetService("MarketplaceService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Remotes = ReplicatedStorage:WaitForChild("Remotes")
local DEVS = { 123456, 1234567 }
local localPlayer = Players.LocalPlayer

if table.find(DEVS, localPlayer.UserId) then
	Remotes.AdminCommand:FireServer("Someone")
end

if localPlayer:GetAttribute("IsVIP") then
	Remotes.VipEmote:FireServer()
end

if localPlayer.UserId == game.CreatorId then
	print(Remotes.GetServerInfo:InvokeServer())
end

MarketplaceService.PromptProductPurchaseFinished:Connect(function()
	Remotes.PromptClosed:FireServer()
end)

MarketplaceService.PromptGamePassPurchaseFinished:Connect(function(player, passId, bought)
	if bought then
		Remotes.CheckGamePass:FireServer(passId)
	end
end)

Remotes.AntiCheatReport:FireServer("speed")
Remotes.EquipStaff:FireServer("Staff")
