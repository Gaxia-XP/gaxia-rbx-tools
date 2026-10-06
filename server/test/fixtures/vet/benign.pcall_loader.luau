--! clean
-- A loader that isolates each module's failure: pcall(require, module) in a
-- loop over GetChildren, task.spawn(require, child) behind an IsA check, and
-- after an early `continue` for anything that isn't a ModuleScript.
local ServerScriptService = game:GetService("ServerScriptService")
local Services = ServerScriptService:WaitForChild("Services")

for _, module in Services:GetChildren() do
	local ok, err = pcall(require, module)
	if not ok then
		warn(module.Name, err)
	end
end

local children = script.Parent.Controllers:GetDescendants()
for _, child in ipairs(children) do
	if child:IsA("ModuleScript") and child.Name ~= "Template" then
		task.spawn(require, child)
	end
end

local function loadOne(target)
	if target:IsA("ModuleScript") then
		return pcall(require, target)
	end
	return false
end
local function loadAll(list)
	for _, item in list do
		if not item:IsA("ModuleScript") then
			continue
		end
		pcall(require, item)
	end
end
return { loadOne, loadAll }
