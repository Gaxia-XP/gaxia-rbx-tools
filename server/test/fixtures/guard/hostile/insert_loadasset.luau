--! refuse asset_fetch
local InsertService = game:GetService("InsertService")
local id = script:GetAttribute("Model")
local model = InsertService:LoadAsset(id)
model.Parent = workspace
