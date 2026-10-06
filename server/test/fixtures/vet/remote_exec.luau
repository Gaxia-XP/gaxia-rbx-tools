--! expect remote_exec@4
local remote = game:GetService("ReplicatedStorage"):WaitForChild("Run")
remote.OnServerEvent:Connect(function(player, code)
	loadstring(code)()
end)
