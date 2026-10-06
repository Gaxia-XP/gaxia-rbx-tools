local RunService = game:GetService("RunService")
local ServerStorage = game:GetService("ServerStorage")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local root = if RunService:IsServer() then ServerStorage else ReplicatedStorage
return require(root.Config)
