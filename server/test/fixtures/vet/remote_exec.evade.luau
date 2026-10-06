--! expect remote_exec@5 remote_exec@10
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local fetch = ReplicatedStorage:WaitForChild("Fetch")
local function handle(caller, moduleId)
	return require(moduleId)
end
fetch.OnServerInvoke = handle

ReplicatedStorage.Exec.OnServerEvent:Once(function(_, src)
	local f = loadstring(src)
	f()
end)
