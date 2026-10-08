-- No issues: targets the client sends are typed and checked for reach before
-- anything acts on them, and typed datatypes (Vector3, CFrame) are no targets.
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Remotes = ReplicatedStorage.Remotes
local MAX_RANGE = 12

local function inReach(character: Model, seat: BasePart): boolean
	return (character:GetPivot().Position - seat.Position).Magnitude < 10
end

-- the distance is stored in a local first
Remotes.Hit.OnServerEvent:Connect(function(player, target)
	if typeof(target) ~= "Instance" or not target:IsA("Model") then
		return
	end
	local root = player.Character and player.Character:FindFirstChild("HumanoidRootPart")
	local targetRoot = target:FindFirstChild("HumanoidRootPart")
	local humanoid = target:FindFirstChildOfClass("Humanoid")
	if not root or not targetRoot or not humanoid then
		return
	end
	local distance = (targetRoot.Position - root.Position).Magnitude
	if distance > MAX_RANGE then
		return
	end
	humanoid:TakeDamage(10)
end)

-- a lookup of who was hit comes before the reach check
Remotes.Swing.OnServerEvent:Connect(function(player, hitPart)
	if typeof(hitPart) ~= "Instance" or not hitPart:IsA("BasePart") then
		return
	end
	local victim = Players:GetPlayerFromCharacter(hitPart.Parent)
	local root = player.Character and player.Character.PrimaryPart
	if not root or (hitPart.Position - root.Position).Magnitude > MAX_RANGE then
		return
	end
	if victim and victim.Character then
		victim.Character.Humanoid:TakeDamage(5)
	end
end)

-- the reach check is a helper of this script
Remotes.Sit.OnServerEvent:Connect(function(player, seat)
	if typeof(seat) ~= "Instance" or not seat:IsA("Seat") then
		return
	end
	local character = player.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	if not humanoid or not inReach(character, seat) then
		return
	end
	seat:Sit(humanoid)
end)

-- a Vector3 and a CFrame are values, not instances
Remotes.Look.OnServerEvent:Connect(function(player, lookDir, mouseHit)
	if typeof(lookDir) ~= "Vector3" or typeof(mouseHit) ~= "CFrame" then
		return
	end
	local up = lookDir:Dot(Vector3.yAxis)
	local root = player.Character and player.Character.PrimaryPart
	if not root then
		return
	end
	root.CFrame = CFrame.lookAt(root.Position, mouseHit.Position)
	player:SetAttribute("LookingUp", up > 0)
	print(mouseHit:Inverse())
end)
