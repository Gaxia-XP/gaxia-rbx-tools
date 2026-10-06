--! clean
-- A plain framework loader: requires every ModuleScript in its own folders.
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Framework = require(ReplicatedStorage:WaitForChild("Packages"):WaitForChild("Framework"))
local Signal = require(script.Parent.Signal)

local services = {}
for _, module in ipairs(script.Services:GetChildren()) do
	if module:IsA("ModuleScript") then
		services[module.Name] = require(module)
	end
end

local function loadFolder(folder)
	for _, child in folder:GetDescendants() do
		if child:IsA("ModuleScript") then
			require(child)
		end
	end
end
loadFolder(script.Controllers)

Framework.Started = Signal.new()
Framework.start(services)
