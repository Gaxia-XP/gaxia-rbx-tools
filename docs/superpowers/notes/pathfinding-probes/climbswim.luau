-- F5 (climbing) and F6 (swimming) (pathfinding M0, Task 4).
-- `playtest run` on PF-Bench: code = "return 'ok'", this file as client_code, client_timeout_s 90, timeout 120.
-- Geometry is track.luau's: truss at (300, 20, 100) walked into from x = 296; ladders at x = 300 + 12 i,
-- rungs at z = 200, walked into from z = 205; the pool x 480..520, surface y = 20; exit ledges at x 520..528,
-- z = -12, 0, 12, tops 21, 22, 23. Returns a JSON string.
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local HttpService = game:GetService("HttpService")
local player = Players.LocalPlayer
local char = player.Character or player.CharacterAdded:Wait()
local hum = char:WaitForChild("Humanoid")
local root = char:WaitForChild("HumanoidRootPart")
require(player:WaitForChild("PlayerScripts"):WaitForChild("PlayerModule")):GetControls():Disable()
task.wait(1)
local LIFT
do
	local rp = RaycastParams.new()
	rp.FilterType = Enum.RaycastFilterType.Exclude
	rp.FilterDescendantsInstances = { char }
	local hit = workspace:Raycast(root.Position, Vector3.new(0, -20, 0), rp)
	LIFT = hit and (root.Position.Y - hit.Position.Y) or 3
end
local function r2(x)
	return math.round(x * 100) / 100
end
local function placeAt(pos, dir)
	char:PivotTo(CFrame.lookAt(pos, pos + dir))
	root.AssemblyLinearVelocity = Vector3.zero
	hum:Move(Vector3.zero, false)
	task.wait(0.6)
end
-- Drive for `seconds`: the states seen, the highest root y, mean vertical speed while Climbing,
-- and the mean horizontal speed over the last second.
local function drive(dir, seconds, jump)
	local states, top, vys, hs = {}, -math.huge, {}, {}
	local t0 = os.clock()
	local conn = RunService.Heartbeat:Connect(function()
		hum:Move(dir, false)
		if jump then
			hum.Jump = true
		end
		local st = hum:GetState()
		states[st.Name] = true
		top = math.max(top, root.Position.Y)
		local v = root.AssemblyLinearVelocity
		if st == Enum.HumanoidStateType.Climbing then
			table.insert(vys, v.Y)
		end
		if os.clock() - t0 >= seconds - 1 then
			table.insert(hs, Vector3.new(v.X, 0, v.Z).Magnitude)
		end
	end)
	task.wait(seconds)
	conn:Disconnect()
	hum:Move(Vector3.zero, false)
	hum.Jump = false
	local function mean(t)
		local s = 0
		for _, x in t do
			s += x
		end
		return #t > 0 and r2(s / #t) or nil
	end
	local names = {}
	for n in states do
		table.insert(names, n)
	end
	table.sort(names)
	return { states = table.concat(names, ","), top = r2(top), climb_vy = mean(vys), speed = mean(hs) }
end

local out = { rig = hum.RigType.Name, walk = hum.WalkSpeed, lift = r2(LIFT) }

-- F5: the truss.
placeAt(Vector3.new(296, LIFT, 100), Vector3.new(1, 0, 0))
local t = drive(Vector3.new(1, 0, 0), 3)
out.truss = { climbed = string.find(t.states, "Climbing") ~= nil, vy = t.climb_vy, reached = r2(t.top - LIFT) }

-- F5: rung ladders.
local ladders = {}
for i, s in { 0.8, 1.2, 1.6, 2.0, 2.5 } do
	placeAt(Vector3.new(300 + (i - 1) * 12, LIFT, 205), Vector3.new(0, 0, -1))
	local l = drive(Vector3.new(0, 0, -1), 3)
	table.insert(ladders, { s = s, climbed = string.find(l.states, "Climbing") ~= nil, vy = l.climb_vy, reached = r2(l.top - LIFT) })
end
out.ladders = ladders

-- F6: swimming across, then rising with Jump held and with no input.
placeAt(Vector3.new(490, 17, 0), Vector3.new(1, 0, 0))
local sw = drive(Vector3.new(1, 0, 0), 2)
out.swim = { states = sw.states, speed = sw.speed }
placeAt(Vector3.new(500, 8, 10), Vector3.new(1, 0, 0))
local y0 = root.Position.Y
local up = drive(Vector3.zero, 1.5, true)
out.rise_jump = { states = up.states, dy = r2(up.top - y0) }
placeAt(Vector3.new(500, 8, -10), Vector3.new(1, 0, 0))
y0 = root.Position.Y
local idle = drive(Vector3.zero, 1.5, false)
out.rise_idle = { dy = r2(idle.top - y0), y_end = r2(root.Position.Y - y0) }

-- F6: climbing out onto the exit ledges (8 long), with Move only and with Jump held. It stops pushing
-- once over the ledge (x 523) so it doesn't walk off the far end, and counts standing on top at any moment.
local exits = {}
for i, above in { 1, 2, 3 } do
	local z = -12 + (i - 1) * 12
	local row = { above = above }
	for _, jump in { false, true } do
		placeAt(Vector3.new(513, 18.5, z), Vector3.new(1, 0, 0))
		local onTop, t0 = false, os.clock()
		local conn = RunService.Heartbeat:Connect(function()
			local over = root.Position.X >= 523
			hum:Move(if over then Vector3.zero else Vector3.new(1, 0, 0), false)
			hum.Jump = jump and not over
			if root.Position.X > 520.5 and root.Position.Y - LIFT >= 20 + above - 0.3 and hum.FloorMaterial ~= Enum.Material.Air then
				onTop = true
			end
		end)
		repeat
			task.wait(0.1)
		until onTop or os.clock() - t0 > 4
		conn:Disconnect()
		hum:Move(Vector3.zero, false)
		hum.Jump = false
		row[jump and "jump" or "move"] = onTop and r2(os.clock() - t0) or false
	end
	table.insert(exits, row)
end
out.exits = exits

return HttpService:JSONEncode(out)
