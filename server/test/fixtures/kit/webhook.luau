local HttpService = game:GetService("HttpService")
local WEBHOOK = "https://discord.com/api/webhooks/123456/fixture-token"
local MIRROR = "discord.com/api/webhooks/1234567/fixture-token"

game.Players.PlayerAdded:Connect(function(player)
	HttpService:PostAsync(WEBHOOK, HttpService:JSONEncode({ content = player.Name }))
end)
