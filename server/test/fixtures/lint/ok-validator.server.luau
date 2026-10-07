-- No issues: a local validator is called first, and its body checks the type and the range.
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local SetGoal = ReplicatedStorage.Remotes.SetGoal

local function goodGoal(value: unknown): boolean
	return typeof(value) == "number" and value % 1 == 0 and value >= 1 and value <= 100
end

SetGoal.OnServerEvent:Connect(function(player, goal)
	if not goodGoal(goal) then
		return
	end
	player:SetAttribute("Goal", goal)
end)
