--! expect asset_load@3
local InsertService = game:GetService("InsertService")
local model = InsertService:LoadAsset(1234567)
model.Parent = workspace
