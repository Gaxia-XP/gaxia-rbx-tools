-- a loader that keeps the children in a local first
local modules = script.Modules:GetChildren()
for _, m in modules do
	require(m)
end
local controllers = script.Controllers:GetDescendants()
for _, c in ipairs(controllers) do
	if c:IsA("ModuleScript") then
		require(c)
	end
end
print(#modules, "modules")
