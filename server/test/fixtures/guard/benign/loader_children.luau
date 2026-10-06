-- every ModuleScript in a folder of the place, by loop variable
local folder = script.Parent.Modules
for _, m in folder:GetChildren() do
	require(m)
end
