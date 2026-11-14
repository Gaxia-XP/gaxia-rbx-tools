-- Follow's failures (plugin/follower/Follow.luau): fell, stuck, died and timeout end a run with the segment and
-- the spot. Each course is planned on one world and run on another that differs from it.
local H = require("../pathfinder/harness")
local Sim = require("./Sim")
local Physics = require("../../pathfinder/Physics")
local check = H.check
local v = vector.create

local m = Sim.m
local LIMIT = Physics.realLimit(m, 0)

-- A: 12 x 1 x 6 with its far edge at x = 0, B: 30 x 1 x 6 a 6-stud gap on. `change` edits the world the run uses.
local function course(change, withB)
	local function build(run)
		local w = Sim.world()
		w:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(12, 1, 6) })
		local B = nil
		if not run or withB ~= false then
			B = w:add({ path = "Workspace.Obby.B", center = v(6 + 15, 0, 0), size = v(30, 1, 6) })
		end
		if run and change then
			change(w)
		end
		return w, B
	end
	local planned, B = build(false)
	local r, track, goalPoint, radius = Sim.plan(planned, { start = v(-8, 0.5, 0), goal = v(30, 0.5, 0) })
	assert(r.reachable and track, r.summary)
	local _ = B
	return track, goalPoint, radius, function()
		return (build(true))
	end
end

-- the landing floor is gone
do
	local track, goal, radius, world = course(nil, false)
	local run = Sim.run(world(), track, v(-8, 0.5, 0), goal, radius, { seed = 1 })
	local o = run.outcome
	check("the landing floor is gone: fell", o ~= nil and o.result == "fell", o and o.result)
	check("... at the jump's segment, with the spot under the floors", o ~= nil and o.segment == 2 and o.at.y < 0, o and o.segment)
	check("... the log has one entry per segment tried, the last one failed", #run.log == 2 and run.log[1].result == "done" and run.log[2].result == "fell", #run.log)
	check("... and the run ended soon after the fall", run.time < 3, run.time)
end

-- a wall across the walk
do
	local track, goal, radius, world = course(function(w)
		w:add({ path = "Workspace.Obby.Wall", center = v(-4, 6, 0), size = v(1, 12, 6) })
	end)
	local run = Sim.run(world(), track, v(-8, 0.5, 0), goal, radius, { seed = 1 })
	local o = run.outcome
	check("a wall across the walk: stuck", o ~= nil and o.result == "stuck" and o.segment == 1, o and o.result)
	check("... within 4 s", run.time <= 4, run.time)
	check("... standing before the wall", o ~= nil and o.at.x < -4, o and o.at)
end

-- a kill brick on the landing floor, after the jump
do
	local track, goal, radius, world = course(function(w)
		w:add({ path = "Workspace.Obby.Lava", center = v(16, 0.75, 0), size = v(2, 0.5, 6), hazard = true, collide = false })
	end)
	local run = Sim.run(world(), track, v(-8, 0.5, 0), goal, radius, { seed = 1 })
	local o = run.outcome
	check("health 0 on a kill brick: died", o ~= nil and o.result == "died", o and o.result)
	check("... on the walk after the jump, with the spot", o ~= nil and o.segment == 3 and o.at.x > 13 and o.at.x < 18, o and o.segment)
	check("... the log's last entry died", run.log[#run.log] ~= nil and run.log[#run.log].result == "died")
end

-- final review 1 and 2: an up-jump that falls back onto the take-off floor. B is 1 stud on and 5 up, the goal a
-- point at its far end; in the world of the run a low slab over the take-off cuts the jump short. The failed
-- move is the jump, not the walk after it, and the run is not "reached"
do
	local function build(run)
		local w = Sim.world()
		w:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(12, 1, 6) })
		local B = w:add({ path = "Workspace.Obby.B", center = v(1 + 6, 5, 0), size = v(12, 1, 6) })
		if run then
			w:add({ path = "Workspace.Obby.Lid", center = v(-3, 0.5 + m.bodyHeight + 2 + 0.5, 0), size = v(6, 1, 6) })
		end
		return w, B
	end
	local planned, B = build(false)
	local _ = B
	local r, track, goal, radius = Sim.plan(planned, { start = v(-8, 0.5, 0), goal = v(11, 5.5, 0) })
	assert(r.reachable and track and #track == 3, r.summary)
	local world = build(true)
	local run = Sim.run(world, track, v(-8, 0.5, 0), goal, radius, { seed = 1 })
	local o = run.outcome
	check("an up-jump that falls back: not reached", o ~= nil and o.result ~= "reached", o and o.result)
	check("... it is the jump that failed, with where it came down", o ~= nil and o.result == "fell" and o.segment == 2 and o.at.y < 1, o and `{o.result} {o.segment}`)
	check("... and the detail says it landed under the planned landing", o ~= nil and string.find(o.detail or "", "under the planned landing", 1, true) ~= nil, o and o.detail)
	check("... the log's last entry is the jump, fell", run.log[#run.log] ~= nil and run.log[#run.log].segment == 2 and run.log[#run.log].result == "fell")
end

-- final review 1: "reached" is the planner's own rule (the standing body overlaps the goal's box), not a flat
-- distance: under a goal 6 studs overhead the character is not at it
do
	local w = Sim.world()
	w:add({ path = "Workspace.Obby.Floor", center = v(0, 0, 0), size = v(20, 1, 20) })
	local high = w:add({ path = "Workspace.Obby.High", center = v(0, 12, 0), size = v(8, 1, 8) })
	local goal = high.box.center + high.box.up * 0.5
	local run = Sim.run(w, {}, v(0, 0.5, 0), goal, 6, { seed = 1, timeout = 1, goalBox = high.box })
	check("standing under a goal 6 studs overhead is not reached", run.outcome ~= nil and run.outcome.result ~= "reached", run.outcome and run.outcome.result)
	local onIt = Sim.run(w, {}, v(0, 12.5, 0), goal, 6, { seed = 1, timeout = 1, goalBox = high.box })
	check("standing on it is", onIt.outcome ~= nil and onIt.outcome.result == "reached" and onIt.time == 0, onIt.outcome and onIt.outcome.result)
	-- a point goal: within 3 studs flat and 6 up or down, as the planner counts it
	local near = Sim.run(w, {}, v(2, 0.5, 0), v(0, 0.5, 0), 3, { seed = 1, timeout = 1, goalBox = false })
	local below = Sim.run(w, {}, v(0, 0.5, 0), v(0, 9, 0), 3, { seed = 1, timeout = 1, goalBox = false })
	check("a point goal 2 studs away on the same floor is reached", near.outcome ~= nil and near.outcome.result == "reached")
	check("a point goal 8.5 studs overhead is not", below.outcome ~= nil and below.outcome.result ~= "reached", below.outcome and below.outcome.result)
end

-- a timeout
do
	local w = Sim.world()
	w:add({ path = "Workspace.Obby.Floor", center = v(0, 0, 0), size = v(50, 1, 6) })
	local run = Sim.go(w, { start = v(-20, 0.5, 0), goal = v(20, 0.5, 0), seed = 2, timeout = 1 })
	local o = run.outcome
	check("timeout 1 on a 40-stud walk: timeout", o ~= nil and o.result == "timeout" and o.segment == 1, o and o.result)
	check("... at 1.0 s, give or take a frame", math.abs(run.time - 1) <= 0.08, run.time)
end

-- Review Focus 1: one 250 ms frame as the body starts the jump's run-up, on a gap at 85 % of the limit
do
	local air, honest, n = 0, true, 0
	for seed = 1, 20 do
		local w = Sim.world()
		w:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(12, 1, 6) })
		local B = w:add({ path = "Workspace.Obby.B", center = v(LIMIT * 0.85 + 6, 0, 0), size = v(12, 1, 6) })
		local hitched = false
		local run = Sim.go(w, {
			start = v(-8, 0.5, 0),
			goal = B,
			seed = seed,
			before = function(body, f)
				if not hitched and f.seg == 2 then
					hitched = true
					body.hitch = 0.25
				end
			end,
		})
		n += if hitched then 1 else 0
		air += run.body.airJumps
		local o = run.outcome
		honest = honest and o ~= nil and (o.result == "reached" or (o.result == "fell" and o.segment == 2))
	end
	check("every run had its hitch at the take-off", n == 20, n)
	check("a hitch at the take-off never jumps from the air", air == 0, air)
	check("... and every run either reaches the goal or says it fell at that jump", honest)
end

H.done()
