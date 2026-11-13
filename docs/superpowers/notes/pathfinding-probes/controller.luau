-- controller.luau (pathfinding M0, Task 3, F9): does Humanoid:Move drive a ControllerManager character?
-- Part 1, `script run` on PF-Bench: an R15 StarterCharacter whose Humanoid has EvaluateStateMachine off
-- and a ControllerManager with a GroundController, an AirController and a Floor ControllerPartSensor.
local StarterPlayer = game:GetService("StarterPlayer")
local Players = game:GetService("Players")
if StarterPlayer:FindFirstChild("StarterCharacter") then
	return { error = "a StarterCharacter already exists; not touching it" }
end
local model = Players:CreateHumanoidModelFromDescription(Instance.new("HumanoidDescription"), Enum.HumanoidRigType.R15)
model.Name = "StarterCharacter"
local hum = model:FindFirstChildOfClass("Humanoid")
local root = model:FindFirstChild("HumanoidRootPart")
hum.EvaluateStateMachine = false
local cm = Instance.new("ControllerManager")
local ground = Instance.new("GroundController")
ground.GroundOffset = hum.HipHeight
ground.Parent = cm
Instance.new("AirController").Parent = cm
local sensor = Instance.new("ControllerPartSensor")
sensor.Name = "GroundSensor"
sensor.SensorMode = Enum.SensorMode.Floor
sensor.SearchDistance = hum.HipHeight + 1
sensor.Parent = root
cm.RootPart = root
cm.GroundSensor = sensor
cm.BaseMoveSpeed = 16
cm.ActiveController = ground
cm.Parent = model
model.Parent = StarterPlayer
return { cm = true, hip = hum.HipHeight }

--[==[ Part 2, `playtest run` client_code (code = "return 'ok'"):
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local HttpService = game:GetService("HttpService")
local player = Players.LocalPlayer
local char = player.Character or player.CharacterAdded:Wait()
local hum = char:WaitForChild("Humanoid")
local root = char:WaitForChild("HumanoidRootPart")
require(player:WaitForChild("PlayerScripts"):WaitForChild("PlayerModule")):GetControls():Disable()
local cm = char:WaitForChild("ControllerManager", 5) -- it reaches the client later than the parts
task.wait(1)
local out = { has_cm = cm ~= nil }
if cm then
	local p0 = root.Position
	local conn = RunService.Heartbeat:Connect(function() hum:Move(Vector3.new(1, 0, 0), false) end)
	task.wait(1)
	conn:Disconnect()
	out.humanoid_move_dx = root.Position.X - p0.X
	out.cm_dir_after_move = cm.MovingDirection.Magnitude
	hum:Move(Vector3.zero, false)
	task.wait(0.3)
	p0 = root.Position
	conn = RunService.Heartbeat:Connect(function() cm.MovingDirection = Vector3.new(1, 0, 0) end)
	task.wait(1)
	conn:Disconnect()
	cm.MovingDirection = Vector3.zero
	out.cm_moving_direction_dx = root.Position.X - p0.X
end
return HttpService:JSONEncode(out)

Part 3, `script run`: remove it.
local sc = game:GetService("StarterPlayer"):FindFirstChild("StarterCharacter")
if sc and sc:FindFirstChildOfClass("ControllerManager") then sc:Destroy() end
return game:GetService("StarterPlayer"):FindFirstChild("StarterCharacter") == nil
]==]
