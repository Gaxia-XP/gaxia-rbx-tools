-- F23 (riding a moving platform) (pathfinding M4).
-- `playtest run` on PF-Bench: ride-track.luau as `code`, this file as client_code, client_timeout 100,
-- timeout 130. probe.mjs writes the ARGS line into both files and runs the pair.
-- ARGS: cases = { { kind?, len?, gap?, speed?, dwell?, rise?, how? } } (the track's lanes) and tries (1).
--   how   "stand": walk onto the platform's middle while it waits at the near end, then no move at all;
--         "hold" (the default): on every step Move toward the platform's middle (full magnitude from a stud
--         away), and from when the platform is within a stud of its far end, Move toward floor B.
-- A try: the default controls off, start on floor A 3 studs from its edge, wait for the platform to be within
-- 0.3 of its near end, walk on.
-- Returns a JSON string. Per try: [ seconds waited for the platform, seconds from walking on until both feet
-- were over it (-9: never), how far the platform went while the character was on it, how far the character
-- went against the platform in that time (0: carried all the way), the farthest it was from the platform's
-- middle (flat), the share of steps on the platform the follower's standing signal was true, the seconds from
-- walking on until it stood on floor B (-9: never), where it ended (x, feet over floor A's top), the platform's
-- speed as the client saw it (the largest over 0.2 s), AssemblyLinearVelocity's largest magnitude seen ].
local ARGS: { [string]: any } = { cases = { {} } }

local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local HttpService = game:GetService("HttpService")
local player = Players.LocalPlayer
local char = player.Character or player.CharacterAdded:Wait()
local hum = char:WaitForChild("Humanoid")
local root = char:WaitForChild("HumanoidRootPart")
require(player:WaitForChild("PlayerScripts"):WaitForChild("PlayerModule")):GetControls():Disable()

local TOP = 600
local State = Enum.HumanoidStateType
local function r2(x: number): number
	if x ~= x or math.abs(x) == math.huge then
		return -99
	end
	return math.round(x * 100) / 100
end
local function flat(v: Vector3): Vector3
	return Vector3.new(v.X, 0, v.Z)
end
local folder = workspace:WaitForChild("PF_Ride", 30)
if not folder then
	return HttpService:JSONEncode({ error = "no track" })
end
folder:WaitForChild("P" .. folder:GetAttribute("Cases"), 30)

task.wait(1.5)
local LIFT = hum.HipHeight + root.Size.Y / 2
local tries = ARGS.tries or 1
local out = { lift = r2(LIFT), cases = {} }

for i, c in ARGS.cases do
	local z = (i - 1) * 40
	local how = c.how or "hold"
	local plat = folder:WaitForChild("P" .. i) :: BasePart
	local floorB = folder:WaitForChild("B" .. i) :: BasePart
	local near, far = plat:GetAttribute("Near") :: Vector3, plat:GetAttribute("Far") :: Vector3
	local list = {}
	for _ = 1, tries do
		local pos = Vector3.new(-3, TOP + LIFT, z)
		char:PivotTo(CFrame.lookAt(pos, pos + Vector3.xAxis))
		root.AssemblyLinearVelocity = Vector3.zero
		hum:Move(Vector3.zero, false)
		task.wait(0.5)
		-- wait for the platform at its near end
		local w0 = os.clock()
		while os.clock() - w0 < 20 and (plat.Position - near).Magnitude > 0.3 do
			RunService.Heartbeat:Wait()
		end
		local waited = os.clock() - w0
		local t0 = os.clock()
		local onT, bT = -9, -9
		local platAt: Vector3?, charAt: Vector3? = nil, nil
		local platWent, against, farthest = 0, 0, 0
		local steps, stand = 0, 0
		local seen, velMax = 0, 0
		local lastP, lastT = plat.Position, os.clock()
		while os.clock() - t0 < 14 do
			local t = os.clock() - t0
			local p = root.Position
			local pp = plat.Position
			local state = hum:GetState()
			local standing = hum.FloorMaterial ~= Enum.Material.Air and state ~= State.Jumping and state ~= State.Freefall
			velMax = math.max(velMax, plat.AssemblyLinearVelocity.Magnitude)
			if os.clock() - lastT >= 0.2 then
				seen = math.max(seen, (pp - lastP).Magnitude / (os.clock() - lastT))
				lastP, lastT = pp, os.clock()
			end
			local off = flat(p - pp)
			local over = math.abs(off.X) <= 3 and math.abs(off.Z) <= 3 and p.Y - LIFT > pp.Y
			if over and standing then
				if onT < 0 then
					onT, platAt, charAt = t, pp, p
				end
				steps += 1
				stand += 1
				farthest = math.max(farthest, off.Magnitude)
				platWent = math.max(platWent, (pp - (platAt :: Vector3)).Magnitude)
				against = (flat(p - (charAt :: Vector3)) - flat(pp - (platAt :: Vector3))).Magnitude
			elseif over then
				steps += 1
			end
			local onB = standing and math.abs(p.X - floorB.Position.X) <= 6 and math.abs(p.Y - LIFT - (floorB.Position.Y + 0.5)) < 0.4
			if onB then
				bT = t
				break
			end
			if p.Y - LIFT < TOP - 6 then
				break
			end
			local atFar = (pp - far).Magnitude <= 1
			if how == "stand" then
				if onT < 0 or off.Magnitude > 1 and platWent < 0.5 then
					hum:Move(flat(pp - p).Unit, false)
				else
					hum:Move(Vector3.zero, false)
				end
			elseif atFar and onT >= 0 then
				hum:Move(flat(floorB.Position - p).Unit, false)
			else
				local to = flat(pp - p)
				hum:Move(if to.Magnitude > 0.05 then to.Unit * math.min(1, to.Magnitude) else Vector3.zero, false)
			end
			RunService.Heartbeat:Wait()
		end
		hum:Move(Vector3.zero, false)
		local p = root.Position
		table.insert(list, {
			r2(waited),
			r2(onT),
			r2(platWent),
			r2(against),
			r2(farthest),
			if steps > 0 then r2(stand / steps) else -9,
			r2(bT),
			r2(p.X),
			r2(p.Y - LIFT - TOP),
			r2(seen),
			r2(velMax),
		})
		task.wait(0.2)
	end
	table.insert(out.cases, list)
end
return HttpService:JSONEncode(out)
