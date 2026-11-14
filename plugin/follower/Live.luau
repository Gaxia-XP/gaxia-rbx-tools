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

return Live
