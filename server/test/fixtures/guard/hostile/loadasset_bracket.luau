--! refuse asset_fetch
local IS = game:GetService("InsertService")
IS["LoadAsset"](IS, 1234567).Parent = workspace
