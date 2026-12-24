-- F4 (steps, wedges, body box) and F11 (gaps, ledges) (pathfinding M0, Task 3).
-- `playtest run` on PF-Bench: code = "return 'ok'", this file as client_code, client_timeout_s 90, timeout 120.
-- Edit ARGS for each run (one run stays under the 90 s client limit):
--   { parts = { "body", "steps", "wedges" } }
--   { parts = { "ledges" } }
--   { parts = { "gaps" }, walkSpeed = 16, offsets = { -0.5, 0 }, lo = 8, hi = 12 }   (then { 0.5, 1.0 })
--   { parts = { "gaps" }, walkSpeed = 24, offsets = { ... }, lo = 12, hi = 16 }
-- Geometry is track.luau's: gap i (width 8 + 0.25 i) at z = -480 + 30 i, take-off edge x = 100, top y = 100,
-- start x = 80; steps and ledges face x = 200; wedges start at x = 290 and rise from x = 300.
-- Returns a JSON string (the client report is cut at 2,000 characters).
local ARGS: { [string]: any } = { parts = { "body", "steps", "wedges" } }

local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local HttpService = game:GetService("HttpService")
local player = Players.LocalPlayer
local char = player.Character or player.CharacterAdded:Wait()
local hum = char:WaitForChild("Humanoid")
local root = char:WaitForChild("HumanoidRootPart")
require(player:WaitForChild("PlayerScripts"):WaitForChild("PlayerModule")):GetControls():Disable()
if ARGS.walkSpeed then
	hum.WalkSpeed = ARGS.walkSpeed
end

local FWD = Vector3.new(1, 0, 0)
local function r2(x)
	return math.round(x * 100) / 100
end
-- The root's height over the floor, measured once standing (R6 has HipHeight 0 and stands on its legs).
task.wait(1)
local LIFT
do
	local rp = RaycastParams.new()
	rp.FilterType = Enum.RaycastFilterType.Exclude
	rp.FilterDescendantsInstances = { char }
	local hit = workspace:Raycast(root.Position, Vector3.new(0, -20, 0), rp)
	LIFT = hit and (root.Position.Y - hit.Position.Y) or (hum.HipHeight + root.Size.Y / 2)
end
local function lift()
	return LIFT
end
local function place(floorPoint)
	local pos = floorPoint + Vector3.new(0, lift(), 0)
	char:PivotTo(CFrame.lookAt(pos, pos + FWD))
	root.AssemblyLinearVelocity = Vector3.zero
	hum:Move(Vector3.zero, false)
	task.wait(0.5)
end
local function grounded()
	return hum.FloorMaterial ~= Enum.Material.Air
end
local out = { rig = hum.RigType.Name, walk = hum.WalkSpeed, hip = r2(hum.HipHeight), jh = r2(hum.JumpHeight), lift = r2(LIFT) }

-- One run-up and jump. `trigger(x)` says when to jump (root x reached); `ok()` checks the landing.
-- Returns success, the root's x at the jump (nil when it fell before jumping), and the root's x on landing.
local function attempt(floorPoint, trigger, ok, floorTop)
	place(floorPoint)
	local jumpedAt, state = nil, "run"
	local conn = RunService.Heartbeat:Connect(function()
		hum:Move(FWD, false)
		if state == "run" and trigger(root.Position.X) then
			if grounded() then
				hum:ChangeState(Enum.HumanoidStateType.Jumping)
				jumpedAt, state = root.Position.X, "air"
			else
				state = "fell"
			end
		end
	end)
	local t0, tJump, landX = os.clock(), nil, nil
	while os.clock() - t0 < 5 do
		RunService.Heartbeat:Wait()
		if state == "fell" or root.Position.Y < floorTop - 2 then
			break
		end
		if state == "air" then
			tJump = tJump or os.clock()
			if os.clock() - tJump > 0.15 and grounded() then
				landX = root.Position.X
				break
			end
		end
	end
	task.wait(0.3)
	conn:Disconnect()
	hum:Move(Vector3.zero, false)
	task.wait(0.5)
	return ok(), jumpedAt, landX
end

local function bodyBox()
	local floorY = root.Position.Y - lift()
	local minV, maxV = Vector3.one * math.huge, -Vector3.one * math.huge
	local names = {}
	for _, p in char:GetDescendants() do
		if p:IsA("BasePart") and p.CanCollide then
			table.insert(names, p.Name)
			local cf, s = p.CFrame, p.Size / 2
			for _, c in { Vector3.new(1, 1, 1), Vector3.new(1, 1, -1), Vector3.new(1, -1, 1), Vector3.new(1, -1, -1), Vector3.new(-1, 1, 1), Vector3.new(-1, 1, -1), Vector3.new(-1, -1, 1), Vector3.new(-1, -1, -1) } do
				local w = cf:PointToWorldSpace(s * c)
				minV, maxV = minV:Min(w), maxV:Max(w)
			end
		end
	end
	return {
		bottom = r2(minV.Y - floorY),
		top = r2(maxV.Y - floorY),
		width = r2(math.max(maxV.X - minV.X, maxV.Z - minV.Z)),
		x = r2(maxV.X - minV.X),
		z = r2(maxV.Z - minV.Z),
		parts = names,
		root = { r2(root.Size.X), r2(root.Size.Y), r2(root.Size.Z) },
	}
end

for _, part in ARGS.parts do
	if part == "body" then
		place(Vector3.new(-290, 1, 0))
		out.body = bodyBox()
	elseif part == "steps" then
		local best, jumped = 0, false
		for i = 0, 10 do
			local h = 0.5 + i * 0.25
			local z = -300 + i * 20
			place(Vector3.new(190, 0, z))
			-- Walk in, and stop once the centre is over the block (it is 10 long), so it doesn't walk off.
			local conn = RunService.Heartbeat:Connect(function()
				hum:Move(if root.Position.X < 204 then FWD else Vector3.zero, false)
				if hum:GetState() == Enum.HumanoidStateType.Jumping then
					jumped = true
				end
			end)
			task.wait(1.5)
			conn:Disconnect()
			hum:Move(Vector3.zero, false)
			task.wait(0.3)
			if root.Position.Y - lift() >= h - 0.2 and root.Position.X > 200 then
				best = h
			end
		end
		out.step = { highest = best, jumped = jumped }
	elseif part == "wedges" then
		local best = 0
		for i, angle in { 45, 60, 65, 70, 75, 85, 89 } do
			local z = -300 + (i - 1) * 30
			local stopX = 300 + 8 / math.tan(math.rad(angle)) + 4
			place(Vector3.new(290, 0, z))
			-- Walk up, and stop once the centre is over the block on top (10 long).
			local conn = RunService.Heartbeat:Connect(function()
				hum:Move(if root.Position.X < stopX then FWD else Vector3.zero, false)
			end)
			task.wait(2.5)
			conn:Disconnect()
			hum:Move(Vector3.zero, false)
			task.wait(0.3)
			if root.Position.Y - lift() >= 8 - 0.5 then
				best = angle
			end
		end
		out.wedge = { steepest = best }
	elseif part == "ledges" then
		local res = {}
		-- lead = how far before the face the root's centre is when it jumps: 0.5 (the plan), and the
		-- distance that puts the apex at the face.
		for _, lead in { 0.5, r2(hum.WalkSpeed * math.sqrt(2 * hum.JumpHeight / workspace.Gravity)) } do
			local best = 0
			for i = 0, 38 do
				local h = math.round((6.8 + i * 0.2) * 10) / 10
				local z = 100 + i * 20
				local okAny = h < (ARGS.from or 0)
				for _ = 1, if okAny then 0 else 3 do
					local ok = attempt(Vector3.new(200 - lead - 6, 0, z), function(x)
						return x >= 200 - lead
					end, function()
						return root.Position.X > 200.5 and root.Position.Y - lift() >= h - 0.3
					end, -1)
					if ok then
						okAny = true
						break
					end
				end
				if okAny then
					best = h
				else
					break
				end
			end
			table.insert(res, { lead = lead, highest = best })
		end
		out.ledges = res
	elseif part == "gaps" then
		local res = {}
		for _, d in ARGS.offsets do
			local idxLo, idxHi = math.round((ARGS.lo - 8) / 0.25), math.round((ARGS.hi - 8) / 0.25)
			local lo, hi = idxLo - 1, idxHi + 1
			local tries, offs, lands = 0, {}, {}
			while hi - lo > 1 do
				local mid = (lo + hi) // 2
				local w = 8 + mid * 0.25
				local z = -480 + mid * 30
				local okAny = false
				for _ = 1, 3 do
					tries += 1
					local ok, jx, lx = attempt(Vector3.new(80, 100, z), function(x)
						return x >= 100 + d
					end, function()
						return root.Position.X > 100 + w and root.Position.Y > 100
					end, 100)
					if jx then
						table.insert(offs, r2(jx - 100))
					end
					if ok then
						okAny = true
						if lx then
							table.insert(lands, r2(lx - (100 + w)))
						end
						break
					end
				end
				if okAny then
					lo = mid
				else
					hi = mid
				end
			end
			local minOff, maxOff = math.huge, -math.huge
			for _, o in offs do
				minOff, maxOff = math.min(minOff, o), math.max(maxOff, o)
			end
			local minLand = math.huge
			for _, l in lands do
				minLand = math.min(minLand, l)
			end
			table.insert(res, {
				d = d,
				max = lo >= idxLo and (8 + lo * 0.25) or "none",
				first_fail = hi <= idxHi and (8 + hi * 0.25) or "none",
				tries = tries,
				jump_x = { r2(minOff), r2(maxOff) },
				land_short = minLand < math.huge and r2(minLand) or nil,
			})
		end
		out.gaps = res
	end
end

return HttpService:JSONEncode(out)
