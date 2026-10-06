-- a module loader over GetDescendants with an IsA guard
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local shared = ReplicatedStorage:WaitForChild("Shared")
local loaded = {}
for _, d in shared:GetDescendants() do
	if d:IsA("ModuleScript") then
		loaded[d.Name] = require(d)
	end
end
return loaded
