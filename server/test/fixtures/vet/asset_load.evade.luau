--! expect asset_load@2 asset_load@3
local objects = game : GetObjects("rbxassetid://1234567")
local other = game:GetService("AssetService")  :  LoadAssetAsync(7654321)
print(#objects, other)
