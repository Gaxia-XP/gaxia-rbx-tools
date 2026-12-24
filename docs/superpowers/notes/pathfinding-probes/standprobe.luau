-- F18 (does a long frame drop a body that runs off an edge?) (pathfinding M2a).
-- `playtest run` on PF-Bench: gapjump-track.luau as `code` (the take-off floors; cases without a gap), this
-- file as client_code, client_timeout 100, timeout 130. standprobe.mjs writes the ARGS line into both files
-- and runs the pair.
-- ARGS: cases = { { walk?, hitchAt?, hitch?, T?, how?, run? } } and tries (3).
--   walk     the WalkSpeed for the case (16);
--   hitchAt  on the first step that sees the centre at or past this offset from the edge, the script burns
--            `hitch` ms before it yields, so the frame that follows is that much longer (none: no long frame);
--   T        a jump is commanded on the first step that sees the body standing with its centre T or more past
--            the edge (none: no jump, the character runs off the edge);
--   how      "state": ChangeState(Jumping), as the follower does (the default); "prop": Humanoid.Jump = true,
--            as a player's controls do.
-- A try: the default controls off, run at the edge with Move at full magnitude. Every step is recorded: the
-- frame before it (ms, as Heartbeat gave it), the centre's offset past the edge, the standing signal as the
-- follower reads it, the state, the feet's height over the floor and the vertical speed.
-- Returns a JSON string. Per try: [ k, then for the steps k - 1, k and k + 1: frame ms, offset, standing (1/0),
-- state, feet, vertical speed; the farthest offset seen standing; the highest the feet got after a jump (-9:
-- no jump commanded) ], where k is the step after the burnt frame (with a hitch) or the last step seen
-- standing (without).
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
local folder = workspace:WaitForChild("PF_GapJump", 30)
if not folder then
	return HttpService:JSONEncode({ error = "no track" })
end
folder:WaitForChild("A" .. folder:GetAttribute("Cases"), 30)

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
local walk0 = hum.WalkSpeed
local out = { lift = r2(LIFT), cases = {} }

for i, c in ARGS.cases do
	local z = (i - 1) * 14
	hum.WalkSpeed = c.walk or 16
	local run = c.run or 8
	local list = {}
	for _ = 1, tries do
		local pos = Vector3.new(-run, TOP + LIFT, z)
		char:PivotTo(CFrame.lookAt(pos, pos + FWD))
		root.AssemblyLinearVelocity = Vector3.zero
		hum:Move(Vector3.zero, false)
		task.wait(0.5)
		local rows: { { any } } = {}
		local hitchRow: number? = nil
		local jumpRow: number? = nil
		local lastStand: number? = nil
		local standHi, top = -math.huge, -math.huge
		local dt = 0
		local t0 = os.clock()
		while os.clock() - t0 < 4 do
			local p = root.Position
			local off, feet = p.X, p.Y - LIFT - TOP
			local state = hum:GetState()
			local standing = hum.FloorMaterial ~= Enum.Material.Air and state ~= State.Jumping and state ~= State.Freefall
			table.insert(rows, { math.round(dt * 1000), r2(off), if standing then 1 else 0, string.sub(state.Name, 1, 4), r2(feet), r2(root.AssemblyLinearVelocity.Y) })
			if standing and not jumpRow then
				standHi = math.max(standHi, off)
				lastStand = #rows
			end
			if jumpRow then
				top = math.max(top, feet)
			elseif c.T and standing and off >= c.T then
				if c.how == "prop" then
					hum.Jump = true
				else
					hum:ChangeState(State.Jumping)
				end
				jumpRow = #rows
			end
			hum:Move(FWD, false)
			if feet < -4 then
				break
			end
			if c.hitchAt and not hitchRow and off >= c.hitchAt then
				hitchRow = #rows
				local b0 = os.clock()
				while os.clock() - b0 < (c.hitch or 60) / 1000 do
				end
			end
			dt = RunService.Heartbeat:Wait()
		end
		hum:Move(Vector3.zero, false)
		local k = if hitchRow then hitchRow + 1 else (lastStand or 1)
		local rec: { any } = { k }
		for j = k - 1, k + 1 do
			local row = rows[j]
			if row then
				for _, x in row do
					table.insert(rec, x)
				end
			else
				for _ = 1, 6 do
					table.insert(rec, -99)
				end
			end
		end
		table.insert(rec, r2(standHi))
		table.insert(rec, if jumpRow then r2(top) else -9)
		table.insert(list, rec)
		task.wait(0.2)
	end
	table.insert(out.cases, list)
end
hum.WalkSpeed = walk0
return HttpService:JSONEncode(out)
