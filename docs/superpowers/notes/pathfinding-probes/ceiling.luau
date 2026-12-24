-- F12 (a full jump under a ceiling) (pathfinding M2a, Task 1).
-- `playtest run` on PF-Bench: ceiling-track.luau as `code`, this file as client_code, client_timeout 100, timeout 130.
-- With the default controls off, runs along each lane at magnitude 1 and jumps with ChangeState(Jumping) as the
-- predicted position passes x = 0 (the slab starts at x = -2), 5 times per lane, sampling every frame.
-- Returns a JSON string (the client report is cut at 2,000 characters).
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local HttpService = game:GetService("HttpService")
local player = Players.LocalPlayer
local char = player.Character or player.CharacterAdded:Wait()
local hum = char:WaitForChild("Humanoid")
local root = char:WaitForChild("HumanoidRootPart")
require(player:WaitForChild("PlayerScripts"):WaitForChild("PlayerModule")):GetControls():Disable()

local FWD = Vector3.new(1, 0, 0)
local function r2(x)
	return math.round(x * 100) / 100
end
local function place(floorPoint)
	local pos = floorPoint + Vector3.new(0, hum.HipHeight + root.Size.Y / 2, 0)
	char:PivotTo(CFrame.lookAt(pos, pos + FWD))
	root.AssemblyLinearVelocity = Vector3.zero
	hum:Move(Vector3.zero, false)
	task.wait(0.7)
end
local function grounded()
	return hum.FloorMaterial ~= Enum.Material.Air
end

-- the body's top over the feet: the highest corner of a part that collides (F4)
local function bodyTop()
	local feet = root.Position.Y - root.Size.Y / 2 - hum.HipHeight
	local top = -math.huge
	for _, p in char:GetDescendants() do
		if p:IsA("BasePart") and p.CanCollide then
			top = math.max(top, p.Position.Y + p.Size.Y / 2)
		end
	end
	return top - feet
end

local function jumpOnce(z)
	place(Vector3.new(-20, 600, z))
	local samples = {}
	local tJump, xJump, yJump = nil, 0, 0
	local done = false
	local conn = RunService.Heartbeat:Connect(function()
		hum:Move(FWD, false)
		local p, v = root.Position, root.AssemblyLinearVelocity
		if not tJump then
			if p.X + v.X * 0.03 >= 0 then
				tJump, xJump, yJump = os.clock(), p.X, p.Y
				hum:ChangeState(Enum.HumanoidStateType.Jumping)
			end
			return
		end
		local t = os.clock() - tJump
		table.insert(samples, { t, p.X, p.Y, v.X, v.Y })
		if t > 0.12 and grounded() and math.abs(v.Y) < 1 then
			done = true
		end
	end)
	local t0 = os.clock()
	while not done and os.clock() - t0 < 6 do
		task.wait()
	end
	conn:Disconnect()
	hum:Move(Vector3.zero, false)
	if not tJump or #samples < 4 then
		return nil
	end
	local top = 1
	for i, s in samples do
		if s[3] > samples[top][3] then
			top = i
		end
	end
	local last = samples[#samples]
	-- back on the take-off height: the first sample after the top at or under it
	local airY = last[1]
	for i = top, #samples do
		if samples[i][3] <= yJump + 0.05 then
			airY = samples[i][1]
			break
		end
	end
	local before = samples[math.max(1, top - 1)]
	local after = samples[math.min(#samples, top + 1)]
	local later = samples[math.min(#samples, top + 2)]
	return {
		rise = samples[top][3] - yJump,
		air = airY,
		travel = last[2] - xJump,
		vyBefore = before[5],
		vyAfter = after[5],
		vxBefore = before[4],
		vxAfter = later[4],
		tTop = samples[top][1],
		take = xJump,
	}
end

local track = workspace:WaitForChild("PF_Ceiling", 30)
local out = {
	walk_speed = hum.WalkSpeed,
	jump_height = r2(hum.JumpHeight),
	use_jump_power = hum.UseJumpPower,
	jump_power = r2(hum.JumpPower),
	gravity = r2(workspace.Gravity),
	rig = hum.RigType.Name,
	body_top = r2(bodyTop()),
	lanes = {},
}
if not track then
	return HttpService:JSONEncode({ error = "no PF_Ceiling" })
end
for lane = 1, 4 do
	local slab = track:FindFirstChild("Slab" .. lane)
	local row = { f = slab and slab:GetAttribute("Fraction") or 1, rise = {}, air = {}, travel = {}, vy0 = {}, vy1 = {}, vx0 = {}, vx1 = {}, top = {}, take = {} }
	if slab then
		row.clear = r2(slab:GetAttribute("Under") - 600 - out.body_top)
	end
	for _ = 1, 5 do
		local j = jumpOnce((lane - 1) * 14)
		if j then
			table.insert(row.rise, r2(j.rise))
			table.insert(row.air, r2(j.air))
			table.insert(row.travel, r2(j.travel))
			table.insert(row.vy0, math.round(j.vyBefore))
			table.insert(row.vy1, math.round(j.vyAfter))
			table.insert(row.vx0, math.round(j.vxBefore))
			table.insert(row.vx1, math.round(j.vxAfter))
			table.insert(row.top, r2(j.tTop))
			table.insert(row.take, r2(j.take))
		end
	end
	table.insert(out.lanes, row)
end
return HttpService:JSONEncode(out)
