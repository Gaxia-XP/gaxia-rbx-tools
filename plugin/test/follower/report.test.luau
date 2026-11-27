-- The followed run's report and its sentences (plugin/follower/Report.luau).
local H = require("../pathfinder/harness")
local Report = require("../../follower/Report")
local check = H.check
local v = vector.create

local NUM = { walk_speed = 16, jump_height = 7.2, gravity = 196.2, rig = "R15" }
local function walk(from, to, studs, off)
	return { kind = "walk", from = from, to = to, studs = studs, off_course = off }
end
local function jump(from, to, studs, limit, percent, band)
	return { kind = "jump", from = from, to = to, studs = studs, dh = 0, limit = limit, percent = percent, band = band }
end
local function plan(moves, over)
	local hardest = nil
	for _, mv in moves do
		if mv.kind ~= "walk" and (hardest == nil or mv.percent > hardest.percent) then
			hardest = mv
		end
	end
	local r = {
		reachable = true,
		plan_only = true,
		summary = "Reachable (plan only): ...",
		moves = moves,
		hardest = hardest,
		hard = {},
		off_course = {},
		hazards_on_floors = {},
		unjudged = {},
		mover = {},
		stats = { spots = 1, regions = 1, checked = 0, ms = 1, area = { 0, 0, 1, 1 } },
	}
	for k, x in over or {} do
		r[k] = x
	end
	return r
end
-- a log that did every move of the plan
local function done(p)
	local log = {}
	for i, mv in p.moves do
		table.insert(log, { segment = i, move = i, result = "done", time = 1, miss = if mv.kind == "walk" then nil else 0.42 })
	end
	return log
end
local function reached(p)
	return { result = "reached", segment = #p.moves, at = v(0, 0, 0) }
end
-- characters of a table as JSON would spell it, near enough to judge a size
local function size(x): number
	if type(x) == "table" then
		local n = 2
		for k, y in x do
			n += (if type(k) == "string" then #k + 3 else 0) + size(y) + 1
		end
		return n
	end
	return #tostring(x) + (if type(x) == "string" then 2 else 0)
end

-- reached: 23 moves, 9 jumps
do
	local moves = {}
	for i = 1, 9 do
		table.insert(moves, walk("Stage" .. i .. ".A", "Stage" .. i .. ".B", 5))
		table.insert(moves, if i == 4 then jump("Stage4.B", "Stage4.C", 9.2, 10.1, 91, "hard") else jump("S.A", "S.B", 5, 10.1, 50, "safe"))
	end
	for _ = 1, 5 do
		table.insert(moves, walk("Obby.X", "Obby.Finish", 3))
	end
	local p = plan(moves)
	local rep = Report.followed(p, reached(p), done(p), 41.2, NUM, NUM, "Obby.Finish")
	check("reached", rep.summary == "Reached Obby.Finish in 41.2 s: 23 moves, 9 jumps, hardest Stage4.B -> Stage4.C (9.2 of 10.1 studs, 91%, hard).", rep.summary)
	check("... reached and followed are true, with the time", rep.reached == true and rep.followed == true and rep.time_s == 41.2)
	local timed = Report.followed(p, reached(p), done(p), 41.2, NUM, NUM, "Obby.Finish", { min = 0.0161, mean = 0.0294, max = 0.0761 })
	check("... the frames it ran at, in ms", timed.frame_ms ~= nil and timed.frame_ms.min == 16 and timed.frame_ms.mean == 29 and timed.frame_ms.max == 76 and rep.frame_ms == nil)
	check("... every move done is listed with its result and miss", #rep.moves == 23 and rep.moves[2].result == "done" and rep.moves[2].miss == 0.4 and rep.moves[1].miss == nil, #rep.moves)
	check("... no failed move, nothing changed, the character's numbers", rep.failed == nil and #rep.changed == 0 and rep.character.walk_speed == 16)
end

-- Review Focus 2: no moves
do
	local p = plan({})
	local rep = Report.followed(p, { result = "reached", segment = 0, at = v(0, 0.5, 0) }, {}, 0, NUM, NUM, "Obby.Start")
	check("reached with no jumps (Review Focus 2)", rep.summary == "Reached Obby.Start in 0.0 s: 0 moves, no jumps.", rep.summary)
end

-- fell on a jump; died on a walk
do
	local p = plan({ walk("Obby.A", "Obby.B", 4), jump("Obby.B", "Obby.C", 9.2, 10.1, 91, "hard"), walk("Obby.C", "Obby.D", 6) })
	local log = { { segment = 1, move = 1, result = "done", time = 1 }, { segment = 2, move = 2, result = "fell", time = 2, takeoff = 0.3, speed = 12.34 } }
	local repF = Report.followed(p, { result = "fell", segment = 2, at = v(31.46, 20.5, 2.04), detail = "5.0 studs under the floor" }, log, 12.3, NUM, NUM, "Obby.Finish")
	check("fell", repF.summary == "Not reached: fell at Obby.B -> Obby.C (jump, 9.2 of 10.1 studs, 91%) after 12.3 s, at 31.5, 20.5, 2.0.", repF.summary)
	check("... not reached, but followed", repF.reached == false and repF.followed == true)
	check("... a jump's take-off speed is in its move", repF.moves[2].takeoff_speed == 12.3, repF.moves[2].takeoff_speed)
	check("... a jump's take-off offset is in its move and in the failed move", repF.moves[2].takeoff == 0.3 and repF.failed.takeoff == 0.3 and repF.moves[1].takeoff == nil, repF.moves[2].takeoff)
	check("... the failed move with its spot and detail", repF.failed ~= nil and repF.failed.move == 2 and repF.failed.kind == "jump" and repF.failed.result == "fell" and repF.failed.at[1] == 31.5 and repF.failed.at[3] == 2 and repF.failed.detail == "5.0 studs under the floor")
	check("... the moves tried, the last one failed", #repF.moves == 2 and repF.moves[2].result == "fell")
	local log3 = { log[1], { segment = 2, move = 2, result = "done", time = 1, miss = 0.2 }, { segment = 3, move = 3, result = "died", time = 3 } }
	-- a jump the body walked off before it could be commanded (a long frame): the summary and the details say so,
	-- so that the fall isn't read as the route's fault
	local repW = Report.followed(
		p,
		{ result = "fell", segment = 2, at = v(31.46, 20.5, 2.04), detail = "5.0 studs under the floor; it walked off the take-off edge before the jump could be commanded (a frame of 60 ms)", walkedOff = 0.06 },
		log,
		12.3,
		NUM,
		NUM,
		"Obby.Finish"
	)
	check("a walk-off: the summary says the body walked off before the jump, and on what frame", string.find(repW.summary, "It walked off the take-off edge before the jump could be commanded: a frame of 60 ms", 1, true) ~= nil, repW.summary)
	check("... and the details carry the frame", repW.failed.walked_off_ms == 60, repW.failed.walked_off_ms)
	check("... a fall without it has neither", repF.failed.walked_off_ms == nil and string.find(repF.summary, "walked off", 1, true) == nil, repF.summary)
	local repD = Report.followed(p, { result = "died", segment = 3, at = v(44, 20.5, 2), detail = "its health is 0" }, log3, 20.1, NUM, NUM, "Obby.Finish")
	check("died (Review Focus 5)", repD.summary == "Not reached: died at Obby.C -> Obby.D (walk) after 20.1 s, at 44.0, 20.5, 2.0.", repD.summary)
	-- a failure after the last segment: no move to name
	local repS = Report.followed(p, { result = "stuck", segment = 3, at = v(50, 20.5, 2), detail = "x" }, done(p), 30, NUM, NUM, "Obby.Finish")
	check("stuck after the last move names the goal", repS.summary == "Not reached: stuck before Obby.Finish after 30.0 s, at 50.0, 20.5, 2.0.", repS.summary)
end

-- not attempted
do
	local reason = "Obby.B -> Obby.C is 11.2 studs across, the real limit is 10.2 (6.9 is safe): 110%"
	local p = plan({}, { reachable = false, summary = "Not reachable (plan only): " .. reason .. ".", blocker = { from = "Obby.B", to = "Obby.C", reason = reason } })
	local repN = Report.notAttempted("not_reachable", p, "Obby.Finish")
	check("not reachable is not attempted", repN.summary == "Not reachable, so not attempted: " .. reason .. ".", repN.summary)
	check("... not followed, not reached, with the plan", repN.followed == false and repN.reached == false and repN.plan.reachable == false and repN.plan.summary == p.summary)
	check("controller", Report.notAttempted("controller", nil, "Obby.Finish").summary == "Not attempted: unsupported character controller (ControllerManager).")
	check("no character (Review Focus 4)", Report.notAttempted("no_character", nil, "Obby.Finish").summary == "Not attempted: no character within 15 s.")
	check("goal not loaded (Review Focus 4)", Report.notAttempted("goal_not_loaded", nil, "Obby.Finish").summary == "Not attempted: Obby.Finish isn't loaded on the client (streaming).")
	local stopped = plan({}, { reachable = false, stopped = "time", summary = "Stopped after 20.0 s without finding a route (searched 300 x 300 studs)." })
	check("a plan that ran out of time", Report.notAttempted("stopped", stopped, "Obby.Finish").summary == "Not attempted: " .. stopped.summary, Report.notAttempted("stopped", stopped, "Obby.Finish").summary)
end

-- leaving the course, changed numbers, limits
do
	local p = plan({ walk("Obby.A", "Baseplate", 20, true), walk("Baseplate", "Obby.Finish", 5) }, {
		off_course = { { at = "Baseplate", reason = "Obby.A -> Obby.B is 12.0 studs across, so the route leaves the course at Baseplate" } },
		unjudged = { "Obby.Ladder (climbing isn't planned yet)" },
		hazards_on_floors = { { floor = "Obby.Trap", hazard = "Obby.Kill" } },
	})
	local repL = Report.followed(p, reached(p), done(p), 5, NUM, NUM, "Obby.Finish")
	check("a route that left the course says so after the first sentence", string.find(repL.summary, " Left the course 1 time: Obby.A -> Obby.B is 12.0 studs across", 1, true) ~= nil, repL.summary)
	check("... and lists where", #repL.left_course == 1 and repL.left_course[1].at == "Baseplate")
	check("a thing the plan couldn't judge is a limit", repL.limits[1] == "Obby.Ladder (climbing isn't planned yet)" and #repL.unjudged == 1)
	check("hazards on floors are passed on", repL.hazards_on_floors[1].hazard == "Obby.Kill")
	local now = { walk_speed = 20, jump_height = 7.2, gravity = 98.1, rig = "R15" }
	local repC = Report.followed(p, reached(p), done(p), 5, NUM, now, "Obby.Finish")
	check("numbers that changed are listed (Review Focus 3)", repC.changed[1] == "WalkSpeed 16 -> 20", repC.changed[1])
	check("... each of them", #repC.changed == 2 and repC.changed[2] == "Gravity 196.2 -> 98.1", repC.changed[2])
end

-- size
do
	local moves = {}
	for i = 1, 80 do
		table.insert(moves, if i % 2 == 0 then jump("Workspace.Obby.Stage" .. i .. ".PlatformA", "Workspace.Obby.Stage" .. i .. ".PlatformB", 6, 10.1, 60, "safe") else walk("Workspace.Obby.Stage" .. i .. ".PlatformA", "Workspace.Obby.Stage" .. i .. ".PlatformB", 4))
	end
	local p = plan(moves)
	local rep80 = Report.followed(p, reached(p), done(p), 99, NUM, NUM, "Obby.Finish")
	check("80 moves are cut at 60, with the count", #rep80.moves == 61 and rep80.moves[61].to == "(20 more moves)", #rep80.moves)
	check("the report is under 20,000 characters", size(rep80) < 20000, size(rep80))
	-- a track segment whose move the plan's own cut dropped
	local short = plan({ walk("A", "B", 1) })
	local repX = Report.followed(short, reached(short), { { segment = 1, move = 1, result = "done", time = 1 }, { segment = 2, move = 7, result = "done", time = 1 } }, 3, NUM, NUM, "G")
	check("a move past the plan's list is still an entry", #repX.moves == 2 and repX.moves[2].result == "done")
end

-- a climb (M3): counted in the route's words, and named with its height and its truss
do
	local moves = { walk("Obby.A", "Obby.A", 4), { kind = "climb", from = "Obby.A", to = "Obby.B", on = "Obby.T", studs = 12, dh = 12 }, walk("Obby.B", "Obby.B", 5) }
	local p = plan(moves)
	p.hardest = nil
	local rep = Report.followed(p, reached(p), done(p), 3, NUM, NUM, "Obby.Top")
	check("a route with a climb says so", rep.summary == "Reached Obby.Top in 3.0 s: 3 moves, no jumps, 1 climb.", rep.summary)
	local stuck = Report.followed(p, { result = "stuck", segment = 2, at = v(0, 3, 0), detail = "less than a stud of movement in 3 s" }, { { segment = 1, move = 1, result = "done", time = 1 }, { segment = 2, move = 2, result = "stuck", time = 3 } }, 4, NUM, NUM, "Obby.Top")
	check("a climb that fails is named with its height and its truss", string.find(stuck.summary, "Obby.A -> Obby.B (climb, 12.0 studs up Obby.T)", 1, true) ~= nil, stuck.summary)
end

-- what a run tried on its way (M5): prompts pressed when the goal was out of reach
do
	local p = plan({ walk("Obby.A", "Obby.B", 9) })
	local rep = Report.followed(p, reached(p), done(p), 6, NUM, NUM, "Obby.Goal")
	local same = Report.withTried(table.clone(rep), {})
	check("nothing tried: the report is as it was", same.summary == rep.summary and same.tried == nil, same.summary)
	local opened = Report.withTried(table.clone(rep), {
		{ what = "Gate.Decoy", how = "prompt", result = "pressed", opened = false },
		{ what = "Gate.Button", how = "prompt", result = "pressed", opened = true },
	})
	check("a prompt that opened the way is said after the summary", opened.summary == rep.summary .. " Pressed Gate.Decoy (a prompt): the goal stayed out of reach. Pressed Gate.Button (a prompt): that opened the way.", opened.summary)
	check("... and listed", #opened.tried == 2 and opened.tried[2].what == "Gate.Button" and opened.tried[2].opened == true)
	local none = Report.withTried(Report.notAttempted("not_reachable", plan({}, { reachable = false, blocker = { from = "Obby.A", to = "Obby.B", reason = "Obby.A -> Obby.B is blocked by Obby.Door" } }), "Obby.Goal"), {
		{ what = "Gate.Far", how = "prompt", result = "not reached" },
		{ what = "Gate.Dead", how = "prompt", result = "not fired" },
	})
	check("prompts that could not be reached or did not fire are said too", string.find(none.summary, "Gate.Far (a prompt) could not be reached. Gate.Dead's prompt did not fire.", 1, true) ~= nil and string.sub(none.summary, 1, 13) == "Not reachable", none.summary)
	local died = Report.withTried(table.clone(rep), {
		{ what = "Gate.Button", how = "prompt", result = "failed", detail = "died: touched Obby.Lava" },
	})
	check("a walk to a prompt that ended badly says how", string.find(died.summary, "The walk to Gate.Button (a prompt) ended: died: touched Obby.Lava.", 1, true) ~= nil, died.summary)
	local rode = Report.withTried(table.clone(rep), {
		{ what = "Obby.Far", how = "ride", result = "not reached" },
		{ what = "Obby.Lift", how = "ride", result = "failed", detail = "fell off it" },
		{ what = "Obby.Raft", how = "ride", result = "rode", opened = false },
		{ what = "Obby.Ferry", how = "ride", result = "rode", opened = true },
	})
	check(
		"rides are said the same way",
		string.find(
			rode.summary,
			"Obby.Far (a moving platform) could not be reached. The ride on Obby.Lift (a moving platform) ended: fell off it. "
				.. "Rode Obby.Raft (a moving platform): the goal stayed out of reach. Rode Obby.Ferry (a moving platform): that opened the way.",
			1,
			true
		) ~= nil,
		rode.summary
	)
end

-- M2b: a run of several legs (a new plan after a failure, a change or a respawn), the run's fields, a goal list
do
	local p1 = plan({ walk("Obby.A", "Obby.B", 4), jump("Obby.B", "Obby.C", 9.2, 10.1, 91, "hard") })
	local log1 = { { segment = 1, move = 1, result = "done", time = 1 }, { segment = 2, move = 2, result = "fell", time = 2 } }
	local p2 = plan({ walk("Obby.Low", "Obby.C", 12) })
	local log2 = { { segment = 1, move = 1, result = "done", time = 3, rise = nil }, { segment = 2, move = 9, result = "done", time = 1, rise = 7.13, length = 7.8 } }
	local rep = Report.followed(p2, reached(p2), log2, 30, NUM, NUM, "Obby.Finish", nil, { { plan = p1, log = log1 } })
	check("two legs: both legs' moves, in order", #rep.moves == 4 and rep.moves[1].from == "Obby.A" and rep.moves[2].result == "fell" and rep.moves[3].from == "Obby.Low", #rep.moves)
	check("... a measured rise and length are in the move", rep.moves[4].rise == 7.1 and rep.moves[4].length == 7.8 and rep.moves[3].rise == nil, rep.moves[4].rise)
	check("... the summary's route is the last leg's", rep.summary == "Reached Obby.Finish in 30.0 s: 1 moves, no jumps.", rep.summary)
	local full = Report.withRun(rep, {
		deaths = { { at = { 0, 0, 0 } } },
		replans = { { reason = "fell at 1.0, 2.0, 3.0" } },
		learned = { { part = "Stage2.Beam", did = "killed" } },
		retries = {},
		clean = false,
		why = { "died once on Stage2.Beam (learned)", "Obby.B -> Obby.C was never completed" },
		notes = { "It lost health landing a drop of 14.2 studs." },
	})
	check(
		"not clean: said in the first sentence",
		string.find(full.summary, "Reached Obby.Finish in 30.0 s, not clean: died once on Stage2.Beam (learned); Obby.B -> Obby.C was never completed: 1 moves", 1, true) == 1,
		full.summary
	)
	check("... the notes after it", string.find(full.summary, "It lost health landing a drop of 14.2 studs.", 1, true) ~= nil, full.summary)
	check("... the fields", full.clean == false and #full.deaths == 1 and #full.replans == 1 and full.learned[1].part == "Stage2.Beam" and full.retries ~= nil)
	local clean = Report.withRun(Report.followed(p2, reached(p2), log2, 30, NUM, NUM, "Obby.Finish"), { deaths = {}, replans = {}, learned = {}, retries = {}, clean = true, why = {}, notes = {} })
	check("clean: the summary is as it was", clean.summary == "Reached Obby.Finish in 30.0 s: 1 moves, no jumps." and clean.clean == true, clean.summary)
	local failRep = Report.withRun(Report.followed(p1, { result = "fell", segment = 2, at = v(1, 2, 3) }, log1, 9, NUM, NUM, "Obby.Finish"), { deaths = {}, replans = {}, learned = {}, retries = {}, clean = false, why = { "x" }, notes = {} })
	check("not reached: no 'not clean' (the pass didn't happen)", string.find(failRep.summary, "not clean", 1, true) == nil, failRep.summary)
end

-- Review Focus 5: 8 legs of 60 moves stay under 20,000 characters, cut at 60 in all
do
	local moves = {}
	for i = 1, 60 do
		table.insert(moves, if i % 2 == 0 then jump("Workspace.Obby.Stage" .. i .. ".PlatformA", "Workspace.Obby.Stage" .. i .. ".PlatformB", 6, 10.1, 60, "safe") else walk("Workspace.Obby.Stage" .. i .. ".PlatformA", "Workspace.Obby.Stage" .. i .. ".PlatformB", 4))
	end
	local p = plan(moves)
	local earlier = {}
	for _ = 1, 7 do
		table.insert(earlier, { plan = p, log = done(p) })
	end
	local rep = Report.followed(p, { result = "stuck", segment = 60, at = v(0, 0, 0) }, done(p), 60, NUM, NUM, "G", nil, earlier)
	check("8 legs of 60 moves: 60 entries and a count", #rep.moves == 61 and rep.moves[61].to == "(420 more moves)", rep.moves[61] and rep.moves[61].to)
	local replans, retries = {}, {}
	for i = 1, 8 do
		table.insert(replans, { reason = "fell at 100.0, 200.0, 300.0" })
		table.insert(retries, { move = "Workspace.Obby.Stage" .. i .. ".PlatformA -> Workspace.Obby.Stage" .. i .. ".PlatformB", tries = 3 })
	end
	rep = Report.withRun(rep, { deaths = { { at = { 1, 2, 3 } }, { at = { 1, 2, 3 } } }, replans = replans, learned = {}, retries = retries, clean = false, why = { "died twice" }, notes = {} })
	check("... the JSON under 20,000", size(rep) < 20000, size(rep))
end

-- a list of goals: one entry a goal, one sentence
do
	local ok1 = { reached = true, followed = true, time_s = 12.5, summary = "Reached G1 in 12.5 s: 3 moves, no jumps." }
	local ok2 = { reached = true, followed = true, time_s = 30, summary = "Reached G2 in 30.0 s: 2 moves, no jumps." }
	local bad = { reached = false, followed = true, time_s = 41.2, summary = "Not reached: fell at A -> B (jump) after 41.2 s, at 1.0, 2.0, 3.0." }
	local all = Report.goals({ ok1, bad }, { "G1", "G2", "G3" })
	check("goals: 1 of 3, the failing sentence, G3 not tried", not all.reached and string.find(all.summary, "Reached 1 of 3 goals: Not reached: fell at A -> B", 1, true) == 1 and string.find(all.summary, "Not tried: G3.", 1, true) ~= nil, all.summary)
	check("goals: one entry a goal", #all.goals == 3 and all.goals[1].reached == true and all.goals[2].reached == false and all.goals[3].tried == false)
	local three = Report.goals({ ok1, ok2, ok1 }, { "G1", "G2", "G3" })
	check("goals: all reached, the last one's time", three.reached == true and three.summary == "Reached 3 of 3 goals in 12.5 s.", three.summary)
	check("... the last goal's report is the call's details", three.time_s == 12.5 and three.followed == true)
end

H.done()
