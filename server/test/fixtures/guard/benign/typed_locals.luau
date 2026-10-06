--!strict
local ServerScriptService = game:GetService("ServerScriptService")
local services: Folder = ServerScriptService.Services
const Shared: Folder = script.Parent.Shared
for _, m: Instance in services:GetChildren() do
	if m:IsA("ModuleScript") then
		require(m)
	end
end
local Util = require(Shared.Util)
return Util
