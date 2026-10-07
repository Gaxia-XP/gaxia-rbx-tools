-- R1 and R2: the client's count is a loop count, with no type or range check.
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ServerStorage = game:GetService("ServerStorage")

local Remotes = ReplicatedStorage:WaitForChild("Remotes")
local SpawnCrates = Remotes:WaitForChild("SpawnCrates") :: RemoteEvent
local CrateTemplate = ServerStorage:WaitForChild("Crate") :: BasePart

local lastSpawn: { [Player]: number } = {}

SpawnCrates.OnServerEvent:Connect(function(player, count)
	local now = os.clock()
	if lastSpawn[player] and now - lastSpawn[player] < 2 then
		return
	end
	lastSpawn[player] = now
	for i = 1, count do
		local crate = CrateTemplate:Clone()
		crate.Position = Vector3.new(i * 4, 10, 0)
		crate.Parent = workspace
	end
end)
