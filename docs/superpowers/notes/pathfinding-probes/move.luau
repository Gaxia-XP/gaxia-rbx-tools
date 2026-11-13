-- F2 (Humanoid:Move speed) and F3 (jumps with the controls off, air steering) (pathfinding M0, Task 3).
-- `playtest run` on PF-Bench: code = "return 'ok'", this file as client_code, client_timeout_s 90, timeout 120.
-- Needs Workspace.PF_Probe from track.luau (the runway starts at floor point (-290, 1, 0), facing +x).
-- Returns a JSON string (the client report is cut at 2,000 characters).
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local HttpService = game:GetService("HttpService")
local player = Players.LocalPlayer
local char = player.Character or player.CharacterAdded:Wait()
local hum = char:WaitForChild("Humanoid")
local root = char:WaitForChild("HumanoidRootPart")
require(player:WaitForChild("PlayerScripts"):WaitForChild("PlayerModule")):GetControls():Disable()

local START = Vector3.new(-290, 1, 0)
local FWD = Vector3.new(1, 0, 0)
local function r2(x)
	return math.round(x * 100) / 100
end
local function place(floorPoint, dir)
	local pos = floorPoint + Vector3.new(0, hum.HipHeight + root.Size.Y / 2, 0)
	char:PivotTo(CFrame.lookAt(pos, pos + dir))
	root.AssemblyLinearVelocity = Vector3.zero
	hum:Move(Vector3.zero, false)
	task.wait(0.6)
end
local function hspeed()
	local v = root.AssemblyLinearVelocity
	return Vector3.new(v.X, 0, v.Z).Magnitude
end
local function grounded()
	return hum.FloorMaterial ~= Enum.Material.Air
end
-- Drive with `dir` every frame for `seconds`; returns { {t, speed} } from the first frame.
local function drive(dir, seconds)
	local samples = {}
	local t0 = os.clock()
	local conn = RunService.Heartbeat:Connect(function()
		hum:Move(dir, false)
		table.insert(samples, { os.clock() - t0, hspeed() })
	end)
	task.wait(seconds)
	conn:Disconnect()
	return samples
end
local function meanFrom(samples, tFrom)
	local sum, n = 0, 0
	for _, s in samples do
		if s[1] >= tFrom then
			sum += s[2]
			n += 1
		end
	end
	return n > 0 and sum / n or 0
end
local function at(samples, times)
	local out, i = {}, 1
	for _, s in samples do
		if i <= #times and s[1] >= times[i] then
			out[i] = r2(s[2])
			i += 1
		end
	end
	return out
end
local function waitTakeoff()
	local t = os.clock()
	while root.AssemblyLinearVelocity.Y < 1 and os.clock() - t < 0.5 do
		RunService.Heartbeat:Wait()
	end
	return os.clock()
end

local f2, f3 = {}, {}
f2.walk_speed, f2.hip_height, f2.rig = hum.WalkSpeed, r2(hum.HipHeight), hum.RigType.Name
f3.jump_height, f3.use_jump_power, f3.gravity = r2(hum.JumpHeight), hum.UseJumpPower, r2(workspace.Gravity)

-- F2: magnitude 1 from standing, then the stop, then magnitude 0.5.
place(START, FWD)
local s1 = drive(FWD, 2.0)
local steady = meanFrom(s1, 1.0)
f2.speed_1 = r2(steady)
for _, s in s1 do
	if s[2] >= 0.95 * steady then
		f2.t95 = r2(s[1])
		break
	end
end
f2.curve_1 = at(s1, { 0.02, 0.05, 0.1, 0.15, 0.2, 0.3 })
local stop = drive(Vector3.zero, 1.0)
for _, s in stop do
	if s[2] < 0.05 * steady then
		f2.stop_s = r2(s[1])
		break
	end
end
place(START, FWD)
f2.speed_half = r2(meanFrom(drive(FWD * 0.5, 1.5), 0.75))

-- F3: Jump = true with the controls off.
place(START, FWD)
do
	local y0 = root.Position.Y
	hum.Jump = true
	local top, t = y0, os.clock()
	while os.clock() - t < 1.2 do
		top = math.max(top, root.Position.Y)
		RunService.Heartbeat:Wait()
	end
	f3.jump_prop_rise = r2(top - y0)
end

-- F3: ChangeState(Jumping) x10 on flat ground.
do
	local jumps, peaks, apexes = 0, {}, {}
	for _ = 1, 10 do
		local w = os.clock()
		while not grounded() and os.clock() - w < 2 do
			RunService.Heartbeat:Wait()
		end
		task.wait(0.15)
		local yb = root.Position.Y
		hum:ChangeState(Enum.HumanoidStateType.Jumping)
		local peakV, top, ts = 0, yb, os.clock()
		while os.clock() - ts < 1.3 do
			RunService.Heartbeat:Wait()
			peakV = math.max(peakV, root.AssemblyLinearVelocity.Y)
			top = math.max(top, root.Position.Y)
			if os.clock() - ts > 0.2 and grounded() then
				break
			end
		end
		if top - yb > 3 then
			jumps += 1
		end
		table.insert(peaks, r2(peakV))
		table.insert(apexes, r2(top - yb))
	end
	f3.changestate_jumps = jumps
	f3.peak_vy = peaks
	f3.apex = apexes
	f3.v0_expected = r2(math.sqrt(2 * workspace.Gravity * hum.JumpHeight))
end

-- Least-squares slope of v over t for the samples with lo < v < hi (studs/s^2).
local function slope(log, lo, hi)
	local n, st, sv, stt, stv = 0, 0, 0, 0, 0
	for _, s in log do
		if s[2] > lo and s[2] < hi then
			n += 1
			st += s[1]
			sv += s[2]
			stt += s[1] * s[1]
			stv += s[1] * s[2]
		end
	end
	if n < 2 then
		return nil, n
	end
	return r2((n * stv - st * sv) / (n * stt - st * st)), n
end

-- F3: steering sideways (+z) from a standing jump, from 0.05 s after take-off. Every frame is logged.
place(START, FWD)
do
	hum:ChangeState(Enum.HumanoidStateType.Jumping)
	local tTake = waitTakeoff()
	local log, t95 = {}, nil
	local W = hum.WalkSpeed
	local conn = RunService.Heartbeat:Connect(function()
		local t = os.clock() - tTake
		if t >= 0.05 then
			hum:Move(Vector3.new(0, 0, 1), false)
			local vz = root.AssemblyLinearVelocity.Z
			table.insert(log, { t - 0.05, vz })
			if not t95 and vz >= 0.95 * W then
				t95 = t - 0.05
			end
		end
	end)
	local w = os.clock()
	repeat
		RunService.Heartbeat:Wait()
	until (os.clock() - w > 0.2 and grounded()) or os.clock() - w > 1.5
	conn:Disconnect()
	f3.air_side_accel, f3.air_side_frames = slope(log, 0.1 * W, 0.9 * W)
	f3.air_side_t95 = t95 and r2(t95)
	local firstT = {}
	for i = 1, math.min(6, #log) do
		firstT[i] = { r2(log[i][1]), r2(log[i][2]) }
	end
	f3.air_side_first = firstT
end

-- F3: braking at the apex of a running jump (Move backwards from the apex). Every frame is logged.
place(START, FWD)
do
	local phase, tApex, log, tZero = "run", nil, {}, nil
	local conn = RunService.Heartbeat:Connect(function()
		local v = root.AssemblyLinearVelocity
		if phase == "brake" then
			hum:Move(-FWD, false)
			local t = os.clock() - tApex
			table.insert(log, { t, v.X })
			if not tZero and v.X <= 0 then
				tZero = t
			end
		else
			hum:Move(FWD, false)
			if phase == "air" and v.Y <= 0 then
				phase, tApex = "brake", os.clock()
			end
		end
	end)
	task.wait(1.0)
	f3.run_speed_before = r2(hspeed())
	hum:ChangeState(Enum.HumanoidStateType.Jumping)
	waitTakeoff()
	phase = "air"
	local w = os.clock()
	repeat
		RunService.Heartbeat:Wait()
	until (os.clock() - w > 0.2 and grounded()) or os.clock() - w > 1.5
	conn:Disconnect()
	local W = hum.WalkSpeed
	local decel, frames = slope(log, -0.9 * W, 0.9 * W)
	f3.air_brake_accel, f3.air_brake_frames = decel, frames
	f3.air_brake_t_to_zero = tZero and r2(tZero)
end
hum:Move(Vector3.zero, false)

-- Frame timing over a second, so the per-frame numbers above can be read.
do
	local dts, t = {}, os.clock()
	local conn = RunService.Heartbeat:Connect(function(dt)
		table.insert(dts, dt)
	end)
	task.wait(1.0)
	conn:Disconnect()
	local sum, mx = 0, 0
	for _, dt in dts do
		sum += dt
		mx = math.max(mx, dt)
	end
	f3.heartbeat = { frames = #dts, mean_dt = r2(sum / math.max(1, #dts) * 1000) / 1000, max_dt = r2(mx * 1000) / 1000, secs = r2(os.clock() - t) }
end

return HttpService:JSONEncode({ F2 = f2, F3 = f3 })
