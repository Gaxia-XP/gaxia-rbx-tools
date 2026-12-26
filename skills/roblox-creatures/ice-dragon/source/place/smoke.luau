local RS = game:GetService("ReplicatedStorage")
local t0 = os.clock()
local Preview = require(RS.IceDragonPreview)
local model, textures = Preview.build()
print("built in", os.clock() - t0, #model:GetDescendants())
for k in textures do print("tex", k) end
model:PivotTo(CFrame.new(0, 5, 0))
model.Parent = workspace
print(model.Dragon.Size, model.Dragon.Position, model.Dragon.HasSkinnedMesh)
local ok, err = pcall(function()
	local IceDragon = require(RS.IceDragon)
	local d = IceDragon.new(model, textures, RS.IceDragonPreview:FindFirstChild("Crystal"))
	for n, t in d.tracks do print(n, t.Length, t.Looped, t.Priority.Name) end
	d:play("Roar")
	return true
end)
print("controller", ok, err)
