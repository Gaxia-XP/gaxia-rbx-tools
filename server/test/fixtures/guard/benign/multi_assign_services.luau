-- a service header that gets two services in one line
local ReplicatedStorage, Players = game:GetService("ReplicatedStorage"), game:GetService("Players")
local Util = require(ReplicatedStorage.Util)
Players.PlayerAdded:Connect(Util.onJoin)
