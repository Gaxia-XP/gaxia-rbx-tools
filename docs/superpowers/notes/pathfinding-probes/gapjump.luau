-- F17 (flat gap jumps: the take-off past an edge and the landing on the far edge) (pathfinding M2a).
-- `playtest run` on PF-Bench: gapjump-track.luau as `code`, this file as client_code, client_timeout 100,
-- timeout 130. gapjump.mjs writes the ARGS line into both files and runs the pair.
-- ARGS: cases = { { walk?, T?, gap?, th?, pre?, preDist?, run?, hitchAt?, hitch? } } (the track's lanes) and
-- tries (3).
--   hitchAt  on the first step that sees the centre at or past this offset from the edge, the script burns
--            `hitch` ms (60) before it yields, so the frame that follows is that much longer (F18);
--   walk     the WalkSpeed for the case (16);
--   T        the jump is commanded on the first frame the centre is T or more past the take-off edge
--            (none: no jump, the character runs off the edge); with `air` it is commanded even when the body
--            no longer stands there (ChangeState(Jumping) jumps in the air too), without it such a try is
--            void and is run again (up to 3 more);
--   jumpHeight  the character's JumpHeight for the case (UseJumpPower off);
--   gap      the far floor's distance, edge to edge (none: no far floor, only the take-off is measured);
--   th       the far floor's thickness (1; 0: solid);
--   pre      the move's magnitude on the frames from preDist (0.35) before T up to the jump (1);
--   run      the run-up's length (8).
-- A try: with the default controls off, run at the edge with Move at full magnitude, jump as above, keep the
-- move. It counts when the character ends standing on the far floor.
-- Returns a JSON string (the client report is cut at 2,000 characters). Per case: [ landed, tries, the
-- centre's offset past the edge on the jump's frame (lowest, highest), the lowest speed along on that frame,
-- the lowest rise, the feet's height against the far floor as the centre passed 1.5 before its face (lowest,
-- highest), the farthest offset at which the body still stood before the jump (or, with no jump, at all),
-- the tries that were void (or, with `air`, the jumps commanded when it no longer stood), the states near
-- the far edge on the last try ].
local ARGS: { [string]: any } = { cases = { { T = 0.3, gap = 10 } } }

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
local folder = workspace:WaitForChild("PF_GapJump", 30)
if not folder then
	return HttpService:JSONEncode({ error = "no track" })
end
folder:WaitForChild("A" .. folder:GetAttribute("Cases"), 30)

-- The root's height over the floor, measured once standing.
task.wait(1)
local LIFT
do
	local rp = RaycastParams.new()
	rp.FilterType = Enum.RaycastFilterType.Exclude
	rp.FilterDescendantsInstances = { char }
	local hit = workspace:Raycast(root.Position, Vector3.new(0, -20, 0), rp)
	LIFT = hit and (root.Position.Y - hit.Position.Y) or (hum.HipHeight + root.Size.Y / 2)
end
local tries = ARGS.tries or 3
local walk0, usePower0, height0 = hum.WalkSpeed, hum.UseJumpPower, hum.JumpHeight
local out = { lift = r2(LIFT), cases = {} }

for i, c in ARGS.cases do
	local z = (i - 1) * 14
	hum.WalkSpeed = c.walk or 16
	hum.UseJumpPower, hum.JumpHeight = usePower0, height0
	if c.jumpHeight then
		hum.UseJumpPower = false
		hum.JumpHeight = c.jumpHeight
	end
	local run = c.run or 8
	local ok, airJumps, done, spare = 0, 0, 0, 3
	local offLo, offHi, vLo, riseLo = math.huge, -math.huge, math.huge, math.huge
	local arrLo, arrHi, standHi = math.huge, -math.huge, -math.huge
	local last = ""
	while done < tries do
		local pos = Vector3.new(-run, TOP + LIFT, z)
		char:PivotTo(CFrame.lookAt(pos, pos + FWD))
		root.AssemblyLinearVelocity = Vector3.zero
		hum:Move(Vector3.zero, false)
		task.wait(0.5)
		local jumped, landed, void, hitched = false, false, false, false
		local top = -math.huge
		local arr: number? = nil
		local prevOff: number?, prevFeet: number? = nil, nil
		local names: { string } = {}
		local t0 = os.clock()
		while os.clock() - t0 < 4 do
			local p = root.Position
			local off, feet = p.X, p.Y - LIFT - TOP
			local state = hum:GetState()
			-- standing, as the follower reads it
			local standing = hum.FloorMaterial ~= Enum.Material.Air and state ~= State.Jumping and state ~= State.Freefall
			local mag = 1
			if not jumped then
				if standing then
					standHi = math.max(standHi, off)
				end
				if c.T and off >= c.T then
					if not standing then
						airJumps += 1
						if not c.air then
							void = true
							break
						end
					end
					offLo, offHi = math.min(offLo, off), math.max(offHi, off)
					vLo = math.min(vLo, root.AssemblyLinearVelocity.X)
					hum:ChangeState(State.Jumping)
					jumped = true
				elseif c.T and c.pre and off >= c.T - (c.preDist or 0.35) then
					mag = c.pre
				end
			else
				top = math.max(top, feet)
			end
			if c.gap and arr == nil and prevOff and prevFeet and off >= c.gap - 1.5 then
				local k = (c.gap - 1.5 - prevOff) / math.max(off - prevOff, 1e-6)
				arr = prevFeet + (feet - prevFeet) * k
			end
			prevOff, prevFeet = off, feet
			if c.gap and off > c.gap - 2.5 then
				local n = string.sub(state.Name, 1, 4)
				if names[#names] ~= n then
					table.insert(names, n)
				end
			end
			hum:Move(FWD * mag, false)
			if feet < -7 then
				break
			end
			if c.gap and off > c.gap + 0.5 and standing and math.abs(root.AssemblyLinearVelocity.Y) < 2 and feet > -0.5 then
				landed = true
				break
			end
			if not c.gap and feet < -1.5 then
				break
			end
			if c.hitchAt and not hitched and off >= c.hitchAt then
				hitched = true
				local b0 = os.clock()
				while os.clock() - b0 < (c.hitch or 60) / 1000 do
				end
			end
			RunService.Heartbeat:Wait()
		end
		hum:Move(Vector3.zero, false)
		if void and spare > 0 then
			spare -= 1
			task.wait(0.2)
			continue
		end
		done += 1
		if landed then
			ok += 1
		end
		if jumped then
			riseLo = math.min(riseLo, top)
		end
		if arr then
			arrLo, arrHi = math.min(arrLo, arr), math.max(arrHi, arr)
		end
		last = table.concat(names, ">")
		task.wait(0.2)
	end
	table.insert(out.cases, { ok, tries, r2(offLo), r2(offHi), r2(vLo), r2(riseLo), r2(arrLo), r2(arrHi), r2(standHi), airJumps, last })
end
hum.WalkSpeed, hum.UseJumpPower, hum.JumpHeight = walk0, usePower0, height0
return HttpService:JSONEncode(out)
