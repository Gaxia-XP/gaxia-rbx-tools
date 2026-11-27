-- F20 (swimming: getting into Terrain water, across it and out) (pathfinding M3).
-- `playtest run` on PF-Bench: swim-track.luau as `code`, this file as client_code, client_timeout 100,
-- timeout 130. probe.mjs writes the ARGS line into both files and runs the pair.
-- ARGS: cases = { { len?, a?, e?, slab?, walk?, jump?, from? } } (the track's lanes) and tries (2).
--   walk   the WalkSpeed for the case (16);
--   jump   how it gets out, from `from` (3) studs before the exit's face on: "prop" Humanoid.Jump = true every
--          step (the default), "state" ChangeState(Jumping) every step, "once" ChangeState(Jumping) on the
--          first step there, "none" the move alone.
-- A try: the default controls off, start 4 studs before the water on the entry floor, Move at full magnitude
-- along +x for up to 9 s.
-- Returns a JSON string. Per try: [ seconds until Swimming (-9: never), the lowest the feet got under the
-- surface, the mean speed along x while Swimming between 4 studs in and 4 before the exit, the share of
-- Swimming steps the follower's standing signal was true, the feet's mean height against the surface on those
-- steps, the seconds until it stood on the exit (-9: never), where it ended (x, feet over the surface), the
-- FloorMaterial seen while Swimming, the states in order ].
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
local FWD = Vector3.new(1, 0, 0)
local State = Enum.HumanoidStateType
local function r2(x: number): number
	if x ~= x or math.abs(x) == math.huge then
		return -99
	end
	return math.round(x * 100) / 100
end
local folder = workspace:WaitForChild("PF_Swim", 30)
if not folder then
	return HttpService:JSONEncode({ error = "no track" })
end
folder:WaitForChild("Floor" .. folder:GetAttribute("Cases"), 30)

task.wait(1.5)
local LIFT = hum.HipHeight + root.Size.Y / 2
local tries = ARGS.tries or 2
local walk0 = hum.WalkSpeed
local out = { lift = r2(LIFT), cases = {} }

for i, c in ARGS.cases do
	local z = (i - 1) * 40
	hum.WalkSpeed = c.walk or 16
	local len, a, e = c.len or 24, c.a or 0.5, c.e or 1
	local how, from = c.jump or "prop", c.from or 3
	local list = {}
	for _ = 1, tries do
		local pos = Vector3.new(-4, TOP + a + LIFT, z)
		char:PivotTo(CFrame.lookAt(pos, pos + FWD))
		root.AssemblyLinearVelocity = Vector3.zero
		hum:Move(Vector3.zero, false)
		task.wait(0.6)
		local names: { string } = {}
		local swimT, onTopT, low = -9, -9, math.huge
		local steps, stand, feetSum = 0, 0, 0
		local x0: number?, t0x: number? = nil, nil
		local x1: number?, t1x: number? = nil, nil
		local mats: { [string]: boolean } = {}
		local once = false
		local t0 = os.clock()
		while os.clock() - t0 < 9 do
			local t = os.clock() - t0
			local p = root.Position
			local feet = p.Y - LIFT - TOP
			local state = hum:GetState()
			local standing = hum.FloorMaterial ~= Enum.Material.Air and state ~= State.Jumping and state ~= State.Freefall
			local n = string.sub(state.Name, 1, 4)
			if names[#names] ~= n then
				table.insert(names, n)
			end
			if state == State.Swimming then
				if swimT < 0 then
					swimT = t
				end
				low = math.min(low, feet)
				mats[hum.FloorMaterial.Name] = true
				if p.X >= 4 and p.X <= len - 4 then
					steps += 1
					stand += if standing then 1 else 0
					feetSum += feet
					if not x0 then
						x0, t0x = p.X, t
					end
					x1, t1x = p.X, t
				end
			end
			local near = p.X >= len - from
			if near and state == State.Swimming then
				if how == "prop" then
					hum.Jump = true
				elseif how == "state" or (how == "once" and not once) then
					once = true
					hum:ChangeState(State.Jumping)
				end
			end
			if standing and state ~= State.Swimming and p.X > len + 0.5 and math.abs(feet - e) < 0.4 then
				onTopT = t
				break
			end
			hum:Move(FWD, false)
			RunService.Heartbeat:Wait()
		end
		hum:Move(Vector3.zero, false)
		hum.Jump = false
		local p = root.Position
		local seen = {}
		for name in mats do
			table.insert(seen, name)
		end
		table.insert(list, {
			r2(swimT),
			if low == math.huge then -9 else r2(low),
			if x0 and x1 and t0x and t1x and t1x > t0x then r2((x1 - x0) / (t1x - t0x)) else -9,
			if steps > 0 then r2(stand / steps) else -9,
			if steps > 0 then r2(feetSum / steps) else -9,
			r2(onTopT),
			r2(p.X),
			r2(p.Y - LIFT - TOP),
			table.concat(seen, "+"),
			table.concat(names, ">"),
		})
		task.wait(0.2)
	end
	table.insert(out.cases, list)
end
hum.WalkSpeed = walk0
return HttpService:JSONEncode(out)
