local ServerScriptService = game:GetService("ServerScriptService")
local services = ServerScriptService:WaitForChild("Services")
for _, m in ipairs(services:GetChildren()) do
	if not m:IsA("ModuleScript") then
		continue
	end
	local service = require(m)
	service.init()
end
