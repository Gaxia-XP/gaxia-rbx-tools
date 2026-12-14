--!strict
-- A followed run on the player's client (design 6): for each run of the request, wait for the server's go, read
-- the live character, plan with the core, switch the default controls off, drive the character frame by frame
-- with what Follow answers, and send the report to the run's server code. When the plan says the goal is out of
-- reach, the run tries what might open the way first (design 8.4, trying the unknowns): it walks to each
-- ProximityPrompt it can reach, nearest first, holds it as a player would, reads the place again and plans
-- again; and it rides each moving platform it can get to (Ride.luau, fact F23) and plans again from where it
-- gets off. The report says what each one did.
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
local Physics = require("../pathfinder/Physics")
local Follow = require("./Follow")
local Run = require("./Run")
local Report = require("./Report")
local Ride = require("./Ride")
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
local MOVED = 0.25 -- a block this far from where it was is a moving one
local WATCH_QUIET = 3 -- seconds the course's blocks are watched for one that moves, when the goal is out of reach
local WATCH = 15 -- seconds a block that moves is watched for the two ends of its way
local TURNED = 1.2 -- x its span travelled since the span last grew: both ends have been seen
local STILL = 4 -- seconds without moving after which a block that moved is no longer waited for
local RIDE_PLAN = 3 -- seconds a plan to a platform's side may take
local RIDE_TIME = 40 -- seconds one ride may take, the wait for the platform included
local RESPAWN = 10 -- seconds a run waits for the new character after a death (M2b)
local FELL_WAIT = 3 -- seconds a run waits, after a fall or a stall, for the body to stand or die (M2b)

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

-- One run of the request (M2b: a run that goes on). For each goal of the run's list, in order and on one clock:
-- plan, drive, read how the drive ended and ask Run what next: a new plan from where the body stands (after a
-- fall, a stall or a change of the character's numbers), the respawn after a death, the next goal, or the
-- report. Before a new plan that follows a failure the run tries what might open the way again (the course's
-- blocks watched, prompts pressed, platforms ridden). The run stops at the first goal it does not reach.
local function one(pkg: Instance, run: any, index: number): { [string]: any }
	local refs = pkg:FindFirstChild("refs") :: Instance
	local player = Players.LocalPlayer
	local character0 = player.Character
	local humanoid0 = if character0 then character0:FindFirstChildOfClass("Humanoid") else nil
	local root0 = if character0 then character0:FindFirstChild("HumanoidRootPart") else nil
	local specs: { any } = if type(run.goals) == "table" and #run.goals > 0 then run.goals else { run.goal }
	local function labelOf(spec: any): string
		return if type(spec) == "table" and type(spec.name) == "string" then spec.name else "the goal"
	end
	local goalLabel = labelOf(specs[1])
	if not character0 or not humanoid0 or not root0 or not root0:IsA("BasePart") then
		return Report.notAttempted("no_character", nil, goalLabel)
	end
	local settings0, group, controller, standing = Live.read(character0)
	if not settings0 then
		return Report.notAttempted("no_character", nil, goalLabel)
	elseif controller == "controller_manager" then
		return Report.notAttempted("controller", nil, goalLabel)
	end
	-- the character, re-read after a respawn
	local character: Model = character0
	local humanoid: Humanoid = humanoid0
	local root: BasePart = root0
	local settings: Mover.Settings = settings0
	local firstEnd = endOf(refs, specs[1])
	if firstEnd == nil then
		return Report.notAttempted("goal_not_loaded", nil, goalLabel)
	end
	local goal0, goalAncestry = Place.target(firstEnd)
	if not goal0 then
		return Report.notAttempted("goal_not_loaded", nil, goalLabel)
	end
	local goal: Pathfinder.Target = goal0

	local r = Run.new(#specs, function(p: any): string
		return if typeof(p) == "Instance" then (string.gsub(p:GetFullName(), "^Workspace%.", "")) else tostring(p)
	end)

	-- the world as this client has it, without the character itself, with the hazards only a script reveals
	-- and the parts this run learned (unless `skipLearned`)
	local hazards: { BasePart } = {}
	for _, value in refs:GetChildren() do
		if value:IsA("ObjectValue") and string.sub(value.Name, 1, 6) == "Hazard" then
			local part = value.Value
			if part and part:IsA("BasePart") then
				table.insert(hazards, part)
			end
		end
	end
	-- platforms that move are ridden, not planned on: the world is read without them
	local moving: { Instance } = {}
	local function readWorld(skipLearned: boolean?)
		local ignore: { Instance } = { character :: Instance }
		table.move(moving, 1, #moving, 2, ignore)
		local all: { BasePart } = hazards
		if not skipLearned and #Run.learned(r) > 0 then
			all = table.clone(hazards)
			for _, p in Run.learned(r) do
				table.insert(all, p)
			end
		end
		return RobloxWorld.new({ group = group, hazards = all, ignore = ignore, yieldAfter = YIELD_AFTER })
	end
	local world = readWorld()

	-- the course: named, or the first goal's top-level Folder or Model (as Place.plan)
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

	-- the course's blocks with a flat top a body can stand on (no kill parts), and where each was at the last
	-- plan: a block that moved since is watched for one that shuttles
	local decks: { Part } = {}
	local was: { [Part]: Vector3 } = {}
	for _, path in roots do
		local top: Instance? = game
		for _, name in path do
			top = if top == nil then nil elseif top == game and name == "Workspace" then workspace else top:FindFirstChild(name)
		end
		local all: { Instance } = if top then top:GetDescendants() else {}
		for _, d in all do
			if
				d:IsA("Part")
				and (was :: any)[d] == nil
				and d.Shape == Enum.PartType.Block
				and d.CanCollide
				and d.Size.X >= 2
				and d.Size.Z >= 2
				and d.CFrame.UpVector.Y > 0.99
				and not d:IsDescendantOf(character)
				and not RobloxWorld.isHazard(d)
				and not table.find(hazards, d)
			then
				table.insert(decks, d)
				was[d] = d.Position
			end
		end
	end
	local function snapshot()
		for _, d in decks do
			was[d] = d.Position
		end
	end
	local function anyMoved(): boolean
		for _, d in decks do
			if (d.Position - was[d]).Magnitude > MOVED then
				return true
			end
		end
		return false
	end

	local m = Mover.new(settings)
	local planner = Mover.new(withOverrides(settings, run.plan_agent))
	local used = numbers(m)
	local rawAt = Live.raw(humanoid)
	local timeout = tonumber(run.timeout) or 60
	-- the run's clock: it starts when the first drive does (the first plan and the wait for even frames are not
	-- the follower's time), or after the first plan when the run has to try things first. One clock for every goal.
	local started = os.clock()
	local clockSet = false
	local tried: { Report.Tried } = {}
	local watch = Live.watch(character, humanoid)
	local function feetNow(): vector
		return (root.Position - Vector3.new(0, standing, 0)) :: any
	end
	local function left(): number
		return timeout - (os.clock() - started)
	end
	local function planTo(target: Pathfinder.Target, seconds: number?): (Route.Result, Route.Track?)
		rawAt = Live.raw(humanoid)
		return Pathfinder.plan(world, planner, {
			start = { point = feetNow() },
			goal = target,
			courseRoots = roots,
			budgetSeconds = seconds or math.min(20, timeout / 3),
			avoid = Run.avoid(r) :: any,
		})
	end

	-- The default controls go off before the first drive (and again after a respawn), so they don't override the
	-- follower; the test ends with the run, so they are switched back on only for a next run's sake.
	local controls: any = nil
	local function controlsOff()
		pcall(function()
			local scripts = player:FindFirstChildOfClass("PlayerScripts")
			local module = if scripts then scripts:FindFirstChild("PlayerModule") else nil
			if module and module:IsA("ModuleScript") then
				controls = (require :: any)(module):GetControls()
				controls:Disable()
			end
		end)
	end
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
	local function hurtNow()
		local parts: { any }, cause: Run.Cause = Run.blame(watch.touches :: any, watch.hurtAt, watch.hurtFall, Physics.rise(m))
		Run.hurt(r, parts, cause, watch.hurtFall)
	end

	-- One drive along a track, to where it ends: the outcome. Before the first one the run waits for even frames:
	-- a Play test's first moments stutter (long frames while the place loads), and a take-off can't be placed
	-- with frames like that. The drive starts once they come evenly, or after EVEN_WAIT seconds. The follower is
	-- given the frames seen meanwhile. Health lost on the way teaches the run the part touched (the drive goes
	-- on). With `moves` (the plan's: a leg toward the goal, not a walk to a prompt or a platform) the drive also
	-- ends "changed" when the character's numbers change (in the air: once it lands), and flags a segment the
	-- plan walked, jumped or dropped that the body swam or climbed.
	local function drive(track: Route.Track, to: vector, radius: number, box: any, moves: { Route.Move }?): Follow.Outcome
		if seen == nil then
			controlsOff()
			local frames: { number } = {}
			local w0 = os.clock()
			while not Follow.even(frames) and os.clock() - w0 < EVEN_WAIT and pkg:GetAttribute("Go") == index do
				table.insert(frames, RunService.Heartbeat:Wait())
			end
			seen = frames
			if #tried == 0 and not clockSet then
				started = os.clock()
			end
			clockSet = true
		end
		local follow = Follow.new(track, m, { timeout = math.max(1, left()), goal = to, goalRadius = radius, goalBox = box, frames = seen })
		last = follow
		local changed: Follow.Outcome? = nil
		-- the drive loop; whatever happens in it, the character is stopped and the controls come back
		local drove, failure = pcall(function()
			local dt = 0
			local health = humanoid.Health
			local pending = false
			local segAt = follow.seg
			table.clear(watch.states)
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
				if alive and humanoid.Health > 0 and humanoid.Health < health - 0.01 then
					hurtNow()
				end
				health = humanoid.Health
				local cmd = Follow.step(follow, obs, dt)
				if Follow.outcome(follow) or not alive then
					break
				end
				if moves then
					if follow.seg ~= segAt then
						segAt = follow.seg
						table.clear(watch.states)
					end
					local s = track[follow.seg]
					local mv = if s then moves[s.move] else nil
					if s and mv then
						local swum = watch.states[Enum.HumanoidStateType.Swimming] and s.kind ~= "swim" and s.kind ~= "climb"
						local climbed = watch.states[Enum.HumanoidStateType.Climbing] and s.kind == "walk"
						if swum or climbed then
							local planned = if s.kind == "walk" then "walked" elseif s.kind == "drop" then "dropped" else "jumped"
							Run.flag(r, string.format("%s -> %s was %s, not %s", mv.from, mv.to, if swum then "swum" else "climbed", planned))
						end
					end
					if pending or #Run.differs(rawAt, Live.raw(humanoid)) > 0 then
						if obs.grounded then
							changed = { result = "changed", segment = follow.seg, at = obs.pos, detail = table.concat(Run.differs(rawAt, Live.raw(humanoid)), ", ") }
							break
						end
						pending = true
					end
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
			watch.stop()
			error(failure, 0)
		end
		spent += follow.t
		local gone = root.Parent == nil or humanoid.Parent == nil
		return changed
			or Follow.outcome(follow)
			or {
				result = if gone then "died" else "timeout",
				segment = follow.seg,
				at = feetNow(),
				detail = if gone then "the character was removed" else "the run's server stopped waiting for it",
			}
	end

	local plan: Route.Result
	local track: Route.Track?

	-- What might open the way, tried nearest first, with the place read and planned again after each: the
	-- course's blocks watched for ones that shuttle (ridden), its prompts that can be reached (pressed). All of
	-- it on the run's own clock, TRIES at most for the whole call.
	local function tryThings()
		-- shown: nil until the prompt shows or hides itself (one already on screen says nothing)
		type Candidate = { prompt: ProximityPrompt?, platform: Part?, path: Ride.Path?, pos: Vector3, shown: boolean? }
		local candidates: { Candidate } = {}
		local watching: { RBXScriptConnection } = {}

		-- the blocks are watched for ones that move: for WATCH_QUIET seconds when none does, else until each mover
		-- has gone TURNED times its span without the span growing (it has turned at both ends) or has stood
		-- still for STILL seconds (it only moved once), WATCH at most. `back`: it has come back a way after its
		-- span last grew (2 studs or a quarter of the span), so it shuttles; a block that slides one way never does.
		type Seen = { list: { vector }, span: number, travel: number, last: Vector3, moved: number, turned: boolean, back: boolean }
		local seenAt: { [Part]: Seen } = {}
		local any = false
		local w0 = os.clock()
		while pkg:GetAttribute("Go") == index do
			local now = os.clock()
			if now - w0 > WATCH or (not any and now - w0 > WATCH_QUIET) then
				break
			end
			local open = false
			for _, d in decks do
				if table.find(moving, d) then
					continue
				end
				local p = d.Position
				local g = seenAt[d]
				if g == nil and (p - was[d]).Magnitude > MOVED then
					g = { list = { was[d] :: any }, span = 0, travel = 0, last = was[d], moved = now, turned = false, back = false }
					seenAt[d] = g
					any = true
				end
				if g then
					local step = (p - g.last).Magnitude
					if step > 0.02 then
						table.insert(g.list, p :: any)
						g.travel += step
						g.last, g.moved = p, now
						local path = Ride.path(g.list)
						local span = if path then path.span else 0
						if span > g.span + 0.05 then
							g.span, g.travel = span, 0
						elseif path then
							g.back = g.back or g.travel >= math.max(2, 0.25 * span)
							g.turned = g.turned or g.travel >= TURNED * span
						end
					end
					if not g.turned and now - g.moved < STILL then
						open = true
					end
				end
			end
			if any and not open then
				break
			end
			task.wait(0.1)
		end
		-- a block that shuttles is a platform: it is ridden, and the world is read without it. One that only
		-- moved (a bridge slid into place, a crate that settled) stays in the world, where it is now.
		for d, g in seenAt do
			local path = Ride.path(g.list)
			if path and g.back and d.Parent ~= nil and d.CFrame.UpVector.Y > 0.99 then
				table.insert(candidates, { platform = d, path = path, pos = d.Position })
				table.insert(moving, d)
			end
		end
		if any then
			world = readWorld()
			plan, track = planTo(goal, math.clamp(left(), 1, 10))
		end

		for _, d in workspace:GetDescendants() do
			if d:IsA("ProximityPrompt") and d.Enabled and d.Parent and Course.contains(roots, RobloxWorld.ancestry(d.Parent)) then
				local pos = promptPlace(d)
				if pos then
					local c: Candidate = { prompt = d, pos = pos, shown = nil }
					table.insert(candidates, c)
					table.insert(watching, d.PromptShown:Connect(function()
						c.shown = true
					end))
					table.insert(watching, d.PromptHidden:Connect(function()
						c.shown = false
					end))
				end
			end
		end
		-- how far a candidate is: a prompt's place, or the nearer end of a platform's way
		local function far(c: Candidate, here: Vector3): number
			local path = c.path
			if path then
				return math.min(vector.magnitude(path.a - (here :: any)), vector.magnitude(path.b - (here :: any)))
			end
			return (c.pos - here).Magnitude
		end
		while
			#tried < TRIES
			and #candidates > 0
			and not plan.reachable
			and not plan.stopped
			and left() > 0
			and pkg:GetAttribute("Go") == index
			and humanoid.Parent ~= nil
			and humanoid.Health > 0
		do
			local here = root.Position
			local best = 1
			for i, c in candidates do
				if far(c, here) < far(candidates[best], here) then
					best = i
				end
			end
			local c = table.remove(candidates, best) :: Candidate
			local prompt, platform, path = c.prompt, c.platform, c.path
			if prompt then
				if not prompt.Enabled or not prompt:IsDescendantOf(workspace) then
					continue
				end
				local parent = prompt.Parent
				local entry: Report.Tried = {
					what = if parent then (string.gsub(parent:GetFullName(), "^Workspace%.", "")) else prompt.Name,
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
						local fired = press(prompt, c.pos, function(): boolean
							return c.shown == true
						end)
						if fired then
							entry.result = "pressed"
							task.wait(SETTLE)
							world = readWorld()
							plan, track = planTo(goal, math.clamp(left(), 1, 10))
							entry.opened = plan.reachable
						else
							entry.result = "not fired"
							entry.detail = if c.shown == false then "the prompt was not on screen" else nil
						end
					end
				end
			elseif platform and path and platform.Parent ~= nil then
				local entry: Report.Tried = {
					what = (string.gsub(platform:GetFullName(), "^Workspace%.", "")),
					how = "ride",
					result = "not reached",
				}
				table.insert(tried, entry)
				local cf = platform.CFrame
				local half: vector = (platform.Size / 2) :: any
				local right: vector, back: vector = cf.RightVector :: any, (-cf.LookVector) :: any
				local goalAt: vector = if goal.box then goal.box.center else (goal.point or feetNow())
				-- boarded at the end nearer the body when that end has a side to stand at which can be walked to,
				-- else at the other end
				local ends = { { path.a, path.b }, { path.b, path.a } }
				if vector.magnitude(path.b - feetNow()) < vector.magnitude(path.a - feetNow()) then
					ends = { ends[2], ends[1] }
				end
				local over = false
				for _, e in ends do
					local fromDocks = Ride.docks(world, m, e[1], half, right, back)
					local toDocks = Ride.docks(world, m, e[2], half, right, back)
					if #fromDocks == 0 or #toDocks == 0 then
						continue
					end
					local feet = feetNow()
					table.sort(fromDocks, function(x, y)
						return vector.magnitude(x.point - feet) < vector.magnitude(y.point - feet)
					end)
					table.sort(toDocks, function(x, y)
						return vector.magnitude(x.point - goalAt) < vector.magnitude(y.point - goalAt)
					end)
					local from, to = fromDocks[1], toDocks[1]
					local toDock, way = planTo({ point = from.point }, RIDE_PLAN)
					entry.detail = toDock.summary
					if not toDock.reachable or not way then
						continue
					end
					-- to within the planner's own rule for a point (3 studs); the ride walks the rest
					local outcome = drive(way, from.point, PROMPT_REACH, nil)
					if outcome.result ~= "reached" then
						entry.result = "failed"
						entry.detail = string.format(
							"on the way to it, %s: %s (at %.1f, %.1f, %.1f; segment %d of %d; dock %.1f, %.1f, %.1f)",
							outcome.result,
							outcome.detail or "",
							outcome.at.x,
							outcome.at.y,
							outcome.at.z,
							outcome.segment,
							#way,
							from.point.x,
							from.point.y,
							from.point.z
						)
						over = outcome.result == "died" or outcome.result == "timeout"
						break
					end
					local ride = Ride.new(m, {
						from = from,
						to = to,
						a = e[1],
						b = e[2],
						half = half,
						right = right,
						back = back,
						timeout = math.min(RIDE_TIME, math.max(1, left())),
					})
					local rode, failure = pcall(function()
						local dt = 0
						while pkg:GetAttribute("Go") == index and root:IsDescendantOf(workspace) and platform:IsDescendantOf(workspace) do
							local state = humanoid:GetState()
							local obs: Ride.Obs = {
								pos = feetNow(),
								vel = root.AssemblyLinearVelocity :: any,
								grounded = humanoid.FloorMaterial ~= Enum.Material.Air and state ~= Enum.HumanoidStateType.Jumping and state ~= Enum.HumanoidStateType.Freefall,
								health = humanoid.Health,
							}
							local cmd = Ride.step(ride, obs, platform.Position :: any, dt)
							if Ride.outcome(ride) then
								break
							end
							humanoid:Move(cmd.move :: any, false)
							dt = RunService.Heartbeat:Wait()
						end
					end)
					pcall(function()
						if humanoid:IsDescendantOf(workspace) then
							humanoid:Move(Vector3.zero, false)
						end
					end)
					if not rode then
						restore()
						watch.stop()
						error(failure, 0)
					end
					spent += ride.t
					local out = Ride.outcome(ride)
					if out and out.result == "rode" then
						entry.result, entry.detail = "rode", nil
						world = readWorld()
						plan, track = planTo(goal, math.clamp(left(), 1, 10))
						entry.opened = plan.reachable
					else
						entry.result = "failed"
						entry.detail = string.format(
							"%s (its way: %.1f, %.1f, %.1f to %.1f, %.1f, %.1f)",
							if out then out.detail or "" else "the run ended before it did",
							e[1].x,
							e[1].y,
							e[1].z,
							e[2].x,
							e[2].y,
							e[2].z
						)
					end
					break
				end
				if over then
					break
				end
			end
		end
		for _, conn in watching do
			conn:Disconnect()
		end
	end

	-- After a death: the new character, within RESPAWN seconds, read again (its numbers, its standing height,
	-- the movers, the touch watch), with the default controls off again.
	local function respawn(): boolean
		local old = character
		watch.stop()
		local t0 = os.clock()
		while os.clock() - t0 < RESPAWN and pkg:GetAttribute("Go") == index do
			local c = player.Character
			local h = if c then c:FindFirstChildOfClass("Humanoid") else nil
			local rp = if c then c:FindFirstChild("HumanoidRootPart") else nil
			if c and c ~= old and h and rp and rp:IsA("BasePart") and h.Health > 0 and c:IsDescendantOf(workspace) then
				-- the new character settles on its spawn first
				task.wait(SETTLE)
				local s, _, _, st = Live.read(c)
				if s then
					character, humanoid, root = c, h, rp
					settings, standing = s, st
					m = Mover.new(settings)
					planner = Mover.new(withOverrides(settings, run.plan_agent))
					watch = Live.watch(character, humanoid)
					controlsOff()
					return true
				end
			end
			task.wait(0.1)
		end
		return false
	end
	local function died(key: Run.Key?): Run.Verdict
		-- the moment health dropped (within the last second); a character removed with no drop seen (a void, a
		-- script) is blamed on now, with no fall
		local recent = os.clock() - watch.hurtAt < 1
		local at = if recent then watch.hurtAt else os.clock()
		local fall = if recent then watch.hurtFall else 0
		local parts: { any }, cause: Run.Cause = Run.blame(watch.touches :: any, at, fall, Physics.rise(m))
		local v = Run.died(r, key, feetNow(), parts, cause, fall)
		if v.act ~= "respawn" then
			return v
		end
		return Run.respawned(r, respawn())
	end
	-- the floor under the feet (a new plan that would start on a learned part ends the run)
	local function floorUnder(): Instance?
		local params = RaycastParams.new()
		params.FilterType = Enum.RaycastFilterType.Exclude
		params.FilterDescendantsInstances = { character }
		local hit = workspace:Raycast(root.Position, Vector3.new(0, -(standing + 2), 0), params)
		return if hit then hit.Instance else nil
	end

	-- One goal: legs of plan and drive until it is reached or the run ends. Its report.
	local function goTo(goalName: string, first: boolean): { [string]: any }
		local triedFrom = #tried
		local legs: { Report.Leg } = {}
		local lastOutcome: Follow.Outcome? = nil
		local box = goal.box
		local goalPoint: vector
		local radius: number
		if box then
			goalPoint = box.center + box.up * (box.size.y / 2)
			radius = vector.magnitude(box.size) / 2 + 0.5 + m.bodyWidth / 2
		else
			goalPoint, radius = (goal.point or feetNow()) :: any, 3
		end
		-- the goal's report: what was driven (or why nothing was), what the run stopped on, and the run's fields
		local function over(why: string?, extra: { string }): { [string]: any }
			local rep
			local lastLeg = legs[#legs]
			if lastLeg and lastOutcome then
				local now = used
				local again = if humanoid.Parent ~= nil then Live.read(character) else nil
				if again then
					now = numbers(Mover.new(again))
				end
				local earlier = table.move(legs, 1, #legs - 1, 1, {})
				rep = Report.followed(lastLeg.plan, lastOutcome, lastLeg.log, spent, used, now, goalName, if last then Follow.frames(last) else nil, earlier)
			else
				rep = Report.notAttempted((why or "not_reachable") :: any, plan, goalName)
			end
			if #extra > 0 then
				rep.summary ..= " " .. table.concat(extra, " ")
			end
			return Report.withRun(Report.withTried(rep, table.move(tried, triedFrom + 1, #tried, 1, {})), Run.fields(r))
		end
		local function ended(v: Run.Verdict): { [string]: any }
			return over(nil, { string.format("It stopped: %s.", v.detail or v.reason or "the run ended") })
		end
		local afterFailure = false
		while true do
			if pkg:GetAttribute("Go") ~= index then
				return over(nil, {})
			end
			world = readWorld()
			plan, track = planTo(goal, if first and #legs == 0 then nil else math.clamp(left(), 1, 10))
			if first and #legs == 0 and not clockSet then
				started = os.clock()
			end
			-- a plan that stands on a block which moved while the plan was made can't be followed as it is (the
			-- block is a floor only where it stood): the blocks are watched first, as when the goal is out of reach
			local suspect = false
			if plan.reachable then
				for _, d in decks do
					if (d.Position - was[d]).Magnitude > MOVED then
						local name = string.gsub(d:GetFullName(), "^Workspace%.", "")
						for _, mv in plan.moves do
							suspect = suspect or mv.from == name or mv.to == name
						end
					end
				end
			end
			if suspect or (not plan.reachable and not plan.stopped) or (afterFailure and anyMoved()) then
				tryThings()
			end
			snapshot()
			if humanoid.Parent == nil or humanoid.Health <= 0 then
				-- it died on the way to a prompt or a platform
				local v = died(nil)
				if v.act == "end" then
					return ended(v)
				end
				afterFailure = true
				continue
			end
			local on = Run.startsOn(r, floorUnder())
			if on then
				return ended(on)
			end
			if plan.stopped then
				-- after a leg the report is that leg's: the stopped plan's reason goes after it
				return over("stopped", if #legs > 0 then { "Then: " .. Report.notAttempted("stopped", plan, goalName).summary } else {})
			elseif not plan.reachable or not track then
				local extra: { string } = {}
				if #legs > 0 then
					table.insert(extra, "Then: " .. Report.notAttempted("not_reachable", plan, goalName).summary)
				end
				local avoided = Run.avoid(r)
				if #avoided > 0 then
					local names = {}
					for _, a in avoided do
						table.insert(names, string.format("%s -> %s (%s)", r.name(a.from), r.name(a.to), a.kind))
					end
					table.insert(extra, string.format("It failed %s %d times, and there is no route without it.", table.concat(names, ", "), Run.CAPS.tries))
				end
				local learned = Run.learned(r)
				if #learned > 0 then
					-- the goal planned once more without the parts learned: are they what closes it?
					local names = {}
					for _, p in learned do
						table.insert(names, r.name(p))
					end
					local without = Pathfinder.plan(readWorld(true), planner, {
						start = { point = feetNow() },
						goal = goal,
						courseRoots = roots,
						budgetSeconds = math.clamp(left(), 1, 10),
						avoid = avoided :: any,
					})
					table.insert(
						extra,
						if without.reachable
							then string.format("The parts it learned (%s) are what closes the route: without them the goal is in reach.", table.concat(names, ", "))
							else string.format("Without the parts it learned (%s) the goal is still out of reach.", table.concat(names, ", "))
					)
				end
				return over(nil, extra)
			end

			local outcome = drive(track, goalPoint, radius, box, plan.moves)
			local log = table.clone(Follow.log(last :: Follow.Follow))
			if outcome.result == "changed" then
				local seg = track[outcome.segment]
				table.insert(log, { segment = outcome.segment, move = if seg then seg.move else 0, result = "changed", time = 0 })
			end
			table.insert(legs, { plan = plan, log = log })
			lastOutcome = outcome
			for _, e in log do
				local s = track[e.segment]
				if e.result == "done" and s then
					Run.done(r, Run.keyOf(s, s.from or (if s.points then s.points[1] else nil) or feetNow()))
				end
			end
			local seg = track[outcome.segment]
			local key = if seg then Run.keyOf(seg, outcome.at) else nil
			local v: Run.Verdict
			if outcome.result == "reached" then
				return over(nil, {})
			elseif outcome.result == "timeout" then
				return over(nil, {})
			elseif outcome.result == "changed" then
				v = Run.changed(r, Run.differs(rawAt, Live.raw(humanoid)))
				local again = Live.read(character)
				if again then
					settings = again
					m = Mover.new(settings)
					planner = Mover.new(withOverrides(settings, run.plan_agent))
				end
			elseif outcome.result == "died" then
				v = died(key)
			else
				-- fell or stuck: wait until the body stands or is dead
				local w0 = os.clock()
				while os.clock() - w0 < FELL_WAIT and humanoid:IsDescendantOf(game) and humanoid.Health > 0 and humanoid.FloorMaterial == Enum.Material.Air do
					RunService.Heartbeat:Wait()
				end
				if not humanoid:IsDescendantOf(game) or humanoid.Health <= 0 then
					v = died(key)
				else
					v = Run.failed(r, key or Run.keyOf({ kind = "walk" } :: any, outcome.at), outcome.result :: any)
				end
			end
			if v.act == "end" then
				return ended(v)
			end
			afterFailure = outcome.result ~= "changed"
			if left() <= 0 then
				return over(nil, {})
			end
		end
	end

	local reps: { { [string]: any } } = {}
	local names: { string } = {}
	for g, spec in specs do
		local name = labelOf(spec)
		if g > 1 then
			local e = endOf(refs, spec)
			local t = if e ~= nil then Place.target(e) else nil
			if not t then
				names[g] = name
				table.insert(reps, Report.notAttempted("goal_not_loaded", nil, name))
				break
			end
			goal = t
		end
		names[g] = if goal.ref ~= nil then Route.name(world, goal.ref) else name
		local rep = goTo(names[g], g == 1)
		table.insert(reps, rep)
		if not rep.reached then
			break
		end
		Run.reached(r)
	end
	restore()
	watch.stop()
	if #specs == 1 then
		return reps[1]
	end
	for g = #names + 1, #specs do
		names[g] = labelOf(specs[g])
	end
	return Report.goals(reps, names)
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
