-- Runs a Follow on a FakeBody until it has an outcome (the follower's CLI tests).
local FakeWorld = require("../pathfinder/FakeWorld")
local Mover = require("../../pathfinder/Mover")
local Pathfinder = require("../../pathfinder/Pathfinder")
local Follow = require("../../follower/Follow")
local FakeBody = require("./FakeBody")
local v = vector.create

local Sim = {}

Sim.m = Mover.new()

local function target(t)
	if type(t) == "vector" then
		return { point = t }
	end
	return { box = t.box, ref = t }
end

-- Plans on `w` with the real core. o = { start, goal, roots?, mover? }: a point or a FakeWorld part each.
-- Returns the result, the track, the goal's point and its radius (as Pathfinder judges "at the goal").
function Sim.plan(w, o)
	local m = o.mover or Sim.m
	local r, track = Pathfinder.plan(w, m, {
		start = target(o.start),
		goal = target(o.goal),
		courseRoots = o.roots or { { "Workspace", "Obby" } },
	})
	local goalPoint, radius
	Sim.lastGoalBox = nil
	if type(o.goal) == "vector" then
		goalPoint, radius = o.goal, 3
	else
		local box = o.goal.box
		Sim.lastGoalBox = box
		goalPoint = box.center + box.up * (box.size.y / 2)
		radius = vector.magnitude(box.size) / 2 + 0.5 + m.bodyWidth / 2
	end
	return r, track, goalPoint, radius
end

-- Follows `track` from `start` (a point at the feet); the goal's box is the last Sim.plan's unless o.goalBox says
-- otherwise (false: none). o = { seed?, timeout?, mover?, lag? (frames between a jump's
-- command and the jump, for the body and the follower both; default 0), groundLag? (frames the body still says
-- it stands after a take-off), frame? (every frame this long, instead of the seeded 20 to 76 ms), frames? ({ lo, hi }:
-- seeded frames spread evenly between the two), before? (called with the
-- body, the follow and the elapsed time before every frame), after? (called with the body and the frame's length
-- once it has run), warm? (frame lengths the follower has seen before its first step, as the client's wait gives
-- it), cap? (seconds of frames, default 120; the body simulates 1/15 s of a frame at most, F18) }. A `hitch` set
-- on the body is the next frame's length as it is, whatever `frame` or `frames` say.
-- Returns { outcome?, time, log, body, samples = { { t, pos, vel, grounded, floor, move } }, follow }.
function Sim.run(w, track, start, goalPoint, radius, o)
	o = o or {}
	local m = o.mover or Sim.m
	local body = FakeBody.new(w, m, start, o.seed or 1)
	body.lag = o.lag or 0
	body.groundLag = o.groundLag or 0
	local goalBox = o.goalBox
	if goalBox == nil then
		goalBox = Sim.lastGoalBox
	end
	local f = Follow.new(track, m, { timeout = o.timeout or 60, goal = goalPoint, goalRadius = radius, goalBox = goalBox or nil, lag = o.lag, frames = o.warm })
	local t, dt = 0, 0
	local samples = {}
	local outcome = nil
	while t < (o.cap or 120) do
		if o.before then
			o.before(body, f, t)
		end
		local obs = FakeBody.obs(body)
		local sample = { t = t, pos = obs.pos, vel = obs.vel, grounded = obs.grounded, floor = FakeBody.standingOn(body), move = nil }
		table.insert(samples, sample)
		local cmd = Follow.step(f, obs, dt)
		sample.move = cmd.move
		outcome = Follow.outcome(f)
		if outcome then
			break
		end
		local hitch = body.hitch
		dt = o.frame or FakeBody.frame(body)
		if hitch then
			body.hitch = nil
			dt = hitch
		elseif o.frames then
			-- frames spread evenly between two lengths (a steadier machine than the default's 20 to 76 ms)
			dt = o.frames[1] + (o.frames[2] - o.frames[1]) * ((dt - 0.020) / 0.056) ^ (1 / 3)
		end
		FakeBody.apply(body, cmd, dt)
		if o.after then
			o.after(body, dt)
		end
		t += dt
	end
	return { outcome = outcome, time = t, log = Follow.log(f), body = body, samples = samples, follow = f }
end

-- Plan, then follow from the plan's start. Returns Sim.run's table with `plan` added.
function Sim.go(w, o)
	local r, track, goalPoint, radius = Sim.plan(w, o)
	if not r.reachable or not track then
		return { plan = r, outcome = nil, time = 0, log = {}, samples = {} }
	end
	local start = o.start
	if type(start) ~= "vector" then
		start = start.box.center + start.box.up * (start.box.size.y / 2)
	end
	local out = Sim.run(w, track, start, goalPoint, radius, o)
	out.plan, out.track = r, track
	return out
end

function Sim.world()
	return FakeWorld.new()
end

return Sim
