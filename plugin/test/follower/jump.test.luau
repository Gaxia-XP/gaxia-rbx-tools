-- Follow jumps, drops and reaches the goal (plugin/follower/Follow.luau): 20 seeded runs a course, frames of 20
-- to 76 ms. A jump takes effect at once, as in Studio (M2a Task 11); the courses near the limit run again with a
-- jump that takes effect a frame after its command, and with a body that still says it stands for 2 frames
-- after a take-off (FloorMaterial lags).
local H = require("../pathfinder/harness")
local Sim = require("./Sim")
local Physics = require("../../pathfinder/Physics")
local Mover = require("../../pathfinder/Mover")
local check = H.check
local v = vector.create

local m = Sim.m
local LIMIT = Physics.realLimit(m, 0)

-- A: 12 x 1 x 6 with its far edge at x = 0; B the same, `gap` on and `dh` up; start on A, goal B
local function gapCourse(gap, dh, extra)
	return function()
		local w = Sim.world()
		w:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(12, 1, 6) })
		local B = w:add({ path = "Workspace.Obby.B", center = v(gap + 6, dh or 0, 0), size = v(12, 1, 6) })
		if extra then
			extra(w)
		end
		return w, { start = v(-8, 0.5, 0), goal = B }
	end
end
local function runs(course, n, extra)
	local out = {}
	for seed = 1, n or 20 do
		local w, o = course()
		o.seed = seed
		for k, x in extra or {} do
			o[k] = x
		end
		table.insert(out, Sim.go(w, o))
	end
	return out
end
local function reached(course, extra)
	local n, why = 0, nil
	for _, run in runs(course, 20, extra) do
		if run.outcome and run.outcome.result == "reached" then
			n += 1
		else
			why = why or (run.outcome and run.outcome.result) or (run.plan and run.plan.summary) or "no outcome"
		end
	end
	return n, why
end
local function is20(name, course, extra)
	local n, why = reached(course, extra)
	check(name, n == 20, `{n} of 20; {why}`)
end

for _, pct in { 60, 75, 85, 90 } do
	is20(`a flat gap at {pct} %: 20 of 20 runs land and reach the goal`, gapCourse(LIMIT * pct / 100))
end

for _, pct in { 85, 90 } do
	is20(`a flat gap at {pct} %, a jump a frame after its command: 20 of 20`, gapCourse(LIMIT * pct / 100), { lag = 1 })
	is20(`a flat gap at {pct} %, a body that says it stands 2 frames after take-off: 20 of 20`, gapCourse(LIMIT * pct / 100), { groundLag = 2 })
end
is20("a flat gap at 95 %: 20 of 20 when the jump takes effect at once", gapCourse(LIMIT * 0.95))

-- the take-off: the centre's offset past the edge when the jump happens. The best take-offs are 0 to 0.5 past
-- the edge and the body stands to 0.75 (F11). A frame is 20 to 76 ms (0.3 to 1.2 studs at 16), so the follower
-- slows the last frame before the edge to land its next one inside the window
do
	local lo, hi, n = math.huge, -math.huge, 0
	for _, run in runs(gapCourse(LIMIT * 0.9)) do
		for _, entry in run.log do
			if entry.takeoff then
				lo, hi, n = math.min(lo, entry.takeoff), math.max(hi, entry.takeoff), n + 1
			end
		end
	end
	check("at 90 % every jump's take-off is logged", n == 20, n)
	check("... between -0.05 and +0.7 past the edge", lo >= -0.05 and hi <= 0.7, `{lo} {hi}`)
	lo, hi = math.huge, -math.huge
	for _, run in runs(gapCourse(LIMIT * 0.9), 20, { lag = 1 }) do
		for _, entry in run.log do
			if entry.takeoff then
				lo, hi = math.min(lo, entry.takeoff), math.max(hi, entry.takeoff)
			end
		end
	end
	check("... and with a jump a frame after its command, between -0.5 and +0.7", lo >= -0.5 and hi <= 0.7, `{lo} {hi}`)
end

-- with steady frames (20 ms each) nothing needs slowing: the take-off is at full speed, inside the window
do
	local w, o = gapCourse(LIMIT * 0.95)()
	o.frame = 0.02
	local run = Sim.go(w, o)
	local speed, off = 0, nil
	for i = 2, #run.samples do
		if run.samples[i - 1].grounded and not run.samples[i].grounded then
			speed, off = vector.magnitude(v(run.samples[i - 1].vel.x, 0, run.samples[i - 1].vel.z)), run.samples[i - 1].pos.x
			break
		end
	end
	check("steady frames: the 95 % gap is reached", run.outcome ~= nil and run.outcome.result == "reached", run.outcome and run.outcome.result)
	check("... taking off at full speed", speed >= 15.9, speed)
	check("... 0 to 0.7 past the edge", off ~= nil and off >= 0 and off <= 0.7, off)
end

-- frames that vary a little (16 to 33 ms): a frame before the edge is walked slower so that the last one, at full
-- speed, ends inside the window; every take-off is at full speed
do
	local slowest, lo, hi, n = math.huge, math.huge, -math.huge, 0
	for _, run in runs(gapCourse(LIMIT * 0.95), 20, { frames = { 0.016, 0.033 } }) do
		n += if run.outcome and run.outcome.result == "reached" then 1 else 0
		for _, entry in run.log do
			if entry.takeoff then
				slowest, lo, hi = math.min(slowest, entry.speed or 0), math.min(lo, entry.takeoff), math.max(hi, entry.takeoff)
			end
		end
	end
	check("frames of 16 to 33 ms: the 95 % gap, 20 of 20", n == 20, n)
	check("... every take-off at full speed", slowest >= 15.9, slowest)
	check("... 0 to 0.7 past the edge", lo >= -0.01 and hi <= 0.7, `{lo} {hi}`)
end

-- at WalkSpeed 24 the best take-offs are 0.5 to 1.7 past the edge, where the body still stands (F11: 17.5 from
-- there, 15.25 to 16 from the edge itself)
do
	local fast = Mover.new({ walkSpeed = 24 })
	local limit24 = Physics.realLimit(fast, 0)
	local n, lo, hi, slowest = 0, math.huge, -math.huge, math.huge
	for _, run in runs(gapCourse(limit24 * 0.9), 20, { mover = fast, frames = { 0.016, 0.033 } }) do
		n += if run.outcome and run.outcome.result == "reached" then 1 else 0
		for _, entry in run.log do
			if entry.takeoff then
				lo, hi, slowest = math.min(lo, entry.takeoff), math.max(hi, entry.takeoff), math.min(slowest, entry.speed or 0)
			end
		end
	end
	check("WalkSpeed 24, a gap at 90 %: 20 of 20", n == 20, n)
	check("... taking off 0.5 to 1.6 past the edge", lo >= 0.49 and hi <= 1.6, `{lo} {hi}`)
	check("... at full speed", slowest >= 23.9, slowest)
	n = 0
	for _, run in runs(gapCourse(limit24 * 0.9), 20, { mover = fast }) do
		n += if run.outcome and run.outcome.result == "reached" then 1 else 0
	end
	check("WalkSpeed 24, a gap at 90 %, frames of 20 to 76 ms: 20 of 20", n == 20, n)
end

-- a ledge 1 stud across, a slab at 90 % of the rise: the take-off is early enough that the body is not under
-- the slab when it rises (it would meet it from below, F12)
do
	local all, latest = 0, -math.huge
	for _, run in runs(gapCourse(1, Physics.rise(m) * 0.9), 20) do
		all += if run.outcome and run.outcome.result == "reached" then 1 else 0
		for _, entry in run.log do
			latest = math.max(latest, entry.takeoff or -math.huge)
		end
	end
	check("a ledge 1 across at 90 % of the rise: 20 of 20", all == 20, all)
	check("... every take-off leaves the body clear of the ledge (1 - half the body - 0.1 before it)", latest <= 1 - m.bodyWidth / 2 - 0.1 + 0.01, latest)
end

-- the bench's step courses: a slab 1 across at 70, 90 and 100 % of the highest ledge. The character rises in
-- front of it and, once its top is over the slab's top, pushes at the edge and climbs it (F14); it never backs
-- off an edge it is climbing
for _, pct in { 70, 90, 100 } do
	local n, climbed = 0, 0
	for _, run in runs(gapCourse(1, Physics.realRise(m) * pct / 100 - 0.01), 20) do
		n += if run.outcome and run.outcome.result == "reached" then 1 else 0
		climbed += if run.body and run.body.climbs > 0 then 1 else 0
	end
	check(`a ledge 1 across at {pct} % of the highest ledge: 20 of 20`, n == 20, `{n} reached, {climbed} climbed`)
end

-- ledges by shape (F15), 1 across, with R15's own numbers (a wall 9.0, a thin slab 9.7 + its thickness, any
-- other edge 8.4). B is `th` thick (0: solid, down to 4 under A's top); the goal is a point on top of it
do
	local function ledgeCourse(dh, th, startX)
		return function()
			local w = Sim.world()
			w:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(12, 1, 6) })
			local thick = if th > 0 then th else dh + 4
			w:add({ path = "Workspace.Obby.B", center = v(1 + 6, 0.5 + dh - thick / 2, 0), size = v(12, thick, 6) })
			return w, { start = v(startX or -8, 0.5, 0), goal = v(1 + 5, 0.5 + dh, 0) }
		end
	end
	local function count(course)
		local n, climbed, why = 0, 0, nil
		for _, run in runs(course, 20) do
			local o = run.outcome
			if o and o.result == "reached" then
				n += 1
			else
				why = why or (if o then `{o.result}: {o.detail}` else `no run: {run.plan and run.plan.summary}`)
			end
			climbed += if run.body and run.body.climbs > 0 then 1 else 0
		end
		return n, climbed, why
	end
	local n, climbed, why = count(ledgeCourse(10.5, 1))
	check("a thin slab 10.5 up (98 % of the 10.7 it is climbed to): 20 of 20, by its edge", n == 20 and climbed == 20, `{n} reached, {climbed} climbed; {why}`)
	n, climbed, why = count(ledgeCourse(8.6, 0))
	check("a wall 8.6 up (96 % of 9.0): 20 of 20, no climb", n == 20 and climbed == 0, `{n} reached, {climbed} climbed; {why}`)
	n, climbed, why = count(ledgeCourse(8.0, 2))
	check("a slab 2 thick 8.0 up (95 % of 8.4): 20 of 20 from a step back, no climb", n == 20 and climbed == 0, `{n} reached, {climbed} climbed; {why}`)
	n, climbed, why = count(ledgeCourse(7.6, 1.6))
	check("a slab 1.6 thick 7.6 up (90 %): 20 of 20", n == 20 and climbed == 0, `{n} reached, {climbed} climbed; {why}`)
	-- it stands too close to the edge when the jump begins: it steps back to the take-off first
	n, climbed, why = count(ledgeCourse(8.0, 2, -0.6))
	check("... starting 0.6 before the edge: it steps back first, 20 of 20", n == 20 and climbed == 0, `{n} reached, {climbed} climbed; {why}`)
end

-- a thin slab that floats over the floor it is jumped from (the floor runs on under it), 10 up: the take-off is
-- in front of its face, wherever the run begins
do
	local function floating(startX)
		return function()
			local w = Sim.world()
			w:add({ path = "Workspace.Obby.Floor", center = v(0, 0, 0), size = v(30, 1, 6) })
			w:add({ path = "Workspace.Obby.B", center = v(1 + 6, 0.5 + 10 - 0.5, 0), size = v(12, 1, 6) })
			return w, { start = v(startX, 0.5, 0), goal = v(1 + 5, 0.5 + 10, 0) }
		end
	end
	for _, startX in { -8, 0.8 } do
		local n, climbed, why = 0, 0, nil
		for _, run in runs(floating(startX), 20) do
			local o = run.outcome
			if o and o.result == "reached" then
				n += 1
			else
				why = why or (if o then `{o.result}: {o.detail}` else `no run: {run.plan and run.plan.summary}`)
			end
			climbed += if run.body and run.body.climbs > 0 then 1 else 0
		end
		check(`a thin slab floating 10 over the floor, the run from x = {startX}: 20 of 20, by its edge`, n == 20 and climbed == 20, `{n} reached, {climbed} climbed; {why}`)
	end
end

-- a slab that floats with its underside at the body's top (4.0 over the floor it is jumped from, like the
-- proving ground's off_baseplate): a body with any part under it doesn't rise (F16), so the take-off is clear of
-- it from every side, also when the run comes at it from the side
do
	local function low(start)
		return function()
			local w = Sim.world()
			w:add({ path = "Workspace.Obby.Floor", center = v(0, 0, 0), size = v(40, 1, 16) })
			w:add({ path = "Workspace.Obby.B", center = v(1 + 3, 0.5 + 5 - 0.5, 0), size = v(6, 1, 6) })
			return w, { start = start, goal = v(1 + 3, 0.5 + 5, 0) }
		end
	end
	for _, start in { v(-6, 0.5, 0), v(-5, 0.5, -5), v(0.4, 0.5, -5.5), v(3, 0.5, 6) } do
		local n, why = 0, nil
		for _, run in runs(low(start), 20) do
			local o = run.outcome
			if o and o.result == "reached" then
				n += 1
			else
				why = why or (if o then `{o.result}: {o.detail}` else `no run: {run.plan and run.plan.summary}`)
			end
		end
		check(`a slab 5 over the floor (underside at the body's top), the run from {start}: 20 of 20`, n == 20, `{n} reached; {why}`)
	end
end

-- a body that says it stands for 2 frames after a take-off isn't taken as landed: the landing is where planned
do
	local worst = 0
	for _, run in runs(gapCourse(LIMIT * 0.6), 20, { groundLag = 2 }) do
		for _, entry in run.log do
			worst = math.max(worst, entry.miss or 0)
		end
	end
	check("with a lagging floor signal the landing is still within 2 studs of the plan", worst <= 2, worst)
end

is20("a ledge at 90 % of the rise: 20 of 20", gapCourse(3, Physics.rise(m) * 0.9))
-- a drop 30 down onto a 6 x 6 platform 2.2 away
is20("a drop 30 down onto a 6 x 6 platform 2.2 away: 20 of 20", function()
	local w = Sim.world()
	w:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(12, 1, 6) })
	local B = w:add({ path = "Workspace.Obby.B", center = v(2.2 + 3, -30, 0), size = v(6, 1, 6) })
	return w, { start = v(-8, 0.5, 0), goal = B }
end)

-- a short jump lands where it was planned to
do
	local worst = 0
	local all = true
	for _, run in runs(gapCourse(4)) do
		all = all and run.outcome ~= nil and run.outcome.result == "reached"
		for _, entry in run.log do
			worst = math.max(worst, entry.miss or 0)
		end
	end
	check("a short jump (gap 4): 20 of 20", all)
	check("... lands within 1.5 studs of the planned landing", worst <= 1.5, worst)
end

-- a jump under a ceiling (F12): the full jump cut short; the slab's clearance is 4.78, the gap 70 % of the limit
-- under it
is20(
	"a jump under a ceiling: 20 of 20",
	gapCourse(0.7 * Physics.realLimitCapped(m, 0, 4.78), 0, function(w)
		w:add({ path = "Workspace.Obby.Slab", center = v(0, 0.5 + m.bodyHeight + 4.78 + 0.5, 0), size = v(16, 1, 6) })
	end)
)

-- a jump under a ceiling is run up at full speed, as its plan assumes (final review, minor): with steady frames
-- the last grounded frames before the edge are at 16
do
	local w, o = gapCourse(0.7 * Physics.realLimitCapped(m, 0, 4.78), 0, function(cw)
		cw:add({ path = "Workspace.Obby.Slab", center = v(0, 0.5 + m.bodyHeight + 4.78 + 0.5, 0), size = v(16, 1, 6) })
	end)()
	o.frame = 0.02
	local run = Sim.go(w, o)
	local fastest = 0
	for _, smp in run.samples do
		if smp.grounded and smp.pos.x > -2 and smp.pos.x < 0.2 then
			fastest = math.max(fastest, vector.magnitude(v(smp.vel.x, 0, smp.vel.z)))
		end
	end
	check("a jump under a ceiling: reached with steady frames", run.outcome ~= nil and run.outcome.result == "reached", run.outcome and run.outcome.result)
	check("... run up at full speed", fastest >= 15.9, fastest)
end

-- three jumps in a row with turns
is20("three jumps in a row with turns: 20 of 20", function()
	local w = Sim.world()
	w:add({ path = "Workspace.Obby.P1", center = v(0, 0, 0), size = v(8, 1, 8) })
	w:add({ path = "Workspace.Obby.P2", center = v(14, 0, 0), size = v(8, 1, 8) })
	w:add({ path = "Workspace.Obby.P3", center = v(14, 0, 14), size = v(8, 1, 8) })
	local P4 = w:add({ path = "Workspace.Obby.P4", center = v(28, 2, 14), size = v(8, 1, 8) })
	return w, { start = v(-2, 0.5, 0), goal = P4 }
end)

-- Review Focus 2: the goal is where the character already stands
do
	local w = Sim.world()
	local A = w:add({ path = "Workspace.Obby.A", center = v(0, 0, 0), size = v(12, 1, 6) })
	local run = Sim.go(w, { start = v(0, 0.5, 0), goal = A })
	check(
		"a goal on the floor the character stands on: reached at once",
		run.outcome ~= nil and run.outcome.result == "reached" and run.time == 0 and #run.log == 0,
		run.outcome and run.outcome.result or run.plan.summary
	)
end

-- no jump is ever commanded in the air
do
	local air = 0
	for _, run in runs(gapCourse(LIMIT * 0.85), 10) do
		air += run.body.airJumps
	end
	check("no jump is commanded in the air", air == 0, air)
end

H.done()
