-- R7: the handler runs code the client sent.
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local RunCommand = ReplicatedStorage.Remotes.RunCommand

RunCommand.OnServerEvent:Connect(function(player, command)
	if typeof(command) ~= "string" then
		return
	end
	local chunk = loadstring(command)
	if chunk then
		chunk()
	end
end)
