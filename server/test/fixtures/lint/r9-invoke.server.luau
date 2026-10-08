-- R9: the server waits on a client's answer.
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local AskReady = ReplicatedStorage.Remotes.AskReady :: RemoteFunction

Players.PlayerAdded:Connect(function(player)
	local ready = AskReady:InvokeClient(player)
	print(player.Name, ready)
end)
