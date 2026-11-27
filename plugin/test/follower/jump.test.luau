-- Follow jumps, drops and reaches the goal (plugin/follower/Follow.luau): 20 seeded runs a course. Frames are the
-- seeded 20 to 76 ms (M0's background Studio) unless a test says otherwise; the gaps near the limit run at 6 to
-- 11 ms (most frames of a quiet Studio), at a steady 33 ms and with those long frames. A jump takes effect at
-- once, as in Studio (M2a Task 11); the gaps near the limit run again with a jump that takes effect a frame after
-- its command, and with a body that still says it stands for 2 frames after a take-off.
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

-- Frames. Most frames of a quiet Studio are 6 to 11 ms (M2a: mean 8 to 9 ms), and a third of its runs had one
-- over 25 ms; the seeded default is M0's background Studio, 20 to 76 ms, and a loaded machine's are longer still
-- (the bench of 2026-11-16: 50 ms or more in half the runs). A default frame carries the body 0.3 to 1.07 studs
-- at WalkSpeed 16. A body seen standing a third of a stud past an edge still stands a frame later, wherever
-- that frame carries it, and jumps from there when told to (F18): a take-off needs no frame to end at a given
-- place, and the gaps near the limit are reached with those frames too.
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
for _, pct in { 60, 75, 85, 90 } do
	is20(`a flat gap at {pct} %, frames of 20 to 76 ms: 20 of 20`, gapCourse(LIMIT * pct / 100))
end
for _, pct in { 85, 90 } do
	is20(`a flat gap at {pct} %, a jump a frame after its command: 20 of 20`, gapCourse(LIMIT * pct / 100), with(SHORT, { lag = 1 }))
	is20(`a flat gap at {pct} %, a body that says it stands 2 frames after take-off: 20 of 20`, gapCourse(LIMIT * pct / 100), with(SHORT, { groundLag = 2 }))
end

-- The take-off of a jump near the limit: a jump keeps the speed the body has and counts from where the centre
-- leaves (F17), and a body seen standing 0.3 past the edge can still be waited for (F18). So the run is flat out,
-- and the jump is commanded on the first step that sees the body 0.3 or more past the edge
do
	local n, lo, hi, slowest, count = takeoffs(gapCourse(LIMIT * 0.9), SHORT)
	check("at 90 % every jump's take-off is logged", count == 20, count)
	check("... between 0.3 and 0.48 past the edge (0.3 and a frame's travel)", lo >= 0.3 and hi <= 0.48, `{lo} {hi}`)
	check("... at full speed", slowest >= 15.9, slowest)
	check("... and all 20 reach the goal", n == 20, n)
	-- with the long frames of a background Studio: later, by as much as a frame carries the body (1/15 s at most)
	n, lo, hi, slowest = takeoffs(gapCourse(LIMIT * 0.9))
	check("... with frames of 20 to 76 ms: between 0.3 and 1.37 past the edge", lo >= 0.3 and hi <= 0.3 + 16 / 15 + 0.01, `{lo} {hi}`)
	check("... at full speed, and all 20 reach the goal", slowest >= 15.9 and n == 20, `{slowest} {n}`)
	-- a jump a frame after its command is commanded a frame's travel earlier, at full speed too
	n, lo, hi = takeoffs(gapCourse(LIMIT * 0.9), with(SHORT, { lag = 1 }))
	check("... with a jump a frame after its command, between 0.2 and 0.5", lo >= 0.2 and hi <= 0.5, `{lo} {hi}`)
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
	check("... 0.3 to 0.62 past the edge (0.3 and a frame's travel)", off ~= nil and off >= 0.3 and off <= 0.63, off)
end

-- a long frame during the run-up (a hitch of 60 ms, 2 studs before the edge) changes nothing: the take-off is
-- placed by where the body is seen, not by the frames before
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
	check("... the take-offs still 0.3 to 0.48 past the edge, at full speed", lo >= 0.3 and hi <= 0.48 and slowest >= 15.9, `{lo} {hi} {slowest}`)
end

-- the same frame on the last stretch (the centre just past the edge, the jump not yet due) carries the body a
-- stud past the edge. It still stands there, the jump is commanded on that step and is taken from there (F18):
-- a later take-off than planned, and the gap is reached. (The fake body used to drop it in mid-frame, and the
-- run then reported a walk-off; Studio did not do that once in 196 traced runs.)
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
	local takeoff = nil
	for _, entry in run.log do
		takeoff = entry.takeoff or takeoff
	end
	check("a frame of 60 ms on the last stretch: the gap is reached", out ~= nil and out.result == "reached", out and out.result)
	check("... with one jump, commanded while it stands, and none in the air", run.body.jumps == 1 and run.body.airJumps == 0, `{run.body.jumps} {run.body.airJumps}`)
	check("... taken 1 to 1.3 studs past the edge, where that frame put it", takeoff ~= nil and takeoff >= 1 and takeoff <= 1.3, takeoff)
end

-- A body that is seen off the ground past the edge before any jump was commanded has walked off it, and the
-- outcome says so (it takes something other than a long frame: a push, a floor that went). One seen off the
-- ground before the edge (knocked, or a standing signal that dropped for a frame) didn't
do
	local w, o = gapCourse(LIMIT * 0.9)()
	local _, track, goalPoint, radius = Sim.plan(w, o)
	local Follow = require("../../follower/Follow")
	local function fallFrom(x)
		local f = Follow.new(track, m, { timeout = 60, goal = goalPoint, goalRadius = radius, frames = table.create(8, 0.008) })
		-- at the walk's end, on the jump's line: the run-up begins
		Follow.step(f, { pos = v(-0.6, 0.5, -0.5), vel = v(16, 0, 0), grounded = true, health = 100 }, 0)
		Follow.step(f, { pos = v(-0.5, 0.5, -0.5), vel = v(16, 0, 0), grounded = true, health = 100 }, 0.008)
		Follow.step(f, { pos = v(x, 0.5, -0.5), vel = v(16, 0, 0), grounded = false, health = 100 }, 0.008)
		Follow.step(f, { pos = v(x + 1, -9, -0.5), vel = v(16, -60, 0), grounded = false, health = 100 }, 0.008)
		return Follow.outcome(f)
	end
	local out = fallFrom(0.7)
	check("a body seen off the ground 0.7 past the edge, no jump commanded: it walked off", out ~= nil and out.result == "fell" and out.walkedOff ~= nil, out and out.detail)
	check("... the outcome has the frame it was seen off the ground on (8 ms)", out ~= nil and math.abs((out.walkedOff or 0) - 0.008) < 0.0005, out and out.walkedOff)
	check("... and its detail says so", out ~= nil and string.find(out.detail or "", "walked off the take-off edge", 1, true) ~= nil and string.find(out.detail or "", "8 ms", 1, true) ~= nil, out and out.detail)
	out = fallFrom(-0.4)
	check("... one seen off the ground 0.4 before the edge fell too, but did not walk off the edge", out ~= nil and out.result == "fell" and out.walkedOff == nil, out and out.detail)
	-- Seen standing farther past the edge than it can be waited for, and beside its line (a turn's momentum
	-- carried it there): a frame from now it is in the air, whatever is commanded (F18). The jump is commanded
	-- there and then; nearer the edge it is sent to its line first.
	local function besideAt(x)
		local f = Follow.new(track, m, { timeout = 60, goal = goalPoint, goalRadius = radius, frames = table.create(8, 0.008) })
		Follow.step(f, { pos = v(-0.6, 0.5, -0.5), vel = v(16, 0, 0), grounded = true, health = 100 }, 0)
		Follow.step(f, { pos = v(-0.5, 0.5, -0.5), vel = v(16, 0, 0), grounded = true, health = 100 }, 0.008)
		return Follow.step(f, { pos = v(x, 0.5, 1.2), vel = v(16, 0, 0), grounded = true, health = 100 }, 0.06)
	end
	check("seen standing 0.45 past the edge and 1.7 beside its line: the jump is commanded there", besideAt(0.45).jump == true)
	check("... 0.2 past the edge and beside its line: not yet, it is sent to its line", besideAt(0.2).jump == false)
end

-- A Studio in the background runs at about 30 frames a second (M0). A frame then carries the body half a stud at
-- WalkSpeed 16 and a stud at 32. The jump is still taken at full speed, on the first step that sees the body 0.3
-- past the edge, wherever in the next stud that is. 20 starts a case, each 0.05 farther back, so the frames fall
-- everywhere against the edge; the follower has seen 8 frames before it drives, as the client's wait gives it.
for _, case in { { 16, { 85, 90 } }, { 24, { 85, 90 } }, { 32, { 85, 90 } } } do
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
		check(`... every take-off at full speed, none before 0.3 past the edge`, slowest >= walk - 0.1 and earliest >= 0.3, `{slowest} {earliest}`)
	end
end

-- with a jump a frame after its command (the fake's test mode) the body must still stand when the jump happens,
-- so the command can't wait for the take-off point itself: it is given on the first step from which a frame like
-- the longest lately would carry the body there. In Studio a jump is at once.
do
	local mover = Mover.new({ walkSpeed = 10 })
	local limit = Physics.realLimit(mover, 0)
	local n, earliest = 0, math.huge
	for k = 0, 19 do
		local w, o = gapCourse(limit * 0.9, 0, nil, -8 - 0.05 * k)()
		o.mover, o.frame, o.warm, o.lag = mover, 1 / 30, table.create(8, 1 / 30), 1
		local run = Sim.go(w, o)
		n += if run.outcome and run.outcome.result == "reached" then 1 else 0
		for _, entry in run.log do
			if entry.takeoff then
				earliest = math.min(earliest, entry.takeoff)
			end
		end
	end
	check("a jump a frame after its command, even frames of 33 ms, WalkSpeed 10, a gap at 90 %: 20 of 20 starts", n == 20, `{n} of 20; earliest take-off {earliest}`)
end

-- nothing is braked before a jump near the limit: at WalkSpeed 32 with 60 frames a second every take-off is at
-- full speed (the rework's shortened frame braked for nothing here and took off at 23 studs/s)
do
	local mover = Mover.new({ walkSpeed = 32 })
	local limit = Physics.realLimit(mover, 0)
	local n, slowest = 0, math.huge
	for k = 0, 19 do
		local w, o = gapCourse(limit * 0.85, 0, nil, -8 - 0.05 * k)()
		o.mover, o.frame, o.warm = mover, 1 / 60, table.create(8, 1 / 60)
		local run = Sim.go(w, o)
		n += if run.outcome and run.outcome.result == "reached" then 1 else 0
		for _, entry in run.log do
			if entry.takeoff then
				slowest = math.min(slowest, entry.speed or 0)
			end
		end
	end
	check("steady frames of 17 ms, WalkSpeed 32, a gap at 85 %: 20 of 20 starts", n == 20, n)
	check("... every take-off at full speed", slowest >= 31.9, slowest)
end

-- the frames the follower has seen before its first step (the client's wait for even frames): the newest 8 count
-- from the start, the stretch that ended the wait. They count for the longest frame too when the wait needed no
-- more than them; one that had to wait longer saw its evenest 8 of many, so the longest frame stays the assumed
-- 75 ms until 12 frames of the drive itself have been seen
do
	local w, o = gapCourse(LIMIT * 0.9)()
	local _, track, goalPoint, radius = Sim.plan(w, o)
	local Follow = require("../../follower/Follow")
	local function new(frames)
		return Follow.new(track, m, { timeout = 60, goal = goalPoint, goalRadius = radius, frames = frames })
	end
	local cold, quick = new(nil), new(table.create(8, 0.008))
	local waited = { 0.14, 0.06 }
	for _ = 1, 8 do
		table.insert(waited, 0.008)
	end
	local slow = new(waited)
	check("a follower that has seen no frames has no frame times yet", Follow.frames(cold) == nil)
	local seen = Follow.frames(slow)
	check("... one given 2 start-up frames and 8 of 8 ms keeps the 8", seen ~= nil and #slow.frames == 8 and math.abs(seen.max - 0.008) < 1e-9, seen and seen.max)
	local obs = { pos = o.start, vel = vector.zero, grounded = true, health = 100 }
	for _ = 1, 4 do
		Follow.step(cold, obs, 0.008)
		Follow.step(quick, obs, 0.008)
		Follow.step(slow, obs, 0.008)
	end
	check("... after 4 frames of its own, one whose wait was even at once sizes its walk for frames like them", quick.worst < 0.04, quick.worst)
	check("... one that had to wait, or saw none, still for 75 ms", slow.worst > 0.07 and cold.worst > 0.07, `{slow.worst} {cold.worst}`)
	for _ = 1, 8 do
		Follow.step(slow, obs, 0.008)
	end
	check("... and after 12 of its own, for frames like them too", slow.worst < 0.04, slow.worst)
end

-- with the long frames of a background Studio a faster character covers more than a stud in one frame: the walk
-- hands over to the run-up before its next frame could reach its end (review of the F17 round: at WalkSpeed 24
-- and 32 the body walked past the take-off with no jump, even on easy gaps), and the take-off is wherever a
-- frame puts the body past the edge (F18): the gaps near the limit too
for _, walk in { 24, 32 } do
	local mover = Mover.new({ walkSpeed = walk })
	for _, pct in { 60, 75, 85, 90 } do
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

-- What the client's wait really hands over on a Play test's first run: a few start-up frames (60 to 140 ms),
-- then the 8 even ones that end the wait. Only those 8 say what frames are like now (the second check of the
-- review: with the start-up frames kept, the first jump was crawled into and fell). The bench's layout: the run
-- starts 3 studs before the edge.
do
	-- 40 starts a case, each 0.025 studs farther back and with its own seed: with steady frames a fixed start would
	-- be one run 40 times
	local function afterStutter(walk, pct, frame, extra)
		local mover = Mover.new({ walkSpeed = walk })
		local limit = Physics.realLimit(mover, 0)
		local n, slowest = 0, math.huge
		for k = 0, 39 do
			local w, o = gapCourse(limit * pct / 100, 0, nil, -3 - 0.025 * k)()
			o.mover, o.seed, o.warm = mover, k + 1, { 0.14, 0.06 }
			for _ = 1, 8 do
				table.insert(o.warm, frame)
			end
			for key, x in extra do
				o[key] = x
			end
			local run = Sim.go(w, o)
			n += if run.outcome and run.outcome.result == "reached" then 1 else 0
			for _, entry in run.log do
				if entry.takeoff then
					slowest = math.min(slowest, entry.speed or 0)
				end
			end
		end
		return n, slowest
	end
	local n, slowest = afterStutter(16, 90, 0.0085, SHORT)
	check("after 2 start-up frames and 8 even ones, frames of 6 to 11 ms, a gap at 90 % begun 3 to 4 studs back: 40 of 40 starts", n == 40, n)
	check("... every take-off at full speed", slowest >= 15.9, slowest)
	n, slowest = afterStutter(16, 85, 1 / 60, { frame = 1 / 60 })
	check("... a steady 60 frames a second, a gap at 85 %: 40 of 40 starts", n == 40, n)
	check("... every take-off at full speed", slowest >= 15.9, slowest)
	-- (an ordinary jump, run up at its planned speed: nothing is braked for a frame that might come)
	n, slowest = afterStutter(32, 75, 1 / 60, { frame = 1 / 60 })
	check("... WalkSpeed 32, a steady 60 frames a second, a gap at 75 %: 40 of 40 starts", n == 40, n)
	check("... every take-off at 0.7 of the speed or more", slowest >= 0.7 * 32, slowest)
end

-- the rule for a jump near the limit is not frozen on a run's first frames: begun beside its line with no frames
-- seen (a start the client never gives, the hardest for this), 40 more seeds
do
	local n = 0
	for seed = 21, 60 do
		local w, o = gapCourse(LIMIT * 0.9)()
		o.frames, o.seed = SHORT.frames, seed
		local _, track, goalPoint, radius = Sim.plan(w, o)
		local run = Sim.run(w, track, v(0.2, 0.5, 1.4), goalPoint, radius, o)
		n += if run.outcome and run.outcome.result == "reached" then 1 else 0
	end
	check("a flat-out run-up begun beside its line with no frames seen yet: 40 of 40 more seeds", n == 40, n)
end

-- a sharp turn into the jump: the route comes along a strip 2 wide and turns at its end into a gap at 75 %. The
-- body comes to the jump's line still moving across it: the jump is commanded once it is past the edge by its
-- line, and is steered in the air (these runs pass without the launch of a body seen 0.3 past the edge beside
-- its line: that has its own check above, on a hand-fed step)
do
	local mover = Mover.new({ walkSpeed = 24 })
	local gap = Physics.realLimit(mover, 0) * 0.75
	local n = 0
	-- (10 starts along the strip: with even frames one start would be one run 10 times)
	for k = 0, 9 do
		local w = Sim.world()
		w:add({ path = "Workspace.Obby.A", center = v(-1, 0, -4.5), size = v(2, 1, 11) })
		local B = w:add({ path = "Workspace.Obby.B", center = v(gap + 6, 0, 0), size = v(12, 1, 6) })
		local run = Sim.go(w, { start = v(-1, 0.5, -9 - 0.05 * k), goal = B, mover = mover, frame = 1 / 20, warm = table.create(8, 1 / 20) })
		n += if run.outcome and run.outcome.result == "reached" then 1 else 0
	end
	check("WalkSpeed 24, even frames of 50 ms, a sharp turn into a gap at 75 %: 10 of 10 starts", n == 10, n)
end

-- frames that turn short 2 to 3 studs before the edge (a Studio window brought to the front): the long frames
-- seen before still count for a while, and the run-up must not crawl for frames that no longer come (the second
-- check: an ordinary jump was entered at 5 studs/s and fell)
do
	local mover = Mover.new({ walkSpeed = 32 })
	local course = gapCourse(Physics.realLimit(mover, 0) * 0.75)
	local n, slowest = 0, math.huge
	for seed = 1, 20 do
		local w, o = course()
		o.mover, o.seed = mover, seed
		local switched = false
		o.before = function(body)
			if not switched and body.pos.x >= -3 then
				switched = true
				o.frame = 1 / 60
			end
		end
		local run = Sim.go(w, o)
		n += if run.outcome and run.outcome.result == "reached" then 1 else 0
		for _, entry in run.log do
			if entry.takeoff then
				slowest = math.min(slowest, entry.speed or 0)
			end
		end
	end
	check("WalkSpeed 32, a gap at 75 %, frames of 20 to 76 ms that turn to 17 ms 3 studs before the edge: 20 of 20", n == 20, `{n} of 20; slowest take-off {slowest}`)
	check("... every take-off at 0.7 of the speed or more", slowest >= 0.7 * 32, slowest)
end

-- ... and a run begun beside its line, 2 studs back, at WalkSpeed 32 with even frames of 33 ms: it turns onto
-- its line and jumps from past the edge
do
	local mover = Mover.new({ walkSpeed = 32 })
	local n = 0
	-- (10 starts: with even frames one start would be one run 10 times)
	for k = 0, 9 do
		local w, o = gapCourse(Physics.realLimit(mover, 0) * 0.75)()
		o.mover, o.frame, o.warm = mover, 1 / 30, table.create(8, 1 / 30)
		local _, track, goalPoint, radius = Sim.plan(w, o)
		local run = Sim.run(w, track, v(-2 - 0.025 * k, 0.5, 2), goalPoint, radius, o)
		n += if run.outcome and run.outcome.result == "reached" then 1 else 0
	end
	check("WalkSpeed 32, even frames of 33 ms, a gap at 75 % begun beside its line 2 studs back: 10 of 10 starts", n == 10, n)
end

-- Two long frames in a row among short ones, a stud or two before a gap at 90 %, are hitches like one, and
-- frames that turn long for good on the last stud are no different: the take-off is where the body is seen past
-- the edge, whatever the frames were. (The second fix pass read two long frames in a row as frames that had
-- turned long, and jumped at once, up to 0.9 studs early: 0 and 6 of 20 here. And while the fake body dropped a
-- body in mid-frame, frames that turned long on the last stud walked it off the edge 17 times in 20.)
do
	local function doubleHitch(walk, long, at)
		local mover = Mover.new({ walkSpeed = walk })
		local n = takeoffs(gapCourse(Physics.realLimit(mover, 0) * 0.9), with(SHORT, {
			mover = mover,
			warm = table.create(8, 0.0085),
			before = function(body)
				if body.pos.x >= at and (body.hitches or 0) < 2 then
					body.hitches = (body.hitches or 0) + 1
					body.hitch = long
				end
			end,
		}))
		return n
	end
	local n = doubleHitch(24, 0.033, -2)
	check("two frames of 33 ms in a row 2 studs before the edge, WalkSpeed 24, a gap at 90 %: 20 of 20", n == 20, n)
	n = doubleHitch(16, 0.025, -0.8)
	check("two frames of 25 ms in a row 0.8 studs before the edge, WalkSpeed 16, a gap at 90 %: 20 of 20", n == 20, n)
	-- frames of 6 to 11 ms that turn to the background's 20 to 76 ms a stud before the edge
	for _, pct in { 75, 90 } do
		local reached20 = 0
		for seed = 1, 20 do
			local w, o = gapCourse(LIMIT * pct / 100)()
			o.seed, o.frames, o.warm = seed, SHORT.frames, table.create(8, 0.0085)
			local switched = false
			o.before = function(body)
				if not switched and body.pos.x >= -1 then
					switched = true
					o.frames = nil
				end
			end
			local run = Sim.go(w, o)
			reached20 += if run.outcome and run.outcome.result == "reached" then 1 else 0
		end
		check(`frames of 6 to 11 ms that turn to 20 to 76 ms a stud before a gap at {pct} %: 20 of 20`, reached20 == 20, reached20)
	end
end

-- frames that alternate between 30 and 50 ms (even, by the wait's rule): the gap at 85 % is run flat out
do
	local n, slowest = 0, math.huge
	for k = 0, 9 do
		local w, o = gapCourse(LIMIT * 0.85, 0, nil, -8 - 0.1 * k)()
		o.warm = { 0.03, 0.05, 0.03, 0.05, 0.03, 0.05, 0.03, 0.05 }
		local odd = false
		o.before = function(body)
			odd = not odd
			body.hitch = if odd then 0.03 else 0.05
		end
		local run = Sim.go(w, o)
		n += if run.outcome and run.outcome.result == "reached" then 1 else 0
		for _, entry in run.log do
			if entry.takeoff then
				slowest = math.min(slowest, entry.speed or 0)
			end
		end
	end
	check("frames that alternate between 30 and 50 ms, a gap at 85 %: every take-off at 0.9 of the speed or more", slowest >= 0.9 * 16, slowest)
	check("... 10 of 10 starts", n == 10, n)
end

-- A landing that is small (1.6 studs deep). With long frames the take-off comes later than planned, at full
-- speed: the flight is then braked for the landing. A jump near the limit aims three quarters of a stud inside
-- its landing edge (aimed 4 studs past its landing point, as it was, it flew over the platform), and the time
-- in the air is counted as a frame simulates it, 1/15 s at most (counted by the clock, two long frames used the
-- planned airtime up and the rest was flown flat out)
do
	local function small(walk, pct, extra)
		local mover = Mover.new({ walkSpeed = walk })
		local gap = Physics.realLimit(mover, 0) * pct / 100
		return reached(function()
			local w = Sim.world()
			w:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(12, 1, 6) })
			local B = w:add({ path = "Workspace.Obby.B", center = v(gap + 0.8, 0, 0), size = v(1.6, 1, 6) })
			return w, { start = v(-8, 0.5, 0), goal = B }
		end, with({ mover = mover }, extra or {}))
	end
	local LONG = { frames = { 0.02, 0.3 } }
	local n, why = small(16, 70)
	check("a gap at 70 % onto a landing 1.6 deep, frames of 20 to 76 ms: 20 of 20", n == 20, `{n} of 20; {why}`)
	n, why = small(16, 70, LONG)
	check("... frames of 20 to 300 ms: 20 of 20", n == 20, `{n} of 20; {why}`)
	n, why = small(32, 80)
	check("WalkSpeed 32, a gap at 80 % onto a landing 1.6 deep, frames of 20 to 76 ms: 20 of 20", n == 20, `{n} of 20; {why}`)
	n, why = small(32, 60, LONG)
	check("WalkSpeed 32, an ordinary jump (60 %) onto a landing 1.6 deep, frames of 20 to 300 ms: 20 of 20", n == 20, `{n} of 20; {why}`)
end

-- other speeds (F18: a body seen standing 0.3 past the edge can be waited for at every speed measured; F17: the
-- limit grows with the speed far less than M0 had it)
for _, walk in { 10, 24, 32 } do
	local mover = Mover.new({ walkSpeed = walk })
	local limit = Physics.realLimit(mover, 0)
	local n, lo, hi, slowest = takeoffs(gapCourse(limit * 0.9), with(SHORT, { mover = mover }))
	check(`WalkSpeed {walk}, a gap at 90 %: 20 of 20`, n == 20, n)
	check(`... taking off 0.3 past the edge, or a frame's travel farther`, lo >= 0.3 and hi <= 0.3 + walk * 0.011 + 0.01, `{lo} {hi}`)
	check(`... at full speed`, slowest >= walk - 0.1, slowest)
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

-- An up-jump onto a floor close ahead, at a low WalkSpeed (the second check of the review): the points by the
-- edges need more than the walk speed there, and the planner's near-limit split then put the take-off past the
-- edge, against the face, and the landing in front of the face. Such a jump rises in front of its floor from its
-- own take-off point and lands on the floor: the plan keeps both.
do
	local function plansOnto(name, mover, across, dh, th, behind)
		local function course()
			local w = Sim.world()
			w:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(12, 1, 6) })
			w:add({ path = "Workspace.Obby.B", center = v(across + 6, 0.5 + dh - th / 2, 0), size = v(12, th, 6) })
			return w, { start = v(-8, 0.5, 0), goal = v(across + 5, 0.5 + dh, 0) }
		end
		local w, o = course()
		o.mover = mover
		local r, track = Sim.plan(w, o)
		local jump = nil
		for _, seg in track or {} do
			jump = jump or (if seg.kind == "jump" then seg else nil)
		end
		check(`{name}: planned with a jump`, r.reachable and jump ~= nil, r.summary)
		if jump then
			check(`... its landing point lies on the floor, not in front of its face`, jump.to.x >= across, jump.to)
			check(`... its take-off point lies {behind} or more before the edge`, jump.from.x <= -behind, jump.from)
		end
		is20(`... followed: 20 of 20`, course, with(SHORT, { mover = mover }))
	end
	plansOnto("WalkSpeed 8, a wall 8 up and 1.2 across", Mover.new({ walkSpeed = 8 }), 1.2, 8, 12, 0)
	plansOnto("WalkSpeed 10, a slab 2 thick, 8 up and 1 across", Mover.new({ walkSpeed = 10 }), 1.0, 8, 2, 0.5)
	plansOnto("WalkSpeed 6, a slab 2 thick, 7.6 up and 1.4 across", Mover.new({ walkSpeed = 6 }), 1.4, 7.6, 2, 0.2)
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

-- no jump is ever commanded while the body says it doesn't stand. (After a long frame it can stand well past the
-- edge, really held, and a jump commanded on such a step is taken from there: F18, the cases above.)
do
	local air = 0
	for _, run in runs(gapCourse(LIMIT * 0.85), 10) do
		air += run.body.airJumps
	end
	check("no jump is commanded while the body says it is in the air", air == 0, air)
end

-- M2b: each jump's and drop's measured rise and length are logged beside the plan's (data for M2c)
do
	local GAP = 0.75 * LIMIT
	local w, o = gapCourse(GAP)()
	o.seed = 1
	local out = Sim.go(w, o)
	local jump, walkE, seg = nil, nil, nil
	for _, e in out.log do
		local s = out.track[e.segment]
		if s and s.kind == "jump" then
			jump, seg = e, s
		elseif s and s.kind == "walk" then
			walkE = e
		end
	end
	local rise = Physics.rise(m)
	check("a jump logs its measured rise near the mover's", jump ~= nil and jump.rise ~= nil and math.abs(jump.rise - rise) < 0.6, jump and jump.rise)
	-- the feet's travel from the last spot stood on to where the landing is seen (it slides on past the planned
	-- landing point L, and the take-off is a frame or two before T): at least the plan's T to L, at most the gap
	-- and a little more
	local planned = if seg and seg.from and seg.to then vector.magnitude(vector.create(seg.to.x - seg.from.x, 0, seg.to.z - seg.from.z)) else 0
	check("... and its length between the planned flight and the gap", jump ~= nil and jump.length ~= nil and jump.length >= planned - 0.5 and jump.length <= GAP + 2, `{jump and jump.length} vs {planned} (gap {GAP})`)
	check("a walk logs neither", walkE ~= nil and walkE.rise == nil and walkE.length == nil)
end

H.done()
