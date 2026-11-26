--!strict
-- A followed run on the player's client (design 6): for each run of the request, wait for the server's go, read
-- the live character, plan with the core, switch the default controls off, drive the character frame by frame
-- with what Follow answers, and send the report to the run's server code. When the plan says the goal is out of
-- reach, the run tries what might open the way first (design 8.4, trying the unknowns): it walks to each
-- ProximityPrompt it can reach, nearest first, holds it as a player would, reads the place again and plans
-- again; the report says what each one did.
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
local TRIES = 6 -- prompts a run presses at most when its goal is out of reach (design 8.4: about 6)
local HOLD_OVER = 0.5 -- seconds a prompt is held past its HoldDuration (F7a: 0.2 over was not enough)
local SETTLE = 1 -- seconds after a prompt fired before the place is read again (a door needs time to open)
local PROMPT_REACH = 3 -- a prompt that is not on a part is pressed from within this many studs (F7a: fired from 3;
-- the planner's own rule for a point). One on a part is walked up to: the part is the goal.
local PROMPT_PLAN = 3 -- seconds a plan to a prompt may take: the run's clock runs while it tries things
local SHOWN_WAIT = 1 -- seconds a prompt is given to show itself before it is held (one not shown can't fire)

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

-- Where a prompt is: its part, attachment or model.
local function promptPlace(prompt: ProximityPrompt): Vector3?
	local parent = prompt.Parent
	if parent and parent:IsA("BasePart") then
		return parent.Position
	elseif parent and parent:IsA("Attachment") then
		return parent.WorldPosition
	elseif parent and parent:IsA("Model") then
		return parent:GetPivot().Position
	end
	return nil
end

-- Holds a prompt as a player would: for its HoldDuration and HOLD_OVER more, or until it fires. True when it
-- fired (ProximityPrompt.Triggered on this client). With several prompts in range
-- only the one nearest the middle of the view is on screen, and holding another does nothing (F22): so the view
-- is turned to the prompt's place `at` first, as a player would turn it, and `shown` (is it on screen?) is
-- waited for. The camera gets its own mode back after.
local function press(prompt: ProximityPrompt, at: Vector3, shown: () -> boolean): boolean
	local camera = workspace.CurrentCamera
	local mode = if camera then camera.CameraType else nil
	if camera and (at - camera.CFrame.Position).Magnitude > 0.5 then
		camera.CameraType = Enum.CameraType.Scriptable
		camera.CFrame = CFrame.lookAt(camera.CFrame.Position, at)
	end
	local s0 = os.clock()
	while not shown() and os.clock() - s0 < SHOWN_WAIT do
		RunService.Heartbeat:Wait()
	end
	local fired = false
	local conn = prompt.Triggered:Connect(function()
		fired = true
	end)
	prompt:InputHoldBegin()
	local t0 = os.clock()
	while not fired and os.clock() - t0 < prompt.HoldDuration + HOLD_OVER do
		RunService.Heartbeat:Wait()
	end
	prompt:InputHoldEnd()
	if not fired then
		task.wait(0.2)
	end
	conn:Disconnect()
	if camera and mode then
		camera.CameraType = mode
	end
	return fired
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
	local function readWorld()
		return RobloxWorld.new({ group = group, hazards = hazards, ignore = { character :: Instance }, yieldAfter = YIELD_AFTER })
	end
	local world = readWorld()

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
	local planner = Mover.new(withOverrides(settings, run.plan_agent))
	local used = numbers(m)
	local timeout = tonumber(run.timeout) or 60
	-- the run's clock: it starts when the first drive does (the first plan and the wait for even frames are not
	-- the follower's time), or after the first plan when the run has to try things first
	local started = os.clock()
	local tried: { Report.Tried } = {}
	local function feetNow(): vector
		return (root.Position - Vector3.new(0, standing, 0)) :: any
	end
	local function planTo(target: Pathfinder.Target, seconds: number?): (Route.Result, Route.Track?)
		return Pathfinder.plan(world, planner, {
			start = { point = feetNow() },
			goal = target,
			courseRoots = roots,
			budgetSeconds = seconds or math.min(20, timeout / 3),
		})
	end

	-- One drive along a track, to where it ends: the outcome. Before the first one the default controls go off,
	-- so they don't override the follower (the test ends with the run, so they are switched back on only for a
	-- next run's sake), and the run waits for even frames: a Play test's first moments stutter (long frames
	-- while the place loads), and a take-off can't be placed with frames like that. The drive starts once they
	-- come evenly, or after EVEN_WAIT seconds. The follower is given the frames seen meanwhile: it keeps the
	-- newest of them, the ones that ended the wait (the start-up's don't come again), and paces its first
	-- run-up from them.
	local controls: any = nil
	local seen: { number }? = nil
	local spent = 0
	local last: Follow.Follow? = nil
	local function restore()
		pcall(function()
			if humanoid.Parent ~= nil then
				humanoid:Move(Vector3.zero, false)
			end
			if controls then
				controls:Enable()
			end
		end)
	end
	local function drive(track: Route.Track, to: vector, radius: number, box: any): Follow.Outcome
		if seen == nil then
			pcall(function()
				local scripts = player:FindFirstChildOfClass("PlayerScripts")
				local module = if scripts then scripts:FindFirstChild("PlayerModule") else nil
				if module and module:IsA("ModuleScript") then
					controls = (require :: any)(module):GetControls()
					controls:Disable()
				end
			end)
			local frames: { number } = {}
			local w0 = os.clock()
			while not Follow.even(frames) and os.clock() - w0 < EVEN_WAIT and pkg:GetAttribute("Go") == index do
				table.insert(frames, RunService.Heartbeat:Wait())
			end
			seen = frames
			if #tried == 0 then
				started = os.clock()
			end
		end
		local left = math.max(1, timeout - (os.clock() - started))
		local follow = Follow.new(track, m, { timeout = left, goal = to, goalRadius = radius, goalBox = box, frames = seen })
		last = follow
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
					pos = feetNow(),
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
		end)
		if not drove then
			restore()
			error(failure, 0)
		end
		spent += follow.t
		local gone = root.Parent == nil or humanoid.Parent == nil
		return Follow.outcome(follow)
			or {
				result = if gone then "died" else "timeout",
				segment = follow.seg,
				at = feetNow(),
				detail = if gone then "the character was removed" else "the run's server stopped waiting for it",
			}
	end

	local plan, track = planTo(goal)
	started = os.clock()
	if not plan.reachable and not plan.stopped then
		-- the goal is out of reach: the course's prompts that can be reached are pressed, nearest first, and
		-- the place is read and planned again after each that fires. All of it runs on the run's own clock.
		-- shown: nil until the prompt shows or hides itself (one already on screen says nothing)
		type Candidate = { prompt: ProximityPrompt, pos: Vector3, shown: boolean? }
		local prompts: { Candidate } = {}
		local watching: { RBXScriptConnection } = {}
		for _, d in workspace:GetDescendants() do
			if d:IsA("ProximityPrompt") and d.Enabled and d.Parent and Course.contains(roots, RobloxWorld.ancestry(d.Parent)) then
				local pos = promptPlace(d)
				if pos then
					local c: Candidate = { prompt = d, pos = pos, shown = nil }
					table.insert(prompts, c)
					table.insert(watching, d.PromptShown:Connect(function()
						c.shown = true
					end))
					table.insert(watching, d.PromptHidden:Connect(function()
						c.shown = false
					end))
				end
			end
		end
		while #tried < TRIES and #prompts > 0 and os.clock() - started < timeout and pkg:GetAttribute("Go") == index do
			local here = root.Position
			local best = 1
			for i, c in prompts do
				if (c.pos - here).Magnitude < (prompts[best].pos - here).Magnitude then
					best = i
				end
			end
			local c = table.remove(prompts, best) :: Candidate
			if not c.prompt.Enabled or not c.prompt:IsDescendantOf(workspace) then
				continue
			end
			local parent = c.prompt.Parent
			local entry: Report.Tried = {
				what = if parent then (string.gsub(parent:GetFullName(), "^Workspace%.", "")) else c.prompt.Name,
				how = "prompt",
				result = "not reached",
			}
			table.insert(tried, entry)
			-- the way to it: up to its part (a body that touches the part's box, as for any goal part), or to
			-- within PROMPT_REACH of its place
			local target: Pathfinder.Target = { point = c.pos :: any }
			if parent and parent:IsA("BasePart") then
				target = Place.target(parent) or target
			end
			local toPrompt, way = planTo(target, PROMPT_PLAN)
			entry.detail = toPrompt.summary
			if toPrompt.reachable and way then
				local tbox = target.box
				local outcome = if tbox
					then drive(way, tbox.center + tbox.up * (tbox.size.y / 2), vector.magnitude(tbox.size) / 2 + 0.5 + m.bodyWidth / 2, tbox)
					else drive(way, c.pos :: any, PROMPT_REACH, nil)
				entry.detail = if outcome.result == "reached" then nil else string.format("%s: %s", outcome.result, outcome.detail or "")
				if outcome.result == "died" or outcome.result == "timeout" then
					entry.result = "failed"
					break
				elseif outcome.result == "reached" then
					local fired = press(c.prompt, c.pos, function(): boolean
						return c.shown == true
					end)
					if fired then
						entry.result = "pressed"
						task.wait(SETTLE)
						world = readWorld()
						plan, track = planTo(goal, math.clamp(timeout - (os.clock() - started), 1, 10))
						entry.opened = plan.reachable
						if plan.reachable or plan.stopped then
							break
						end
					else
						entry.result = "not fired"
						entry.detail = if c.shown == false then "the prompt was not on screen" else nil
					end
				end
			end
		end
		for _, conn in watching do
			conn:Disconnect()
		end
	end
	local goalName = if goal.ref ~= nil then Route.name(world, goal.ref) else goalLabel
	if plan.stopped then
		restore()
		return Report.withTried(Report.notAttempted("stopped", plan, goalName), tried)
	elseif not plan.reachable or not track then
		restore()
		return Report.withTried(Report.notAttempted("not_reachable", plan, goalName), tried)
	end

	local goalPoint: vector
	local radius: number
	local box = goal.box
	if box then
		goalPoint = box.center + box.up * (box.size.y / 2)
		radius = vector.magnitude(box.size) / 2 + 0.5 + m.bodyWidth / 2
	else
		goalPoint, radius = (goal.point or feetNow()) :: any, 3
	end
	local outcome = drive(track, goalPoint, radius, box)
	restore()
	local now = used
	local again = if humanoid.Parent ~= nil then Live.read(character) else nil
	if again then
		now = numbers(Mover.new(again))
	end
	local follow = last :: Follow.Follow
	return Report.withTried(Report.followed(plan, outcome, Follow.log(follow), spent, used, now, goalName, Follow.frames(follow)), tried)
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
