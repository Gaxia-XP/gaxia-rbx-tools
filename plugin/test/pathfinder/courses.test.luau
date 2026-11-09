-- The CLI proving ground: Pathfinder.plan on FakeWorld courses (paths Workspace.Obby.* unless stated, the
-- course roots {{"Workspace", "Obby"}} unless stated), with the test mover: overhang 1.5, ledge bonus 0.5,
-- body 2 wide from 2 to 5 above the feet, steps of 2 (real limit 10.17 flat, highest ledge 7.7).
local H = require("./harness")
local FakeWorld = require("./FakeWorld")
local Mover = require("../../pathfinder/Mover")
local Physics = require("../../pathfinder/Physics")
local Pathfinder = require("../../pathfinder/Pathfinder")
local check, near = H.check, H.near
local v = vector.create

local BODY = { overhang = 1.5, ledgeBonus = 0.5, bodyWidth = 2, bodyBottom = 2, bodyHeight = 5, stepHeight = 2 }
local function mover(extra)
	local s = table.clone(BODY)
	for k, x in extra or {} do
		s[k] = x
	end
	return Mover.new(s)
end
local m = mover()
local LIMIT = Physics.realLimit(m, 0) :: number
local RISE = Physics.realRise(m)

local function target(t)
	if type(t) == "vector" then
		return { point = t }
	end
	return { box = t.box, ref = t }
end
local function plan(w, o)
	return Pathfinder.plan(w, o.mover or m, {
		start = target(o.start),
		goal = target(o.goal),
		courseRoots = o.roots or { { "Workspace", "Obby" } },
		budgetSeconds = o.budget,
	})
end
local function has(s, part)
	return s ~= nil and string.find(s, part, 1, true) ~= nil
end
local function count(r, kind)
	local n = 0
	for _, mv in r.moves do
		if mv.kind == kind then
			n += 1
		end
	end
	return n
end
local function show(r)
	return r.summary
end

-- A 6 x 1 x 6 at (-3, 0, 0) (top 0.5, far edge x = 0); B the same, `gap` on and `dh` up. Start on A, goal B.
local function gapCourse(gap, dh, extra)
	local w = FakeWorld.new()
	w:add({ path = "Workspace.Obby.A", center = v(-3, 0, 0), size = v(6, 1, 6) })
	local B = w:add({ path = "Workspace.Obby.B", center = v(gap + 3, dh or 0, 0), size = v(6, 1, 6) })
	if extra then
		extra(w)
	end
	return w, { start = v(-3, 0.5, 0), goal = B }
end
local function gapPlan(gap, dh, o)
	local w, base = gapCourse(gap, dh, o and o.extra)
	base.mover = o and o.mover
	return plan(w, base), w
end

-- flat gaps
for _, pct in { 60, 75, 85, 95 } do
	local r = gapPlan(LIMIT * pct / 100)
	check(`a {pct}% gap: reachable`, r.reachable, show(r))
	check(`a {pct}% gap: hardest within 2 of {pct}%`, r.hardest ~= nil and near(r.hardest.percent, pct, 2), r.hardest and r.hardest.percent)
end
for _, pct in { 105, 110 } do
	local r = gapPlan(LIMIT * pct / 100)
	check(`a {pct}% gap: not reachable`, not r.reachable, show(r))
	check(`a {pct}% gap: the blocker says studs across`, r.blocker ~= nil and has(r.blocker.reason, "studs across"), show(r))
	check(`a {pct}% gap: blocker percent >= 104`, r.blocker ~= nil and (r.blocker.percent or 0) >= 104, r.blocker and r.blocker.percent)
	check(`a {pct}% gap: the summary`, has(r.summary, "Not reachable (plan only): Obby.A -> Obby.B is "), show(r))
end
local r = gapPlan(6.9)
check("a gap at the Crew line: safe", r.reachable and r.hardest ~= nil and r.hardest.band == "safe", show(r))
check("the summary names the hardest jump", has(r.summary, "Reachable (plan only): ") and has(r.summary, "hardest Obby.A -> Obby.B ("), show(r))

-- speed-true: the walk speed and the gravity move the limit
r = gapPlan(12.0, 0, { mover = mover({ walkSpeed = 24 }) })
check("a 12.0 gap at WalkSpeed 24: reachable", r.reachable, show(r))
r = gapPlan(12.0)
check("a 12.0 gap at WalkSpeed 16: not reachable", not r.reachable, show(r))
r = gapPlan(13.0, 0, { mover = mover({ gravity = 98.1 }) })
check("a 13.0 gap at gravity 98.1: reachable", r.reachable, show(r))
r = gapPlan(13.0)
check("a 13.0 gap at gravity 196.2: not reachable", not r.reachable, show(r))

-- step-ups (a gap of 1)
for _, pct in { 70, 90, 100 } do
	r = gapPlan(1.0, RISE * pct / 100)
	check(`a step-up at {pct}%: reachable`, r.reachable, show(r))
end
r = gapPlan(1.0, RISE * 1.1)
check("a step-up at 110%: not reachable, studs up", not r.reachable and has(r.summary, "studs up"), show(r))

-- a drop 20 down onto a 2 x 2 platform 3 out
local w = FakeWorld.new()
w:add({ path = "Workspace.Obby.A", center = v(-3, 0, 0), size = v(6, 1, 6) })
local low = w:add({ path = "Workspace.Obby.Low", center = v(4, -20, 0), size = v(2, 1, 2) })
r = plan(w, { start = v(-3, 0.5, 0), goal = low })
check("a drop 20 down: reachable with a drop move", r.reachable and count(r, "drop") == 1, show(r))

-- a long jump 55 down: an 18 gap (97 % of the real limit 18.6 at that drop) from a high ledge (x 2..14) onto
-- a long floor (x 32..100) with the goal at its far end. The landing's first columns lie 19 studs out, in a
-- chunk (x 32..48) that neither the start's nor the goal's scan covers: the scan before a spot's jumps are
-- read must cover every candidate's reach (the real limit 60 down plus 2 cells), not only realLimit(0) + 8
w = FakeWorld.new()
w:add({ path = "Workspace.Obby.Ledge", center = v(8, 55, 0), size = v(12, 1, 6) })
w:add({ path = "Workspace.Obby.Floor", center = v(66, 0, 0), size = v(68, 1, 6) })
r = plan(w, { start = v(4, 55.5, 0), goal = v(95, 0.5, 0) })
check("a long jump 55 down into a chunk not yet scanned: reachable with 1 jump", r.reachable and count(r, "jump") == 1, show(r))

-- course first (Task 13's big map): an obby of 20 platforms 30 above a ground, the course its folder. The
-- route stays on the obby, and the ground is scanned only around the start (where an off-course start
-- would need it), not under the whole obby: about 1,300 obby spots and 3,800 ground spots, against
-- 21,000 when the ground under every platform is scanned
w = FakeWorld.new()
w:add({ path = "Workspace.Ground", center = v(140, -32, 0), size = v(400, 4, 60) })
local lastP
for k = 1, 20 do
	lastP = w:add({ path = `Workspace.Obby.P{k}`, center = v(14 * (k - 1), 0, 0), size = v(8, 1, 8) })
end
r = plan(w, { start = v(0, 0.5, 0), goal = lastP })
check("an obby 30 above a ground: reachable on the course with 19 jumps", r.reachable and #r.off_course == 0 and count(r, "jump") == 19, show(r))
check("... the ground under the obby isn't scanned", r.stats.spots < 8000, r.stats.spots)

-- a route longer than the list's cap of 200 moves (Task 13's big map): 102 beams 8 x 1 x 1 in a line with 6
-- gaps, so each beam is a walk and a jump. The list stops at 200 (the last says how many more); the summary
-- counts every move
w = FakeWorld.new()
local lastBeam
for k = 1, 102 do
	lastBeam = w:add({ path = `Workspace.Obby.B{k}`, center = v(14 * (k - 1), 0, 0), size = v(8, 1, 1) })
end
r = plan(w, { start = v(0, 0.5, 0), goal = lastBeam })
local total, jumps = string.match(r.summary, "^Reachable %(plan only%): (%d+) moves, (%d+) jumps")
check("a route of 101 jumps: the list stops at 200 moves", r.reachable and #r.moves == 200 and has(r.moves[200].to, "more moves"), #r.moves)
check("... the summary counts every move: 101 jumps, over 200 moves", jumps == "101" and (tonumber(total) or 0) > 200, show(r))

-- beams
w = FakeWorld.new()
w:add({ path = "Workspace.Obby.Beam", center = v(0, 0, 0.5), size = v(30, 1, 1) })
r = plan(w, { start = v(-14.5, 0.5, 0.5), goal = v(14.5, 0.5, 0.5) })
check("a 1-wide beam 30 long: reachable, no jumps", r.reachable and count(r, "jump") == 0 and has(r.summary, "no jumps"), show(r))
-- a zigzag of 1-wide beams turned +-45 deg, 10 long, end to end (each 1 longer to overlap at the corners)
w = FakeWorld.new()
local corner = { v(0, 0, 0) }
for k = 1, 4 do
	local p = corner[k]
	corner[k + 1] = v(p.x + 7.0711, 0, if k % 2 == 1 then 7.0711 else 0)
end
for k = 1, 4 do
	local a, b = corner[k], corner[k + 1]
	w:add({ path = `Workspace.Obby.Zig{k}`, center = (a + b) / 2, size = v(11, 1, 1), yaw = if k % 2 == 1 then -45 else 45 })
end
r = plan(w, { start = v(0.5, 0.5, 0.5), goal = v(corner[5].x - 0.5, 0.5, 0.5) })
check("a zigzag of beams at +-45 deg: reachable", r.reachable, show(r))

-- a spiral tower: 12 platforms of 6 x 6, each turned 30 deg, rising 3, edge gaps about 4 (centres 10 apart)
w = FakeWorld.new()
local tops = {}
for k = 0, 11 do
	local a = math.rad(30 * k)
	local p = w:add({
		path = `Workspace.Obby.Step{k}`,
		center = v(19.32 * math.cos(a), 3 * k, 19.32 * math.sin(a)),
		size = v(6, 1, 6),
		yaw = -30 * k,
	})
	tops[k] = p
end
r = plan(w, { start = v(19.32, 0.5, 0), goal = tops[11] })
check("a spiral tower: reachable with 11 jumps", r.reachable and count(r, "jump") == 11, show(r))

-- a beam over a 6 gap: 9.5 above (Task 9 ruling) a lower jump ducks under it; a block whose underside is 3
-- above blocks every jump (a thin beam 3 above is a platform: the route jumps onto it and walks across)
r = gapPlan(6.0, 0, {
	extra = function(cw)
		cw:add({ path = "Workspace.Obby.Beam", center = v(3, 10.5, 0), size = v(6, 1, 10) })
	end,
})
local lowMove = false
for _, mv in r.moves do
	lowMove = lowMove or mv.low ~= nil
end
check("a beam 9.5 over a 6 gap: reachable with a lower jump", r.reachable and lowMove, show(r))
r = gapPlan(6.0, 0, {
	extra = function(cw)
		cw:add({ path = "Workspace.Obby.Beam", center = v(3, 17, 0), size = v(6, 27, 10) })
	end,
})
check("a block 3 over a 6 gap: blocked by it", not r.reachable and has(r.summary, "blocked by Obby.Beam"), show(r))

-- hazards
local function bridgeCourse(killSize, killCenter)
	local bw = FakeWorld.new()
	bw:add({ path = "Workspace.Obby.A", center = v(-5, 0, 0), size = v(10, 1, 6) })
	bw:add({ path = "Workspace.Obby.Bridge", center = v(20, 0, 0), size = v(40, 1, 6) })
	local B = bw:add({ path = "Workspace.Obby.B", center = v(45, 0, 0), size = v(10, 1, 6) })
	bw:add({ path = "Workspace.Obby.KillStrip", center = killCenter, size = killSize, hazard = true })
	return bw, B
end
local bw, B = bridgeCourse(v(14, 0.2, 6), v(20, 0.6, 0))
r = plan(bw, { start = v(-5, 0.5, 0), goal = B })
local named = false
for _, hp in r.hazards_on_floors do
	named = named or (hp.floor == "Obby.Bridge" and hp.hazard == "Obby.KillStrip")
end
check("a kill strip across the only bridge: not reachable", not r.reachable, show(r))
check("a kill strip across the only bridge: hazards_on_floors names it", named, #r.hazards_on_floors)
check("a kill strip across the only bridge: too far to jump", has(r.summary, "studs across"), show(r))
bw, B = bridgeCourse(v(14, 0.2, 3), v(20, 0.6, 1.5))
r = plan(bw, { start = v(-5, 0.5, 0), goal = B })
check("a kill strip on half of a 6-wide bridge: reachable", r.reachable, show(r))
r = gapPlan(6.0, 0, {
	extra = function(cw)
		cw:add({ path = "Workspace.Obby.Laser", center = v(3, 4, 0), size = v(6, 1, 10), collide = false, hazard = true })
	end,
})
check("a laser over the gap: not reachable, hazard", not r.reachable and has(r.summary, "hazard Obby.Laser"), show(r))

-- not floors, ghosts, hurdles
r = gapPlan(12.0, 0, {
	extra = function(cw)
		cw:add({ path = "Workspace.Obby.Fake", center = v(6, 0, 0), size = v(12, 1, 6), collide = false })
	end,
})
check("a CanCollide-off bridge over a 12 gap: not reachable", not r.reachable, show(r))
w = FakeWorld.new()
w:add({ path = "Workspace.Obby.Corridor", center = v(0, 0, 0), size = v(30, 1, 6) })
w:add({ path = "Workspace.Obby.GhostWall", center = v(0, 5.5, 0), size = v(1, 10, 6), group = "Ghost" })
w.noCollide["Default|Ghost"] = true
r = plan(w, { start = v(-13.5, 0.5, 0.5), goal = v(13.5, 0.5, 0.5) })
check("a Ghost-group wall across a corridor: reachable", r.reachable and count(r, "jump") == 0, show(r))
w = FakeWorld.new()
w:add({ path = "Workspace.Obby.Floor", center = v(0, 0, 0), size = v(20, 1, 10) })
w:add({ path = "Workspace.Obby.Wall", center = v(0, 2, 0), size = v(3, 3, 10) })
r = plan(w, { start = v(-8.5, 0.5, 0.5), goal = v(8.5, 0.5, 0.5) })
check("the hurdle with no way around: reachable", r.reachable, show(r))

-- off the course: P1 -> P2 -> P3 over a Baseplate 5 below (the obby's tops at 0.5); P2 -> P3 at `pct`
local function obby(pct, lobby)
	local ow = FakeWorld.new()
	ow:add({ path = "Workspace.Baseplate", center = v(30, -5, 0), size = v(120, 1, 60) })
	ow:add({ path = "Workspace.Obby.P1", center = v(-3, 0, 0), size = v(6, 1, 6) })
	local g1 = LIMIT * 0.75
	ow:add({ path = "Workspace.Obby.P2", center = v(g1 + 3, 0, 0), size = v(6, 1, 6) })
	local P3 = ow:add({ path = "Workspace.Obby.P3", center = v(g1 + 6 + LIMIT * pct / 100 + 3, 0, 0), size = v(6, 1, 6) })
	if lobby then
		ow:add({ path = "Workspace.Lobby", center = v(-12, 0, 0), size = v(12, 1, 6) })
	end
	return ow, P3
end
local ow, P3 = obby(110)
r = plan(ow, { start = v(-3, 0.5, 0), goal = P3 })
check("an obby over a Baseplate with one 110% gap: reachable", r.reachable, show(r))
check("... leaves the course once, at the Baseplate", #r.off_course == 1 and r.off_course[1].at == "Baseplate", #r.off_course)
check("... because of the gap", #r.off_course == 1 and has(r.off_course[1].reason, "studs across"), r.off_course[1] and r.off_course[1].reason)
check("... the summary says it leaves the course", has(r.summary, " Leaves the course 1 time: "), show(r))
ow, P3 = obby(75)
r = plan(ow, { start = v(-3, 0.5, 0), goal = P3 })
check("every gap at 75%: reachable on the course", r.reachable and #r.off_course == 0, show(r))
ow, P3 = obby(75, true)
r = plan(ow, { start = v(-16, 0.5, 0), goal = P3 })
check("starting on the Lobby: walking onto the obby isn't leaving it", r.reachable and #r.off_course == 0, show(r))
ow = obby(75)
local goalPad = ow:add({ path = "Workspace.Goal", center = v(60, -4.4, 20), size = v(4, 0.2, 4), collide = false })
r = plan(ow, { start = v(40, -4.5, -20), goal = goalPad, roots = { { "Workspace" } } })
check("a goal directly in Workspace: reachable over the Baseplate, on the course", r.reachable and #r.off_course == 0, show(r))

-- water (Review Focus 3): M1 doesn't swim
r = gapPlan(LIMIT * 1.1, 0, {
	extra = function(cw)
		cw:add({ path = "Workspace.Terrain", center = v(5.6, -6, 0), size = v(11.2, 8, 6), water = true })
	end,
})
local water = false
for _, item in r.unjudged do
	water = water or has(item, "water")
end
check("a 110% gap over water: not reachable, water not judged", not r.reachable and water, show(r))
check("... the summary says so", has(r.summary, " Not judged in Edit mode: "), show(r))

-- steep (Review Focus 4): a ramp up to a platform 12 above the floor
local function rampCourse(pitch)
	local rw = FakeWorld.new()
	rw:add({ path = "Workspace.Obby.Floor", center = v(-10, 0, 0), size = v(40, 1, 6) })
	local th = math.rad(pitch)
	local len = 12 / math.sin(th)
	local x1 = 10 -- the ramp's top end and the platform's near edge
	rw:add({
		path = "Workspace.Obby.Ramp",
		center = v(x1 + 0.5 * math.sin(th) - len / 2 * math.cos(th), 6.5 - 0.5 * math.cos(th), 0),
		size = v(len, 1, 6),
		roll = pitch,
	})
	local top = rw:add({ path = "Workspace.Obby.Top", center = v(x1 + 3, 12, 0), size = v(6, 1, 6) })
	return rw, top
end
local rw, top = rampCourse(70)
r = plan(rw, { start = v(-25, 0.5, 0), goal = top })
check("a 70 deg ramp up 12: not reachable, studs up", not r.reachable and has(r.summary, "studs up"), show(r))
rw, top = rampCourse(60)
r = plan(rw, { start = v(-25, 0.5, 0), goal = top })
check("a 60 deg ramp up 12: reachable", r.reachable, show(r))

-- a tower: a 30-high wall between start and goal, steps of 2 up one side and down the other
w = FakeWorld.new()
w:add({ path = "Workspace.Obby.Floor", center = v(0, 0, 0), size = v(80, 1, 10) })
w:add({ path = "Workspace.Obby.Wall", center = v(0, 15.5, 0), size = v(2, 30, 10) })
for k = 1, 15 do
	local x = 1 + 2 * (16 - k) -- step k's far edge from the wall
	for _, side in { -1, 1 } do
		w:add({ path = `Workspace.Obby.Step{side}_{k}`, center = v(side * (x - 1), 0.5 + k, 0), size = v(2, 2 * k, 10) })
	end
end
r = plan(w, { start = v(-36, 0.5, 0), goal = v(36, 0.5, 0) })
check("a tower 30 high with steps of 2: walked up and down the stairs (no jumps)", r.reachable and count(r, "jump") == 0, show(r))

-- goals and starts (Review Focus 2)
w = gapCourse(6.0)
local trigger = w:add({ path = "Workspace.Obby.Finish", center = v(9, 4.5, 0), size = v(6, 8, 6), collide = false })
r = plan(w, { start = v(-3, 0.5, 0), goal = trigger })
check("a CanCollide-off trigger over the finish: reachable", r.reachable, show(r))
w = gapCourse(6.0)
local floating = w:add({ path = "Workspace.Obby.Goal", center = v(30, 20, 0), size = v(4, 1, 4), collide = false })
r = plan(w, { start = v(-3, 0.5, 0), goal = floating })
check("a goal floating 20 up over nothing", not r.reachable and has(r.summary, "Nothing walkable touches the goal Obby.Goal"), show(r))
w = gapCourse(6.0)
w:add({ path = "Workspace.Obby.Wall", center = v(-20, 10, 0), size = v(12, 20, 12) })
r = plan(w, { start = v(-20, 10, 0), goal = v(9, 0.5, 0) })
check("a start inside a wall", not r.reachable and has(r.summary, "No floor at the start"), show(r))

-- time (Review Focus 1): a slow world, a short budget, a goal on a pillar out of reach
w = FakeWorld.new()
w.tick = 0.001
w:add({ path = "Workspace.Obby.Floor", center = v(0, 0, 0), size = v(300, 1, 300) })
w:add({ path = "Workspace.Obby.Pillar", center = v(0, 20.5, 0), size = v(4, 40, 4) })
local flag = w:add({ path = "Workspace.Obby.Flag", center = v(0, 41, 0), size = v(2, 1, 2) })
r = plan(w, { start = v(-140, 0.5, -140), goal = flag, budget = 0.5 })
check("time: stopped", r.stopped == "time" and has(r.summary, "Stopped after"), show(r))
check("time: it yielded", w.yields > 0, w.yields)

-- the result holds no vectors
r = gapPlan(6.0)
local function noVectors(x, depth)
	if type(x) == "vector" then
		return false
	end
	if type(x) == "table" and depth < 6 then
		for _, y in x do
			if not noVectors(y, depth + 1) then
				return false
			end
		end
	end
	return true
end
check("the result holds no vectors", noVectors(r, 0))
check("the result echoes the mover", r.mover.real_limit_flat == 10.2 and r.plan_only == true)

H.done()
