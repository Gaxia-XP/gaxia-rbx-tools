--! refuse asset_fetch
local id = 1234567
local thing = game:GetObjects("rbxassetid://" .. id)[1]
thing.Parent = workspace
