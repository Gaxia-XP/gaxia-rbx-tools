-- F19 (climbing a truss or a rung ladder and getting off at its top) (pathfinding M3).
-- `playtest run` on PF-Bench: climb-track.luau as `code`, this file as client_code, client_timeout 100,
-- timeout 130. probe.mjs writes the ARGS line into both files and runs the pair.
-- ARGS: cases = { { h?, w?, d?, g?, wall?, rungs?, walk?, side?, yaw?, stop?, jump?, down? } } (the track's
-- lanes) and tries (2).
--   walk   the WalkSpeed for the case (16);
--   side   the start's offset across the lane (0); yaw: the approach's angle off straight on, degrees (0);
--   stop   seconds after Climbing starts at which the move goes to zero for 1.5 s (none: it keeps pushing);
--   jump   ChangeState(Jumping) once the feet are this far under the climbable's top (none: never);
--   down   once on the top floor, walk back at the edge and push down the climbable (false).
-- A try: the default controls off, start 5 studs before the face, Move at full magnitude into it for up to 8 s.
-- Returns a JSON string. Per try: [ the centre's distance before the face when Climbing began (-9: never), the
-- seconds until then, the mean rise per second while Climbing, the share of Climbing steps the follower's
-- standing signal was true, the seconds until it stood on the top floor (-9: never), where it ended (x, feet over
-- the low floor), the highest the feet got, the rise per second after `stop` (-9: no stop), the states in
-- order ].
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
local folder = workspace:WaitForChild("PF_Climb", 30)
if not folder then
	return HttpService:JSONEncode({ error = "no track" })
end
folder:WaitForChild("B" .. folder:GetAttribute("Cases"), 30)

task.wait(1)
local LIFT
do
	local rp = RaycastParams.new()
	rp.FilterType = Enum.RaycastFilterType.Exclude
	rp.FilterDescendantsInstances = { char }
	local hit = workspace:Raycast(root.Position, Vector3.new(0, -20, 0), rp)
	LIFT = hit and (root.Position.Y - hit.Position.Y) or (hum.HipHeight + root.Size.Y / 2)
end
local tries = ARGS.tries or 2
local walk0 = hum.WalkSpeed
local out = { lift = r2(LIFT), cases = {} }

for i, c in ARGS.cases do
	local z = (i - 1) * 16
	hum.WalkSpeed = c.walk or 16
	local h, d = c.h or 10, c.d or 0
	local yaw = math.rad(c.yaw or 0)
	local dir = Vector3.new(math.cos(yaw), 0, math.sin(yaw))
	local list = {}
	for _ = 1, tries do
		local pos = Vector3.new(0, TOP + LIFT, z + (c.side or 0)) - dir * 5
		char:PivotTo(CFrame.lookAt(pos, pos + dir))
		root.AssemblyLinearVelocity = Vector3.zero
		hum:Move(Vector3.zero, false)
		task.wait(0.5)
		local names: { string } = {}
		local enterX, enterT, onTopT = -9, -9, -9
		local climbSteps, climbStand, rise, riseT = 0, 0, 0, 0
		local stopRise, stopT = 0, 0
		local hi, jumped = -math.huge, false
		local prevFeet: number? = nil
		local dt = 0
		local t0 = os.clock()
		while os.clock() - t0 < 8 do
			local t = os.clock() - t0
			local p = root.Position
			local feet = p.Y - LIFT - TOP
			local state = hum:GetState()
			local standing = hum.FloorMaterial ~= Enum.Material.Air and state ~= State.Jumping and state ~= State.Freefall
			local n = string.sub(state.Name, 1, 4)
			if names[#names] ~= n then
				table.insert(names, n)
			end
			hi = math.max(hi, feet)
			local stopped = c.stop ~= nil and enterT >= 0 and t >= enterT + c.stop and t < enterT + c.stop + 1.5
			if state == State.Climbing then
				if enterT < 0 then
					enterT, enterX = t, -p.X
				end
				climbSteps += 1
				climbStand += if standing then 1 else 0
				if prevFeet and dt > 0 then
					if stopped then
						stopRise += feet - prevFeet
						stopT += dt
					else
						rise += feet - prevFeet
						riseT += dt
					end
				end
			end
			prevFeet = feet
			if c.jump and not jumped and state == State.Climbing and feet >= h - c.jump then
				jumped = true
				hum:ChangeState(State.Jumping)
			end
			if onTopT < 0 and standing and state ~= State.Climbing and p.X > 2.2 and math.abs(feet - (h + d)) < 0.4 then
				onTopT = t
				if not c.down then
					break
				end
			end
			if feet < -6 then
				break
			end
			local move = if stopped then Vector3.zero else dir
			if c.down and onTopT >= 0 then
				move = -dir
			end
			hum:Move(move, false)
			dt = RunService.Heartbeat:Wait()
		end
		hum:Move(Vector3.zero, false)
		local p = root.Position
		table.insert(list, {
			r2(enterX),
			r2(enterT),
			if riseT > 0 then r2(rise / riseT) else -9,
			if climbSteps > 0 then r2(climbStand / climbSteps) else -9,
			r2(onTopT),
			r2(p.X),
			r2(p.Y - LIFT - TOP),
			r2(hi),
			if stopT > 0 then r2(stopRise / stopT) else -9,
			table.concat(names, ">"),
		})
		task.wait(0.2)
	end
	table.insert(out.cases, list)
end
hum.WalkSpeed = walk0
return HttpService:JSONEncode(out)
