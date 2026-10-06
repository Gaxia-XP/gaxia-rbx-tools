--! expect env_check@3
local RunService = game:GetService("RunService")
if RunService:IsStudio() then
	return
end
print("live")
