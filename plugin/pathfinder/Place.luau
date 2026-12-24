--!strict
-- The open place as a route request: a route end (an Instance or a point) as a Target, the character's numbers
-- from StarterPlayer, Workspace and a StarterCharacter, the default start and course, and the plan itself. The
-- caller resolves its own paths to Instances first; nothing here reads a path.
local Geometry = require("./Geometry")
local RobloxWorld = require("./RobloxWorld")
local Course = require("./Course")
local Mover = require("./Mover")
local Pathfinder = require("./Pathfinder")

local Place = {}

export type PlanRequest = {
	goal: Instance | Vector3,
	start: (Instance | Vector3)?,
	course: ({ Instance } | "Workspace")?,
	agent: { [string]: any }?,
	timeoutSeconds: number?,
}

-- A route end: a BasePart's extents or a Model's bounding box as its box, the instance as its ref, and its
-- ancestry; a Vector3 -> a point. nil when it is neither. byPosition: a BasePart's CFrame and Size as its box
-- (a union's extents can lie far from its Position).
function Place.target(value: Instance | Vector3, byPosition: boolean?): (Pathfinder.Target?, { string }?)
	if typeof(value) == "Vector3" then
		return { point = value :: any }, nil
	end
	local inst = value :: Instance
	local cf: CFrame, size: Vector3
	if inst:IsA("BasePart") then
		if byPosition then
			cf, size = inst.CFrame, inst.Size
		else
			cf, size = inst.ExtentsCFrame, inst.ExtentsSize
		end
	elseif inst:IsA("Model") then
		local model = inst
		local ok, c, s = pcall(function()
			return model:GetBoundingBox()
		end)
		if not ok then
			return nil, nil
		end
		cf, size = c, s
	else
		return nil, nil
	end
	local box = Geometry.fromAxes(
		cf.Position :: any,
		size :: any,
		cf.RightVector :: any,
		cf.UpVector :: any,
		-cf.LookVector :: any
	)
	return { box = box, ref = inst :: any }, RobloxWorld.ancestry(inst)
end

-- The character's numbers: StarterPlayer's character settings and Workspace.Gravity; a StarterCharacter's rig
-- and the box of the parts that collide in play over its feet; then the agent's overrides. Also the collision
-- group the character moves in.
function Place.settings(agent: { [string]: any }?): (Mover.Settings, string)
	local StarterPlayer = game:GetService("StarterPlayer")
	local s: { [string]: any } = {
		walkSpeed = StarterPlayer.CharacterWalkSpeed,
		useJumpPower = StarterPlayer.CharacterUseJumpPower,
		jumpPower = StarterPlayer.CharacterJumpPower,
		jumpHeight = StarterPlayer.CharacterJumpHeight,
		maxSlope = StarterPlayer.CharacterMaxSlopeAngle,
		gravity = workspace.Gravity,
	}
	local group = "Default"
	local character = StarterPlayer:FindFirstChild("StarterCharacter")
	local humanoid = if character then character:FindFirstChildOfClass("Humanoid") else nil
	local root = if character then character:FindFirstChild("HumanoidRootPart") else nil
	if character and humanoid and root and root:IsA("BasePart") then
		local frame = root.CFrame
		local r6 = humanoid.RigType == Enum.HumanoidRigType.R6
		s.rig = r6 and "R6" or "R15"
		group = root.CollisionGroup
		-- In play the Humanoid keeps the standard limbs (and an R15 head) from colliding (F4), whatever their
		-- CanCollide says in Edit mode; the feet are the lowest point of any part. The box is in the root's frame.
		local limbs = r6 and "|Left Arm|Right Arm|Left Leg|Right Leg|"
			or "|Head|LeftUpperArm|LeftLowerArm|LeftHand|RightUpperArm|RightLowerArm|RightHand|LeftUpperLeg|LeftLowerLeg|LeftFoot|RightUpperLeg|RightLowerLeg|RightFoot|"
		local feet = math.huge
		local lo = Vector3.one * math.huge
		local hi = Vector3.one * -math.huge
		for _, part in character:GetDescendants() do
			if part:IsA("BasePart") then
				local collides = part.CanCollide and not string.find(limbs, "|" .. part.Name .. "|", 1, true)
				local half = part.Size / 2
				for i = 0, 7 do
					local sx, sy, sz = i % 2 * 2 - 1, (i // 2) % 2 * 2 - 1, (i // 4) * 2 - 1
					local corner = Vector3.new(sx * half.X, sy * half.Y, sz * half.Z)
					local p = frame:PointToObjectSpace(part.CFrame:PointToWorldSpace(corner))
					feet = math.min(feet, p.Y)
					if collides then
						lo = Vector3.new(math.min(lo.X, p.X), math.min(lo.Y, p.Y), math.min(lo.Z, p.Z))
						hi = Vector3.new(math.max(hi.X, p.X), math.max(hi.Y, p.Y), math.max(hi.Z, p.Z))
					end
				end
			end
		end
		if hi.Y > lo.Y then
			s.bodyWidth = math.max(hi.X - lo.X, hi.Z - lo.Z)
			s.bodyBottom = lo.Y - feet
			s.bodyHeight = hi.Y - feet
		end
	end
	if agent then
		local walkSpeed, jumpPower, jumpHeight, gravity =
			tonumber(agent.walk_speed), tonumber(agent.jump_power), tonumber(agent.jump_height), tonumber(agent.gravity)
		if walkSpeed then
			s.walkSpeed = walkSpeed
		end
		if jumpPower then
			s.jumpPower = jumpPower
			s.useJumpPower = true
		end
		if jumpHeight then
			s.jumpHeight = jumpHeight
			s.useJumpPower = false
		end
		if gravity then
			s.gravity = gravity
		end
		-- the place's avatar type (Game Settings) can't be read by a plugin, so an R6 game without a
		-- StarterCharacter is planned as R15 unless the agent says rig = "R6"
		if agent.rig == "R6" or agent.rig == "R15" then
			s.rig = agent.rig
		end
	end
	return s :: any, group
end

-- The plan-only route (Pathfinder.plan) or { error }, and the route's track when it is reachable. The start defaults to the first SpawnLocation; the course
-- defaults to the goal's top-level Folder or Model under Workspace ("Workspace" = all of it).
function Place.plan(req: PlanRequest): (Pathfinder.Result | { error: string }, Pathfinder.Track?)
	local goal, goalAncestry = Place.target(req.goal)
	if not goal then
		return { error = "route: goal is not a part, a model or a point" }
	end
	local start: Pathfinder.Target?
	if req.start ~= nil then
		start = Place.target(req.start)
		if not start then
			return { error = "route: start is not a part, a model or a point" }
		end
	else
		local spawn = workspace:FindFirstChildWhichIsA("SpawnLocation", true)
		if not spawn then
			return { error = "route: no SpawnLocation in Workspace; pass start" }
		end
		start = Place.target(spawn)
	end
	if not start then
		return { error = "route: start is not a part, a model or a point" }
	end
	local roots: { { string } }
	local course = req.course
	if course == nil then
		local top: Instance? = nil
		if goalAncestry and goalAncestry[2] then
			top = workspace:FindFirstChild(goalAncestry[2])
		end
		roots = Course.defaultRoots(goalAncestry, top ~= nil and (top:IsA("Folder") or top:IsA("Model")))
	elseif course == "Workspace" then
		roots = { { "Workspace" } }
	else
		roots = {}
		for _, inst in course :: { Instance } do
			table.insert(roots, RobloxWorld.ancestry(inst))
		end
	end
	local settings, group = Place.settings(req.agent)
	local world = RobloxWorld.new({ group = group })
	return Pathfinder.plan(world, Mover.new(settings), {
		start = start,
		goal = goal,
		courseRoots = roots,
		budgetSeconds = math.clamp((req.timeoutSeconds or 60) - 15, 5, 45),
	})
end

return Place
