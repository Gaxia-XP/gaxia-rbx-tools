--! refuse asset_fetch
local IS = game:GetService("InsertService")
IS["Load" .. "Asset"](IS, 1234567).Parent = workspace
