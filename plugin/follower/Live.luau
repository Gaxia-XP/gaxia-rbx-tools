--!strict
-- The live character's numbers, for a plan made while the game runs: read from its Humanoid and Workspace at that
-- moment, not from StarterPlayer (Place.settings reads those for Edit mode).
local Mover = require("../pathfinder/Mover")

local Live = {}

export type Controller = "humanoid" | "controller_manager"

-- In play the Humanoid keeps the standard limbs (and an R15 head) from colliding (F4), whatever CanCollide says.
local LIMBS_R6 = "|Left Arm|Right Arm|Left Leg|Right Leg|"
local LIMBS_R15 =
	"|Head|LeftUpperArm|LeftLowerArm|LeftHand|RightUpperArm|RightLowerArm|RightHand|LeftUpperLeg|LeftLowerLeg|LeftFoot|RightUpperLeg|RightLowerLeg|RightFoot|"

-- The mover's settings, the root's collision group, how the character is driven (a ControllerManager is not
-- driven by Humanoid:Move, F9), and how far the feet are under the root's centre. nil without a Humanoid and a
-- root part.
function Live.read(character: Model): (Mover.Settings?, string, Controller, number)
	local humanoid = character:FindFirstChildOfClass("Humanoid")
	local root = character:FindFirstChild("HumanoidRootPart")
	if not humanoid or not root or not root:IsA("BasePart") then
		return nil, "Default", "humanoid", 0
	end
	local r6 = humanoid.RigType == Enum.HumanoidRigType.R6
	local s: { [string]: any } = {
		walkSpeed = humanoid.WalkSpeed,
		useJumpPower = humanoid.UseJumpPower,
		jumpPower = humanoid.JumpPower,
		jumpHeight = humanoid.JumpHeight,
		maxSlope = humanoid.MaxSlopeAngle,
		gravity = workspace.Gravity,
		rig = if r6 then "R6" else "R15",
	}
	-- the box of the parts that collide over the feet, in the root's frame (as Place.settings measures a
	-- StarterCharacter); the feet are the lowest point of any part
	local frame = root.CFrame
	local limbs = if r6 then LIMBS_R6 else LIMBS_R15
	local feet = math.huge
	local lo = Vector3.one * math.huge
	local hi = Vector3.one * -math.huge
	for _, part in character:GetDescendants() do
		if part:IsA("BasePart") and not part:FindFirstAncestorWhichIsA("Accessory") and not part:FindFirstAncestorWhichIsA("Tool") then
			local collides = part.CanCollide and not string.find(limbs, "|" .. part.Name .. "|", 1, true)
			local half = part.Size / 2
			for i = 0, 7 do
				local sx, sy, sz = i % 2 * 2 - 1, (i // 2) % 2 * 2 - 1, (i // 4) * 2 - 1
				local p = frame:PointToObjectSpace(part.CFrame:PointToWorldSpace(Vector3.new(sx * half.X, sy * half.Y, sz * half.Z)))
				feet = math.min(feet, p.Y)
				if collides then
					lo = Vector3.new(math.min(lo.X, p.X), math.min(lo.Y, p.Y), math.min(lo.Z, p.Z))
					hi = Vector3.new(math.max(hi.X, p.X), math.max(hi.Y, p.Y), math.max(hi.Z, p.Z))
				end
			end
		end
	end
	-- the standing height is the root's half and the hip height (and an R6's legs): a limb caught mid-step
	-- must not move the feet
	local leg = character:FindFirstChild("Left Leg")
	local standing = root.Size.Y / 2 + humanoid.HipHeight + (if r6 and leg and leg:IsA("BasePart") then leg.Size.Y else 0)
	if hi.Y > lo.Y then
		s.bodyWidth = math.max(hi.X - lo.X, hi.Z - lo.Z)
		s.bodyBottom = lo.Y + standing
		s.bodyHeight = hi.Y + standing
	end
	local _ = feet
	local controller: Controller = if character:FindFirstChildWhichIsA("ControllerManager", true)
		then "controller_manager"
		else "humanoid"
	return s :: any, root.CollisionGroup, controller, standing
end

-- The numbers a run watches for a change (M2b design, section 5: "changed"): the Humanoid's own, its scale
-- values when it has them, and the gravity. Raw, not the mover built from them.
local SCALES = { "BodyHeightScale", "BodyWidthScale", "BodyDepthScale", "HeadScale" }
function Live.raw(humanoid: Humanoid): { [string]: any }
	local out: { [string]: any } = {
		WalkSpeed = humanoid.WalkSpeed,
		JumpPower = humanoid.JumpPower,
		JumpHeight = humanoid.JumpHeight,
		UseJumpPower = humanoid.UseJumpPower,
		HipHeight = humanoid.HipHeight,
		Gravity = workspace.Gravity,
	}
	for _, name in SCALES do
		local value = humanoid:FindFirstChild(name)
		if value and value:IsA("NumberValue") then
			out[name] = value.Value
		end
	end
	return out
end

-- What a run watches on the character while it drives (M2b): which parts it touches and since when (a hazard is
-- learned from a touch that began just before health dropped; a touch that ended is kept a while, because a
-- death breaks the body apart and its touches end before the host looks), the Humanoid states seen (cleared by
-- the host), the root's highest point since it last stood, and when health last dropped with how far the body
-- had fallen then (a fall from higher than the jump is fall damage).
export type Touch = { part: BasePart, since: number, ended: number? }
export type Watch = {
	touches: { Touch },
	states: { [Enum.HumanoidStateType]: boolean },
	top: number,
	hurtAt: number,
	hurtFall: number,
	stop: () -> (),
}
local KEEP = 2 -- seconds a touch that ended is kept
local LANDED = 0.5 -- seconds a landing's fall height still counts for a health drop
function Live.watch(character: Model, humanoid: Humanoid): Watch
	local RunService = game:GetService("RunService")
	local root = character:FindFirstChild("HumanoidRootPart") :: BasePart?
	local w: Watch = { touches = {}, states = {}, top = if root then root.Position.Y else 0, hurtAt = -math.huge, hurtFall = 0, stop = function() end }
	local air = false
	local drop, dropAt = 0, -math.huge -- the last fall's height and when it landed
	local count: { [BasePart]: number } = {}
	local conns: { RBXScriptConnection } = {}
	local function touched(other: BasePart)
		if other:IsDescendantOf(character) then
			return
		end
		local now = os.clock()
		for i = #w.touches, 1, -1 do
			local t = w.touches[i]
			if t.ended and now - t.ended > KEEP then
				table.remove(w.touches, i)
			end
		end
		local n = count[other] or 0
		count[other] = n + 1
		if n == 0 then
			table.insert(w.touches, { part = other, since = now })
		end
	end
	local function ended(other: BasePart)
		local n = count[other]
		if n == nil then
			return
		end
		if n <= 1 then
			count[other] = nil
			for _, t in w.touches do
				if t.part == other and t.ended == nil then
					t.ended = os.clock()
				end
			end
		else
			count[other] = n - 1
		end
	end
	-- the floor the body already stands on is an old touch (Touched fires only for a new contact)
	if root then
		local params = RaycastParams.new()
		params.FilterType = Enum.RaycastFilterType.Exclude
		params.FilterDescendantsInstances = { character }
		local hit = workspace:Raycast(root.Position, Vector3.new(0, -10, 0), params)
		if hit and hit.Instance:IsA("BasePart") then
			table.insert(w.touches, { part = hit.Instance :: BasePart, since = os.clock() - KEEP })
		end
	end
	for _, part in character:GetDescendants() do
		if part:IsA("BasePart") then
			table.insert(conns, part.Touched:Connect(touched))
			table.insert(conns, part.TouchEnded:Connect(ended))
		end
	end
	table.insert(conns, humanoid.StateChanged:Connect(function(_, new: Enum.HumanoidStateType)
		w.states[new] = true
	end))
	local health = humanoid.Health
	table.insert(conns, humanoid.HealthChanged:Connect(function(h: number)
		if h < health - 0.01 then
			local now = os.clock()
			local y = if root then root.Position.Y else w.top
			w.hurtAt = now
			w.hurtFall = if now - dropAt < LANDED then drop else math.max(0, w.top - y)
		end
		health = h
	end))
	table.insert(conns, RunService.Heartbeat:Connect(function()
		if root and root.Parent ~= nil then
			local y = root.Position.Y
			local standing = humanoid.FloorMaterial ~= Enum.Material.Air
			if standing and air then
				drop, dropAt = w.top - y, os.clock()
			end
			air = not standing
			w.top = if standing then y else math.max(w.top, y)
		end
	end))
	w.stop = function()
		for _, c in conns do
			c:Disconnect()
		end
		table.clear(conns)
	end
	return w
end

return Live
