-- F15 (the highest ledge reached by climbing its edge) (pathfinding M2a, after the final bench).
-- `playtest run` on PF-Bench: ledge-track.luau as `code`, this file as client_code, client_timeout 100,
-- timeout 130. ledge.mjs writes the ARGS line into both files and runs the pair.
-- ARGS: cases = { { gap, th, h, under?, air?, push?, dist? } } (the track's lanes, at most 14 a run; a case's own
-- push or dist replaces the run's), and optionally
--   tries      tries a case (2);
--   dist       the centre's distance before the ledge's face at the jump (1.12, where F14 saw the climb start);
--   push       the push starts on the frame the ledge's top is at most this far over the feet (the body's
--              top - 0.1: the follower's rule; 99 pushes from the jump on);
--   jumpPower  the character's JumpPower for the run (UseJumpPower on).
-- A try: with the default controls off, stand `dist` before the face, jump with no move, start the push as
-- above and never stop it. It counts when the character ends standing on the ledge; it ends early when the
-- character hangs in Climbing without rising for 0.6 s.
-- Returns a JSON string (the client report is cut at 2,000 characters). Per case: [ h, reached, tries, the
-- feet's height over the take-off floor when Climbing began (lowest, highest; -1 never), the centre's
-- distance before the face then, the feet's highest point, the last try's end state ].
local ARGS: { [string]: any } = { cases = { { gap = 1, th = 1, h = 10 } } }

local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local HttpService = game:GetService("HttpService")
local player = Players.LocalPlayer
local char = player.Character or player.CharacterAdded:Wait()
local hum = char:WaitForChild("Humanoid")
local root = char:WaitForChild("HumanoidRootPart")
require(player:WaitForChild("PlayerScripts"):WaitForChild("PlayerModule")):GetControls():Disable()
if ARGS.jumpPower then
	hum.UseJumpPower = true
	hum.JumpPower = ARGS.jumpPower
end

local TOP = 600
local FWD = Vector3.new(1, 0, 0)
local State = Enum.HumanoidStateType
local function r2(x)
	return math.round(x * 100) / 100
end
local folder = workspace:WaitForChild("PF_Ledge", 30)
if not folder then
	return HttpService:JSONEncode({ error = "no track" })
end
folder:WaitForChild("Net" .. folder:GetAttribute("Cases"), 30)

-- The root's height over the floor, measured once standing; the body's top over the feet (F4).
task.wait(1)
local LIFT
do
	local rp = RaycastParams.new()
	rp.FilterType = Enum.RaycastFilterType.Exclude
	rp.FilterDescendantsInstances = { char }
	local hit = workspace:Raycast(root.Position, Vector3.new(0, -20, 0), rp)
	LIFT = hit and (root.Position.Y - hit.Position.Y) or (hum.HipHeight + root.Size.Y / 2)
end
local BODY_TOP = -math.huge
for _, p in char:GetDescendants() do
	if p:IsA("BasePart") and p.CanCollide then
		BODY_TOP = math.max(BODY_TOP, p.Position.Y + p.Size.Y / 2 - (root.Position.Y - LIFT))
	end
end
local tries = ARGS.tries or 2
local dist = ARGS.dist or 1.12
local push = ARGS.push or (BODY_TOP - 0.1)

local function place(floorPoint)
	local pos = floorPoint + Vector3.new(0, LIFT, 0)
	char:PivotTo(CFrame.lookAt(pos, pos + FWD))
	root.AssemblyLinearVelocity = Vector3.zero
	hum:Move(Vector3.zero, false)
	task.wait(0.5)
end

-- One try: reached, the feet's height over the take-off floor when Climbing began (nil: never), the centre's
-- distance before the face then, the feet's highest point, the state it ended in.
local function attempt(c, z)
	local face, top = c.gap, TOP + c.h
	local push, dist = c.push or push, c.dist or dist
	place(Vector3.new(face - dist, TOP, z))
	local t0 = os.clock()
	hum:ChangeState(State.Jumping)
	local pushing, climbAt, climbD, highest, air, ok = false, nil, nil, 0, false, false
	local state = hum:GetState()
	local rose, roseAt = -math.huge, os.clock()
	while os.clock() - t0 < 3 do
		RunService.Heartbeat:Wait()
		local feet = root.Position.Y - LIFT
		state = hum:GetState()
		highest = math.max(highest, feet - TOP)
		if feet > rose + 0.05 then
			rose, roseAt = feet, os.clock()
		end
		if state == State.Climbing and os.clock() - roseAt > 0.6 then
			break -- it hangs on the edge
		end
		pushing = pushing or top - feet <= push
		hum:Move(if pushing then FWD else Vector3.zero, false)
		if state == State.Climbing and not climbAt then
			climbAt, climbD = feet - TOP, face - root.Position.X
		end
		local standing = hum.FloorMaterial ~= Enum.Material.Air
			and state ~= State.Jumping
			and state ~= State.Freefall
			and state ~= State.Climbing
			and math.abs(root.AssemblyLinearVelocity.Y) <= 2
		air = air or not standing
		if air and standing and os.clock() - t0 > 0.25 then
			ok = feet >= top - 0.3 and root.Position.X >= face
			break
		end
		if feet < TOP - 3 then
			break
		end
	end
	hum:Move(Vector3.zero, false)
	task.wait(0.2)
	return ok, climbAt, climbD, highest, state.Name
end

local out = {
	rig = hum.RigType.Name,
	jump = if hum.UseJumpPower then "power " .. r2(hum.JumpPower) else "height " .. r2(hum.JumpHeight),
	walk = hum.WalkSpeed,
	lift = r2(LIFT),
	body_top = r2(BODY_TOP),
	push = r2(push),
	dist = dist,
	cases = {},
}
for i, c in ARGS.cases do
	local z = (i - 1) * 14
	local reached, lo, hi, d, highest, last = 0, math.huge, -math.huge, -1, 0, ""
	for _ = 1, tries do
		local ok, climbAt, climbD, top, state = attempt(c, z)
		reached += if ok then 1 else 0
		if climbAt then
			lo, hi, d = math.min(lo, climbAt), math.max(hi, climbAt), climbD
		end
		highest = math.max(highest, top)
		last = state
	end
	table.insert(out.cases, { c.h, reached, tries, if lo < math.huge then r2(lo) else -1, if hi > -math.huge then r2(hi) else -1, r2(d), r2(highest), last })
end
return HttpService:JSONEncode(out)
