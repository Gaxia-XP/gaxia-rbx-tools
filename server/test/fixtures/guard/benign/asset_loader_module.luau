-- the game's own loader, named like InsertService's method
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local AssetLoader = {}
function AssetLoader.LoadAsset(name: string): Model
	return ReplicatedStorage.Assets[name]:Clone()
end
local tree = AssetLoader.LoadAsset("Tree")
tree.Parent = workspace
return AssetLoader
