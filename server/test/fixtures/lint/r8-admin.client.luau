-- R8 (client half): only admins see the button fire, but that check lives on the client.
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local SetStat = ReplicatedStorage:WaitForChild("Remotes"):WaitForChild("SetStat") :: RemoteEvent
local ADMIN_IDS = { 123456, 1234567 }
local localPlayer = Players.LocalPlayer
local button = script.Parent :: TextButton

button.Activated:Connect(function()
	if table.find(ADMIN_IDS, localPlayer.UserId) then
		SetStat:FireServer("Coins", 1000)
	end
end)
