--!strict
-- A followed run on the player's client (design 6): for each run of the request, wait for the server's go, read
-- the live character, plan with the core, switch the default controls off, drive the character frame by frame
-- with what Follow answers, and send the report to the run's server code.
--
-- The package (a Folder in ReplicatedStorage) holds: pathfinder and follower (the modules), refs (ObjectValues:
-- Goal<i>, Start<i>, Course<i>_<k>, Hazard<k>), Request (a StringValue: { runs = { { goal, start?, course?,
-- timeout, agent?, plan_agent? } }, hazards = n }) and, once the test runs, the RemoteEvent Report and the
-- attribute Go (the index of the run the server has set up).
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local HttpService = game:GetService("HttpService")
local Mover = require("../pathfinder/Mover")
local Pathfinder = require("../pathfinder/Pathfinder")
local Place = require("../pathfinder/Place")
local RobloxWorld = require("../pathfinder/RobloxWorld")
local Course = require("../pathfinder/Course")
local Route = require("../pathfinder/Route")
local Follow = require("./Follow")
local Report = require("./Report")
local Live = require("./Live")

local Client = {}

local GO_WAIT = 90 -- seconds a run waits for the server's go
local YIELD_AFTER = 0.008 -- seconds of planning between yields while the game runs
local EVEN_WAIT = 2 -- seconds a run waits for frames that come evenly before it drives

local function numbers(m: Mover.Mover): Report.Numbers
	local d = Mover.describe(m)
	return {
		walk_speed = d.walk_speed :: number,
		jump_height = d.jump_height :: number,
		gravity = d.gravity :: number,
		rig = d.rig :: string,
	}
end

-- A route end of the request: a point, or the instance its ObjectValue points at (nil: not on this client).
local function endOf(refs: Instance, spec: any): (Instance | Vector3)?
	if type(spec) ~= "table" then
		return nil
	end
	local point = spec.point
	if type(point) == "table" then
		return Vector3.new(point[1], point[2], point[3])
	end
	local value = refs:FindFirstChild(tostring(spec.ref))
	if value and value:IsA("ObjectValue") then
		return value.Value
	end
	return nil
end

-- The plan's numbers with the bench's what-if overrides (plan_agent), as Place.settings applies an agent's.
local function withOverrides(settings: Mover.Settings, agent: any): Mover.Settings
	if type(agent) ~= "table" then
		return settings
	end
	local s: { [string]: any } = table.clone(settings :: any)
	if tonumber(agent.walk_speed) then
		s.walkSpeed = tonumber(agent.walk_speed)
	end
	if tonumber(agent.jump_power) then
		s.jumpPower, s.useJumpPower = tonumber(agent.jump_power), true
	end
	if tonumber(agent.jump_height) then
		s.jumpHeight, s.useJumpPower = tonumber(agent.jump_height), false
	end
	if tonumber(agent.gravity) then
		s.gravity = tonumber(agent.gravity)
	end
	return s :: any
end

local function one(pkg: Instance, run: any, index: number): { [string]: any }
	local refs = pkg:FindFirstChild("refs") :: Instance
	local player = Players.LocalPlayer
	local character = player.Character
	local humanoid = if character then character:FindFirstChildOfClass("Humanoid") else nil
	local root = if character then character:FindFirstChild("HumanoidRootPart") else nil
	local goalSpec = run.goal
	local goalLabel = if type(goalSpec) == "table" and type(goalSpec.name) == "string" then goalSpec.name else "the goal"
	if not character or not humanoid or not root or not root:IsA("BasePart") then
		return Report.notAttempted("no_character", nil, goalLabel)
	end
	local settings, group, controller, standing = Live.read(character)
	if not settings then
		return Report.notAttempted("no_character", nil, goalLabel)
	elseif controller == "controller_manager" then
		return Report.notAttempted("controller", nil, goalLabel)
	end
	local goalEnd = endOf(refs, goalSpec)
	if goalEnd == nil then
		return Report.notAttempted("goal_not_loaded", nil, goalLabel)
	end
	local goal, goalAncestry = Place.target(goalEnd)
	if not goal then
		return Report.notAttempted("goal_not_loaded", nil, goalLabel)
	end

	-- the world as this client has it, without the character itself, with the hazards only a script reveals
	local hazards: { BasePart } = {}
	for _, value in refs:GetChildren() do
		if value:IsA("ObjectValue") and string.sub(value.Name, 1, 6) == "Hazard" then
			local part = value.Value
			if part and part:IsA("BasePart") then
				table.insert(hazards, part)
			end
		end
	end
	local world = RobloxWorld.new({ group = group, hazards = hazards, ignore = { character :: Instance }, yieldAfter = YIELD_AFTER })

	-- the course: named, or the goal's top-level Folder or Model (as Place.plan)
	local roots: { { string } }
	local course = run.course
	if course == "Workspace" then
		roots = { { "Workspace" } }
	elseif type(course) == "table" then
		roots = {}
		for _, name in course do
			local value = refs:FindFirstChild(tostring(name))
			local inst = if value and value:IsA("ObjectValue") then value.Value else nil
			if inst then
				table.insert(roots, RobloxWorld.ancestry(inst))
			end
		end
		if #roots == 0 then
			roots = { { "Workspace" } }
		end
	else
		local top: Instance? = nil
		if goalAncestry and goalAncestry[2] then
			top = workspace:FindFirstChild(goalAncestry[2])
		end
		roots = Course.defaultRoots(goalAncestry, top ~= nil and (top:IsA("Folder") or top:IsA("Model")))
	end

	local m = Mover.new(settings)
	local used = numbers(m)
	local feet = root.Position - Vector3.new(0, standing, 0)
	local timeout = tonumber(run.timeout) or 60
	local plan, track = Pathfinder.plan(world, Mover.new(withOverrides(settings, run.plan_agent)), {
		start = { point = feet :: any },
		goal = goal,
		courseRoots = roots,
		budgetSeconds = math.min(20, timeout / 3),
	})
	local goalName = if goal.ref ~= nil then Route.name(world, goal.ref) else goalLabel
	if plan.stopped then
		return Report.notAttempted("stopped", plan, goalName)
	elseif not plan.reachable or not track then
		return Report.notAttempted("not_reachable", plan, goalName)
	end

	local goalPoint: vector
	local radius: number
	local box = goal.box
	if box then
		goalPoint = box.center + box.up * (box.size.y / 2)
		radius = vector.magnitude(box.size) / 2 + 0.5 + m.bodyWidth / 2
	else
		goalPoint, radius = (goal.point or feet) :: any, 3
	end

	-- the default controls off, so they don't override the follower (the test ends with the run, so they
	-- are switched back on only for a next run's sake)
	local controls: any = nil
	pcall(function()
		local scripts = player:FindFirstChildOfClass("PlayerScripts")
		local module = if scripts then scripts:FindFirstChild("PlayerModule") else nil
		if module and module:IsA("ModuleScript") then
			controls = (require :: any)(module):GetControls()
			controls:Disable()
		end
	end)

	-- A Play test's first moments stutter (long frames while the place loads), and a take-off can't be placed
	-- with frames like that: the drive starts once they come evenly, or after EVEN_WAIT seconds. The follower
	-- is given the frames seen meanwhile: it keeps the newest of them, the ones that ended the wait (the
	-- start-up's don't come again), and paces its first run-up from them.
	local seen: { number } = {}
	local w0 = os.clock()
	while not Follow.even(seen) and os.clock() - w0 < EVEN_WAIT and pkg:GetAttribute("Go") == index do
		table.insert(seen, RunService.Heartbeat:Wait())
	end
	local follow = Follow.new(track, m, { timeout = timeout, goal = goalPoint, goalRadius = radius, goalBox = box, frames = seen })
	-- the drive loop; whatever happens in it, the character is stopped and the controls come back
	local drove, failure = pcall(function()
		local dt = 0
		while true do
			-- the server has moved on to another run (its wait for this one ended): stop driving
			if pkg:GetAttribute("Go") ~= index then
				break
			end
			local alive = root.Parent ~= nil and humanoid.Parent ~= nil
			local state = humanoid:GetState()
			local obs: Follow.Obs = {
				pos = (root.Position - Vector3.new(0, standing, 0)) :: any,
				vel = root.AssemblyLinearVelocity :: any,
				-- FloorMaterial lags a take-off by a frame or two; the state doesn't
				grounded = humanoid.FloorMaterial ~= Enum.Material.Air and state ~= Enum.HumanoidStateType.Jumping and state ~= Enum.HumanoidStateType.Freefall,
				health = if alive then humanoid.Health else 0,
				swimming = state == Enum.HumanoidStateType.Swimming,
			}
			local cmd = Follow.step(follow, obs, dt)
			if Follow.outcome(follow) or not alive then
				break
			end
			humanoid:Move(cmd.move :: any, false)
			if cmd.jump then
				humanoid:ChangeState(Enum.HumanoidStateType.Jumping)
			end
			dt = RunService.Heartbeat:Wait()
		end
	end)
	pcall(function()
		if humanoid.Parent ~= nil then
			humanoid:Move(Vector3.zero, false)
		end
		if controls then
			controls:Enable()
		end
	end)
	if not drove then
		error(failure, 0)
	end

	local at = (root.Position - Vector3.new(0, standing, 0)) :: any
	local gone = root.Parent == nil or humanoid.Parent == nil
	local outcome: Follow.Outcome = Follow.outcome(follow)
		or {
			result = if gone then "died" else "timeout",
			segment = follow.seg,
			at = at,
			detail = if gone then "the character was removed" else "the run's server stopped waiting for it",
		}
	local now = used
	local again = if humanoid.Parent ~= nil then Live.read(character) else nil
	if again then
		now = numbers(Mover.new(again))
	end
	return Report.followed(plan, outcome, Follow.log(follow), follow.t, used, now, goalName, Follow.frames(follow))
end

-- Runs every run of the package's request in order, each after the server's go, and sends each report.
function Client.run(pkg: Instance)
	local requestValue = pkg:WaitForChild("Request", 10)
	local event = pkg:WaitForChild("Report", 30)
	if not requestValue or not requestValue:IsA("StringValue") or not event or not event:IsA("RemoteEvent") then
		return
	end
	local request = HttpService:JSONDecode(requestValue.Value)
	for i, run in request.runs do
		local t0 = os.clock()
		-- the server's go for this run, or for a later one (it made this run's report itself: skip it)
		while (tonumber(pkg:GetAttribute("Go")) or 0) < i do
			if os.clock() - t0 > GO_WAIT or pkg.Parent == nil then
				return
			end
			task.wait(0.05)
		end
		if pkg:GetAttribute("Go") ~= i then
			continue
		end
		local ok, report = xpcall(one, function(err: any): string
			return tostring(err) .. "\n" .. debug.traceback()
		end, pkg, run, i)
		if not ok then
			report = { reached = false, followed = false, summary = "The follower failed: " .. string.sub(tostring(report), 1, 600), error = "follower_error" }
		end
		event:FireServer(i, HttpService:JSONEncode(report))
	end
end

return Client
