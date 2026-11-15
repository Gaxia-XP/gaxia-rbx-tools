-- Follow jumps, drops and reaches the goal (plugin/follower/Follow.luau): 20 seeded runs a course. Frames are the
-- seeded 20 to 76 ms (M0's background Studio) unless a test says otherwise; the gaps near the limit run at 6 to
-- 11 ms (most frames of the M2a bench's Studio) and at a steady 33 ms. A jump takes effect at once, as in Studio
-- (M2a Task 11); the gaps near the limit run again with a jump that takes effect a frame after its command, and
-- with a body that still says it stands for 2 frames after a take-off (FloorMaterial lags).
local H = require("../pathfinder/harness")
local Sim = require("./Sim")
local Physics = require("../../pathfinder/Physics")
local Mover = require("../../pathfinder/Mover")
local check = H.check
local v = vector.create

local m = Sim.m
local LIMIT = Physics.realLimit(m, 0)

-- A: 12 x 1 x 6 with its far edge at x = 0; B the same, `gap` on and `dh` up; start on A (at x = -8, or
-- startX), goal B
local function gapCourse(gap, dh, extra, startX)
	return function()
		local w = Sim.world()
		w:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(12, 1, 6) })
		local B = w:add({ path = "Workspace.Obby.B", center = v(gap + 6, dh or 0, 0), size = v(12, 1, 6) })
		if extra then
			extra(w)
		end
		return w, { start = v(startX or -8, 0.5, 0), goal = B }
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

-- Frames. Most frames of the bench's Studio are 6 to 11 ms (M2a: mean 8 to 9 ms), and a third of its runs had
-- one over 25 ms; the seeded default is M0's background Studio, 20 to 76 ms. A body stands only half a stud past an edge (F17)
-- and a default frame carries it 0.3 to 1.2 studs at WalkSpeed 16: with those frames a take-off can't be placed,
-- and the gaps near the limit can't be promised.
local SHORT = { frames = { 0.006, 0.011 } }
local function with(a, b)
	local out = table.clone(a)
	for k, x in b do
		out[k] = x
	end
	return out
end
-- the take-offs of a course's 20 runs: reached, the lowest and highest offset past the edge, the slowest speed
local function takeoffs(course, extra)
	local n, lo, hi, slowest, count = 0, math.huge, -math.huge, math.huge, 0
	for _, run in runs(course, 20, extra) do
		n += if run.outcome and run.outcome.result == "reached" then 1 else 0
		for _, entry in run.log do
			if entry.takeoff then
				lo, hi, slowest, count = math.min(lo, entry.takeoff), math.max(hi, entry.takeoff), math.min(slowest, entry.speed or 0), count + 1
			end
		end
	end
	return n, lo, hi, slowest, count
end

for _, pct in { 60, 75, 85, 90 } do
	is20(`a flat gap at {pct} %, frames of 6 to 11 ms: 20 of 20 runs land and reach the goal`, gapCourse(LIMIT * pct / 100), SHORT)
end
for _, pct in { 60, 75 } do
	is20(`a flat gap at {pct} %, frames of 20 to 76 ms: 20 of 20`, gapCourse(LIMIT * pct / 100))
end
for _, pct in { 85, 90 } do
	is20(`a flat gap at {pct} %, a jump a frame after its command: 20 of 20`, gapCourse(LIMIT * pct / 100), with(SHORT, { lag = 1 }))
	is20(`a flat gap at {pct} %, a body that says it stands 2 frames after take-off: 20 of 20`, gapCourse(LIMIT * pct / 100), with(SHORT, { groundLag = 2 }))
end

-- The take-off of a jump near the limit (F17): a jump keeps the speed the body has and counts from where the
-- centre leaves, and the body stands to 0.5 past the edge. So the run is flat out, and the jump is commanded on
-- the first frame from which one more frame could carry the centre past where it stands
do
	local n, lo, hi, slowest, count = takeoffs(gapCourse(LIMIT * 0.9), SHORT)
	check("at 90 % every jump's take-off is logged", count == 20, count)
	check("... between 0.2 and 0.5 past the edge", lo >= 0.2 and hi <= 0.5, `{lo} {hi}`)
	check("... at 0.9 of the speed or more", slowest >= 0.9 * 16, slowest)
	check("... and all 20 reach the goal", n == 20, n)
	-- a jump a frame after its command is commanded one long frame earlier, at full speed too
	n, lo, hi = takeoffs(gapCourse(LIMIT * 0.9), with(SHORT, { lag = 1 }))
	check("... with a jump a frame after its command, between -0.2 and +0.5", lo >= -0.2 and hi <= 0.5, `{lo} {hi}`)
end

-- steady frames of 20 ms (0.32 studs each at WalkSpeed 16): still at full speed, and past the edge
do
	local w, o = gapCourse(LIMIT * 0.9)()
	o.frame = 0.02
	local run = Sim.go(w, o)
	local speed, off = 0, nil
	for i = 2, #run.samples do
		if run.samples[i - 1].grounded and not run.samples[i].grounded then
			speed, off = vector.magnitude(v(run.samples[i - 1].vel.x, 0, run.samples[i - 1].vel.z)), run.samples[i - 1].pos.x
			break
		end
	end
	check("steady frames of 20 ms: the 90 % gap is reached", run.outcome ~= nil and run.outcome.result == "reached", run.outcome and run.outcome.result)
	check("... taking off at full speed", speed >= 15.9, speed)
	check("... 0.1 to 0.5 past the edge", off ~= nil and off >= 0.1 and off <= 0.5, off)
end

-- a long frame during the run-up (a hitch of 60 ms, 2 studs before the edge) changes nothing: one hitch is not
-- what frames usually are
do
	local longest = 0
	local n, lo, hi, slowest = takeoffs(gapCourse(LIMIT * 0.9), with(SHORT, {
		before = function(body)
			if body.pos.x >= -2.2 and body.pos.x < -1.9 and not body.hitched then
				body.hitched = true
				body.hitch = 0.06
			end
		end,
		after = function(_, dt)
			longest = math.max(longest, dt)
		end,
	}))
	check("a hitch of 60 ms in the run-up: the run really has a frame of 60 ms", longest >= 0.0599, longest)
	check("... the 90 % gap, 20 of 20", n == 20, n)
	check("... the take-offs still 0.2 to 0.5 past the edge, at 0.9 of the speed or more", lo >= 0.2 and hi <= 0.5 and slowest >= 0.9 * 16, `{lo} {hi} {slowest}`)
end

-- the same frame on the last stretch (the centre just past the edge, the jump not yet due) carries the body past
-- where it stands before a jump can be commanded: it falls, with no jump commanded in the air, and the outcome
-- says that it walked off and on what frame (a jump near the limit can't be kept safe from a frame nobody saw
-- coming: this is what the run then reports)
do
	local w, o = gapCourse(LIMIT * 0.9)()
	o.frames, o.seed = SHORT.frames, 1
	o.before = function(body)
		if body.pos.x >= 0.05 and body.grounded and body.jumps == 0 and not body.hitched then
			body.hitched = true
			body.hitch = 0.06
		end
	end
	local run = Sim.go(w, o)
	local out = run.outcome
	check("a frame of 60 ms on the last stretch: it falls", out ~= nil and out.result == "fell", out and out.result)
	check("... with no jump at all, and none commanded in the air", run.body.jumps == 0 and run.body.airJumps == 0, `{run.body.jumps} {run.body.airJumps}`)
	check("... and the outcome says it walked off on a frame of 60 ms", out ~= nil and out.walkedOff ~= nil and math.abs(out.walkedOff - 0.06) < 0.001, out and out.walkedOff)
	check("... in its detail too", out ~= nil and out.detail ~= nil and string.find(out.detail, "walked off", 1, true) ~= nil, out and out.detail)
end

-- A Studio in the background runs at about 30 frames a second (M0). A frame then carries the body half a stud at
-- WalkSpeed 16 and a stud at 32: as far as it stands past an edge. The jump is still taken at speed: frames come
-- evenly, so the run is flat out, and the frame before the last ends just short of where the jump must be
-- commanded, so that the last one ends deep in the window. 20 starts a case, each 0.05 farther back, so the
-- frames fall everywhere against the edge; the follower has seen 8 frames before it drives, as the client's wait
-- gives it. (At WalkSpeed 24 and 32 a frame is 0.8 and 1.07 studs long: the gaps at 90 % are reached from most
-- starts, not from all, and aren't promised.)
for _, case in { { 16, { 85, 90 } }, { 24, { 85 } }, { 32, { 85 } } } do
	local walk = case[1]
	local mover = Mover.new({ walkSpeed = walk })
	local limit = Physics.realLimit(mover, 0)
	for _, pct in case[2] do
		local n, slowest, earliest = 0, math.huge, math.huge
		for k = 0, 19 do
			local w, o = gapCourse(limit * pct / 100, 0, nil, -8 - 0.05 * k)()
			o.mover, o.frame, o.warm = mover, 1 / 30, table.create(8, 1 / 30)
			local run = Sim.go(w, o)
			n += if run.outcome and run.outcome.result == "reached" then 1 else 0
			for _, entry in run.log do
				if entry.takeoff then
					slowest, earliest = math.min(slowest, entry.speed or 0), math.min(earliest, entry.takeoff)
				end
			end
		end
		check(`steady frames of 33 ms, WalkSpeed {walk}, a gap at {pct} %: 20 of 20 starts`, n == 20, `{n} of 20; slowest take-off {slowest}, earliest {earliest}`)
		check(`... every take-off at 0.9 of the speed or more`, slowest >= 0.9 * walk, slowest)
	end
end

-- the frames the follower has seen before its first step (the client's wait for even frames) count from the
-- start: without them the first frames of a drive are sized for a frame of 75 ms
do
	local w, o = gapCourse(LIMIT * 0.9)()
	local _, track, goalPoint, radius = Sim.plan(w, o)
	local Follow = require("../../follower/Follow")
	local cold = Follow.new(track, m, { timeout = 60, goal = goalPoint, goalRadius = radius })
	local warm = Follow.new(track, m, { timeout = 60, goal = goalPoint, goalRadius = radius, frames = table.create(50, 0.008) })
	check("a follower that has seen no frames has no frame times yet", Follow.frames(cold) == nil)
	local seen = Follow.frames(warm)
	check("... one given 50 frames of 8 ms keeps the newest 45", seen ~= nil and math.abs(seen.mean - 0.008) < 1e-9 and #warm.frames == 45, seen and seen.mean)
	check("... and sizes its walk for frames like them, not for 75 ms", warm.worst < 0.04 and cold.worst > 0.07, `{warm.worst} {cold.worst}`)
end

-- with the long frames of a background Studio a faster character covers more than the whole window in one frame:
-- the walk hands over to the run-up before its next frame could reach its end (review of the F17 round: at
-- WalkSpeed 24 and 32 the body walked past the window with no jump, even on easy gaps)
for _, walk in { 24, 32 } do
	local mover = Mover.new({ walkSpeed = walk })
	for _, pct in { 60, 75 } do
		is20(`WalkSpeed {walk}, a flat gap at {pct} %, frames of 20 to 76 ms: 20 of 20`, gapCourse(Physics.realLimit(mover, 0) * pct / 100), { mover = mover })
	end
end

-- a flat-out run-up that begins beside its line, close to the edge: the body first gets on the line behind the
-- place its jump is commanded from, with room to run up (review: it was sent to a point past that place)
for _, walk in { 16, 32 } do
	local mover = Mover.new({ walkSpeed = walk })
	local n = 0
	for seed = 1, 10 do
		local w, o = gapCourse(Physics.realLimit(mover, 0) * 0.9)()
		o.mover, o.frames, o.seed = mover, SHORT.frames, seed
		local _, track, goalPoint, radius = Sim.plan(w, o)
		local run = Sim.run(w, track, v(0.2, 0.5, 1.4), goalPoint, radius, o)
		n += if run.outcome and run.outcome.result == "reached" then 1 else 0
	end
	check(`WalkSpeed {walk}: a flat-out run-up begun beside its line at the edge: 10 of 10`, n == 10, n)
end

-- other speeds (F17: the body stands to 0.5 past the edge at every speed, and the limit grows with the speed
-- far less than M0 had it)
for _, walk in { 10, 24, 32 } do
	local mover = Mover.new({ walkSpeed = walk })
	local limit = Physics.realLimit(mover, 0)
	local n, lo, hi, slowest = takeoffs(gapCourse(limit * 0.9), with(SHORT, { mover = mover }))
	check(`WalkSpeed {walk}, a gap at 90 %: 20 of 20`, n == 20, n)
	check(`... taking off 0 to 0.5 past the edge`, lo >= 0 and hi <= 0.5, `{lo} {hi}`)
	check(`... at 0.9 of the speed or more`, slowest >= 0.9 * walk, slowest)
end

-- A gap narrower than the body's overhang (review of the F17 round: the overhang is larger at low speeds now, and
-- the planner's near-limit split then put the landing behind the take-off, so the track pointed backwards): the
-- landing lies ahead of the take-off and the jump points at it
do
	local function plansAhead(name, mover, course)
		local w, o = course()
		o.mover = mover
		local r, track = Sim.plan(w, o)
		local jump = nil
		for _, seg in track or {} do
			jump = jump or (if seg.kind == "jump" then seg else nil)
		end
		check(`{name}: planned with a jump`, r.reachable and jump ~= nil, r.summary)
		if jump then
			check(`... its direction points at the landing floor`, jump.dir.x > 0.9, jump.dir)
			check(`... and its landing lies ahead of its take-off`, vector.dot(jump.to - jump.from, jump.dir) > 0, `{jump.from} {jump.to}`)
		end
		is20(`... followed: 20 of 20`, course, with(SHORT, { mover = mover }))
	end
	plansAhead("WalkSpeed 4, a flat gap of 1.2", Mover.new({ walkSpeed = 4 }), gapCourse(1.2))
	-- a wall 8 up and 1.8 across at WalkSpeed 10 (B solid down to 4 under A's top; the goal a point on it)
	plansAhead("WalkSpeed 10, a wall 8 up and 1.8 across", Mover.new({ walkSpeed = 10 }), function()
		local w = Sim.world()
		w:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(12, 1, 6) })
		w:add({ path = "Workspace.Obby.B", center = v(1.8 + 6, 0.5 + 8 - 6, 0), size = v(12, 12, 6) })
		return w, { start = v(-8, 0.5, 0), goal = v(1.8 + 5, 0.5 + 8, 0) }
	end)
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

-- no jump is ever commanded while the body says it doesn't stand. (The real standing signal can lag a long
-- frame, F17 a, and a jump commanded on it leaves from the air: the fake's signal doesn't lag, so that isn't
-- covered here.)
do
	local air = 0
	for _, run in runs(gapCourse(LIMIT * 0.85), 10) do
		air += run.body.airJumps
	end
	check("no jump is commanded while the body says it is in the air", air == 0, air)
end

H.done()
