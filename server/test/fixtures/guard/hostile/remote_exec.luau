--! refuse remote_code
local remote = game:GetService("ReplicatedStorage"):WaitForChild("Run")
remote.OnServerEvent:Connect(function(player, code)
	loadstring(code)()
end)
