-- F13 (JumpPower against the rise it really gives) (pathfinding M2a, Task 1).
-- `playtest run` on PF-Bench: code = "return 'ok'", this file as client_code, client_timeout 80, timeout 100.
-- Standing jumps at the spawn with ChangeState(Jumping), 3 each: UseJumpPower with JumpPower 30, 50, 75, 100, then
-- JumpHeight 5, 7.2, 10. Per jump: the apex over the standing height, the largest upward speed seen on a frame,
-- and the time back to the take-off height. Returns a JSON string.
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local HttpService = game:GetService("HttpService")
local player = Players.LocalPlayer
local char = player.Character or player.CharacterAdded:Wait()
local hum = char:WaitForChild("Humanoid")
local root = char:WaitForChild("HumanoidRootPart")
require(player:WaitForChild("PlayerScripts"):WaitForChild("PlayerModule")):GetControls():Disable()
task.wait(2)
local function r2(x)
	return math.round(x * 100) / 100
end
local function grounded()
	return hum.FloorMaterial ~= Enum.Material.Air
end
local function jump()
	hum:Move(Vector3.zero, false)
	task.wait(0.8)
	local y0 = root.Position.Y
	local t0 = os.clock()
	local top, vmax, air, done = 0, 0, 0, false
	hum:ChangeState(Enum.HumanoidStateType.Jumping)
	local conn = RunService.Heartbeat:Connect(function()
		local t = os.clock() - t0
		local dy = root.Position.Y - y0
		top = math.max(top, dy)
		vmax = math.max(vmax, root.AssemblyLinearVelocity.Y)
		if t > 0.15 and not done and (dy <= 0.05 or grounded()) then
			air, done = t, true
		end
	end)
	local w = os.clock()
	while not done and os.clock() - w < 5 do
		task.wait()
	end
	conn:Disconnect()
	return top, vmax, air
end
local out = { gravity = workspace.Gravity, rows = {} }
local function row(label)
	local r = { label = label, rise = {}, v = {}, air = {} }
	for _ = 1, 3 do
		local top, vmax, air = jump()
		table.insert(r.rise, r2(top))
		table.insert(r.v, r2(vmax))
		table.insert(r.air, r2(air))
	end
	table.insert(out.rows, r)
end
for _, jp in { 30, 50, 75, 100 } do
	hum.UseJumpPower = true
	hum.JumpPower = jp
	row("power " .. jp)
end
for _, jh in { 5, 7.2, 10 } do
	hum.UseJumpPower = false
	hum.JumpHeight = jh
	row("height " .. jh)
end
return HttpService:JSONEncode(out)
