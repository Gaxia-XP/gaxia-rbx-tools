-- Follow walks a track (plugin/follower/Follow.luau) on a FakeBody with seeded frames of 20 to 76 ms.
local H = require("../pathfinder/harness")
local Sim = require("./Sim")
local check = H.check
local v = vector.create

local function flat(p)
	return v(p.x, 0, p.z)
end
-- the largest flat distance from a sample standing on a floor whose path matches `pattern` to the polyline of
-- the track's walk points
local function maxOff(run, pattern)
	local pts = {}
	for _, s in run.track do
		if s.kind == "walk" then
			for _, p in s.points do
				table.insert(pts, flat(p))
			end
		end
	end
	local worst = 0
	for _, smp in run.samples do
		local p = flat(smp.pos)
		local best = if smp.floor and string.find(smp.floor, pattern) then math.huge else 0
		for i = 1, #pts - 1 do
			local a, b = pts[i], pts[i + 1]
			local ab = b - a
			local len2 = vector.dot(ab, ab)
			local u = if len2 > 1e-9 then math.clamp(vector.dot(p - a, ab) / len2, 0, 1) else 0
			best = math.min(best, vector.magnitude(p - (a + ab * u)))
		end
		worst = math.max(worst, best)
	end
	return worst
end

-- a straight walk
do
	local w = Sim.world()
	w:add({ path = "Workspace.Obby.Floor", center = v(0, 0, 0), size = v(50, 1, 6) })
	local run = Sim.go(w, { start = v(-20, 0.5, 0), goal = v(20, 0.5, 0), seed = 3 })
	local o = run.outcome
	-- 40 studs less the goal's radius of 3, at 16 studs a second
	check("a straight 40-stud walk: reached", o ~= nil and o.result == "reached", o and o.result or run.plan.summary)
	check("... in 2.3 s, give or take 0.4", math.abs(run.time - 2.3) <= 0.4, run.time)
	check("... with one done segment in the log", #run.log == 1 and run.log[1].result == "done" and run.log[1].move == 1, #run.log)
	check("... and no jump", run.body.jumps == 0)
end

-- a zigzag on a beam 1 stud wide, 3 turns; how far off the track it gets is measured on the beams (the start
-- stands half a stud beside the first spot)
do
	local w = Sim.world()
	w:add({ path = "Workspace.Obby.Start", center = v(-3, 0, 0), size = v(6, 1, 6) })
	w:add({ path = "Workspace.Obby.B1", center = v(5, 0, 0), size = v(10, 1, 1) })
	w:add({ path = "Workspace.Obby.B2", center = v(10, 0, 4.5), size = v(1, 1, 10) })
	w:add({ path = "Workspace.Obby.B3", center = v(15, 0, 9), size = v(10, 1, 1) })
	w:add({ path = "Workspace.Obby.B4", center = v(20, 0, 4.5), size = v(1, 1, 10) })
	local goal = w:add({ path = "Workspace.Obby.End", center = v(23, 0, 0), size = v(6, 1, 6) })
	for seed = 1, 5 do
		local run = Sim.go(w, { start = v(-3, 0.5, 0), goal = goal, seed = seed })
		local o = run.outcome
		check(`a zigzag on a 1-stud beam, seed {seed}: reached`, o ~= nil and o.result == "reached", o and o.result or run.plan.summary)
		check(`... seed {seed}: never more than 0.4 off the track`, run.track ~= nil and maxOff(run, "%.B%d$") <= 0.4, run.track and maxOff(run, "%.B%d$"))
	end
end

-- a step 2.0 high is walked
do
	local w = Sim.world()
	w:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(12, 1, 8) })
	local top = w:add({ path = "Workspace.Obby.Step", center = v(6, 1, 0), size = v(12, 3, 8) })
	local run = Sim.go(w, { start = v(-8, 0.5, 0), goal = top, seed = 2 })
	local o = run.outcome
	check("a step up 2.0 high is walked, not jumped", o ~= nil and o.result == "reached" and run.body.jumps == 0, o and o.result or run.plan.summary)
end

-- the approach to a take-off: the last 2 studs before the edge are walked at the jump's planned speed, never
-- under half speed (A's edge is at x = 0; a 4-stud gap is flown at about 9 studs a second)
do
	local w = Sim.world()
	w:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(12, 1, 6) })
	local B = w:add({ path = "Workspace.Obby.B", center = v(4 + 6, 0, 0), size = v(12, 1, 6) })
	local run = Sim.go(w, { start = v(-10, 0.5, 0), goal = B, seed = 4, cap = 3 })
	local lo, hi, n = math.huge, 0, 0
	for _, smp in run.samples do
		if smp.grounded and smp.pos.x >= -2 and smp.pos.x <= 0 and smp.t > 0.2 then
			local speed = vector.magnitude(flat(smp.vel))
			lo, hi, n = math.min(lo, speed), math.max(hi, speed), n + 1
		end
	end
	check("the approach to a short jump is sampled", n >= 3, n)
	check("... it never drops under half speed", lo >= 8, lo)
	check("... and comes down toward the planned speed", hi <= 16.01 and lo <= 12, `{lo} {hi}`)
end

H.done()
