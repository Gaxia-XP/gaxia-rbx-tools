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
-- p turned `yaw` degrees about y (FakeWorld's yaw)
local function turn(p: vector, yaw: number): vector
	local a = math.rad(yaw)
	local c, s = math.cos(a), math.sin(a)
	return v(c * p.x + s * p.z, p.y, -s * p.x + c * p.z)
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
-- names can repeat in a level, so a jump and a blocker say where their two spots are
local function spots(x, gap)
	local f, t = x and x.from_at, x and x.to_at
	return f ~= nil and t ~= nil and #f == 3 and #t == 3 and t[1] - f[1] >= gap and near(f[2], t[2], 0.5)
end
check("a jump says where it takes off and lands", spots(r.hardest, 6.9), show(r))
check("a walk has no spots", r.moves[1].kind == "walk" and r.moves[1].from_at == nil, show(r))
r = gapPlan(LIMIT * 1.1)
check("a blocker says where its two spots are", spots(r.blocker, LIMIT * 1.1), show(r))

-- speed-true: the walk speed and the gravity move the limit
r = gapPlan(12.0, 0, { mover = mover({ walkSpeed = 24 }) })
check("a 12.0 gap at WalkSpeed 24: reachable", r.reachable, show(r))
r = gapPlan(12.0)
check("a 12.0 gap at WalkSpeed 16: not reachable", not r.reachable, show(r))
r = gapPlan(13.0, 0, { mover = mover({ gravity = 98.1 }) })
check("a 13.0 gap at gravity 98.1: reachable", r.reachable, show(r))
r = gapPlan(13.0)
check("a 13.0 gap at gravity 196.2: not reachable", not r.reachable, show(r))

-- jumping off (JumpHeight 0; final review): a gap at the same height needs a jump (with no jump its airtime
-- is 0, which flew the arc on NaN positions), so even a 1.2 gap (under the overhang) isn't reachable, and the
-- blocker says why; a walk-off drop still works
local noJump = mover({ jumpHeight = 0 })
r = gapPlan(1.2, 0, { mover = noJump })
check("jumping off: a 1.2 gap is not reachable", not r.reachable and has(r.summary, "can't jump"), show(r))
r = gapPlan(2.0, -10, { mover = noJump })
check("jumping off: a walk-off drop of 10 still works", r.reachable and count(r, "drop") == 1, show(r))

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

-- the blocker is the gap that separates the goal (final review I6): P1 -> P2 is fine, P2 -> P3 (the goal) is
-- 110 %, and beside P2 a ledge sits behind a glass wall (a dead end). The blocked side jump doesn't win
for _, side in { false, true } do
	local bw = FakeWorld.new()
	bw:add({ path = "Workspace.Obby.P1", center = v(-3, 0, 0), size = v(6, 1, 6) })
	bw:add({ path = "Workspace.Obby.P2", center = v(9, 0, 0), size = v(6, 1, 6) })
	local P3 = bw:add({ path = "Workspace.Obby.P3", center = v(12 + LIMIT * 1.1 + 3, 0, 0), size = v(6, 1, 6) })
	if side then
		bw:add({ path = "Workspace.Obby.Side", center = v(14, 0, 9), size = v(6, 1, 6) })
		bw:add({ path = "Workspace.Obby.Glass", center = v(12, 10, 4.5), size = v(14, 20, 1) })
	end
	r = plan(bw, { start = v(-3, 0.5, 0), goal = P3 })
	check(
		`the blocker is P2 -> P3 at 110%{if side then ", not the walled-off side ledge" else ""}`,
		not r.reachable and r.blocker ~= nil and has(r.blocker.reason, "Obby.P2 -> Obby.P3 is ") and has(r.blocker.reason, "studs across"),
		show(r)
	)
end

-- a walkway off the course bridges a gap the course can't jump (final review I3): P1 -> P2 is 12 across
-- (the real limit is 10.2), with Workspace.Decor.Walkway between them. The route walks the walkway and says
-- it leaves the course there because of the 12 gap, whether the walkway lies in the start's chunks or far
-- from the start (where the course-first pass doesn't scan floors off the course)
for _, far in { false, true } do
	local ww = FakeWorld.new()
	local x0 = if far then 40 else 0 -- P1's far edge
	ww:add({ path = "Workspace.Obby.P1", center = v(x0 - 4 - (if far then 16 else 0), 0, 0), size = v(if far then 40 else 8, 1, 8) })
	ww:add({ path = "Workspace.Decor.Walkway", center = v(x0 + 6, 0, 0), size = v(12, 1, 8) })
	local P2 = ww:add({ path = "Workspace.Obby.P2", center = v(x0 + 16, 0, 0), size = v(8, 1, 8) })
	r = plan(ww, { start = v(x0 - (if far then 38 else 6), 0.5, 0), goal = P2 })
	local leave = r.off_course[1]
	check(
		`a walkway off the course over a 12 gap ({if far then "far from" else "near"} the start): leaves the course there, because of the gap`,
		r.reachable
			and #r.off_course == 1
			and leave.at == "Decor.Walkway"
			and has(leave.reason, "Obby.P1 -> Obby.P2 is 12.0 studs across"),
		show(r)
	)
end

-- a floor's own ref between take-off and landing (final review C1): Terrain floors A and B 4 apart, with a
-- ridge 30 high between them that is Terrain too. A query ignores all of a ref at once, so a jump may ignore
-- the floors it leaves and lands on only when they are plain blocks
local function terrainPair(ridge: boolean)
	local tw = FakeWorld.new()
	local ta = tw:add({ path = "Workspace.Terrain", center = v(-11, -2, 0), size = v(18, 4, 12), shape = "Terrain" })
	if ridge then
		tw:add({ path = "Workspace.Terrain", center = v(0, 13, 0), size = v(4, 34, 12), of = ta })
	end
	tw:add({ path = "Workspace.Terrain", center = v(11, -2, 0), size = v(18, 4, 12), of = ta })
	return plan(tw, { start = v(-15, 0, 0), goal = v(15, 0, 0), roots = { { "Workspace" } } })
end
r = terrainPair(true)
check("a Terrain ridge between two Terrain floors blocks the jump", not r.reachable, show(r))
r = terrainPair(false)
check("... with open air between them, the jump from Terrain to Terrain passes", r.reachable and count(r, "jump") == 1, show(r))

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
-- beams narrower than a cell off the column centres (final review I5): a 30-long beam between two platforms,
-- 0.6 or 0.8 wide on z = 1.0 (no column centre on it), and 0.6 wide turned 30 deg
for _, case in { { 0.6, 0 }, { 0.8, 0 }, { 0.6, 30 } } do
	local width, yaw = case[1], case[2]
	w = FakeWorld.new()
	w:add({ path = "Workspace.Obby.A", center = v(-20, 0, 1), size = v(10, 1, 10) })
	local d = turn(v(15, 0, 0), yaw)
	w:add({ path = "Workspace.Obby.Beam", center = v(-15, 0, 1) + d, size = v(30, 1, width), yaw = yaw })
	local B = w:add({ path = "Workspace.Obby.B", center = v(-15, 0, 1) + d * 2 + turn(v(5, 0, 0), yaw), size = v(10, 1, 10), yaw = yaw })
	r = plan(w, { start = v(-20, 0.5, 1), goal = B })
	check(`a beam {width} wide off the column centres, turned {yaw} deg: walked across`, r.reachable and count(r, "jump") == 0, show(r))
end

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

-- a beam whose underside is 9.5 over the tops (F12): the jump under it is cut short at a rise of 4.5, so 2.5
-- across is made and 6.0 is not; a block whose underside is 3 above blocks every jump (a thin beam 3 above
-- is a platform: the route jumps onto it and walks across)
local function beamPlan(gap)
	return gapPlan(gap, 0, {
		extra = function(cw)
			cw:add({ path = "Workspace.Obby.Beam", center = v(gap / 2, 10.5, 0), size = v(gap + 8, 1, 10) })
		end,
	})
end
r = beamPlan(2.5)
local lowMove = false
for _, mv in r.moves do
	lowMove = lowMove or (mv.low ~= nil and has(mv.low, "Obby.Beam"))
end
check("a beam 9.5 over a 2.5 gap: reachable, cut short under it", r.reachable and lowMove, show(r))
check("... its move gives the limit under the beam", r.hardest ~= nil and r.hardest.limit < 4 and r.hardest.percent > 60, r.hardest and r.hardest.limit)
r = beamPlan(6.0)
check("a beam 9.5 over a 6.0 gap: not reachable", not r.reachable, show(r))
check("... the blocker gives the limit under the beam", r.blocker ~= nil and (r.blocker.limit or 99) < 4 and has(r.blocker.reason, "under Obby.Beam"), r.blocker and r.blocker.reason)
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

-- water under a gap over the limit: swum (M3), which leaves the course, and the route says so
r = gapPlan(LIMIT * 1.1, 0, {
	extra = function(cw)
		cw:add({ path = "Workspace.Terrain", center = v(5.6, -6, 0), size = v(11.2, 8, 6), water = true })
	end,
})
local swum = false
for _, mv in r.moves do
	swum = swum or mv.kind == "swim"
end
check("a 110% gap over water: reached by swimming under it", r.reachable and swum, show(r))
check("... which leaves the course, and the summary says so", #r.off_course == 1 and has(r.summary, "Leaves the course 1 time"), show(r))

-- steep (Review Focus 4): a ramp up to a platform 12 above the floor, the whole course turned `yaw` about y;
-- o.gap puts a gap between the ramp's top and the platform, o.shape makes the ramp a non-block shape
local function rampCourse(pitch, yaw, o)
	yaw = yaw or 0
	local rw = FakeWorld.new()
	rw:add({ path = "Workspace.Obby.Floor", center = turn(v(-10, 0, 0), yaw), size = v(40, 1, 6), yaw = yaw })
	local th = math.rad(pitch)
	local len = 12 / math.sin(th)
	local x1 = 10 -- the ramp's top end and the platform's near edge
	rw:add({
		path = "Workspace.Obby.Ramp",
		center = turn(v(x1 + 0.5 * math.sin(th) - len / 2 * math.cos(th), 6.5 - 0.5 * math.cos(th), 0), yaw),
		size = v(len, 1, 6),
		yaw = yaw,
		roll = pitch,
		shape = o and o.shape,
	})
	local gap = o and o.gap or 0
	local top = rw:add({ path = "Workspace.Obby.Top", center = turn(v(x1 + gap + 3, 12, 0), yaw), size = v(6, 1, 6), yaw = yaw })
	return rw, top, turn(v(-25, 0.5, 0), yaw)
end
local rw, top, from = rampCourse(70)
r = plan(rw, { start = from, goal = top })
check("a 70 deg ramp up 12: not reachable, studs up", not r.reachable and has(r.summary, "studs up"), show(r))
rw, top, from = rampCourse(70, 45)
r = plan(rw, { start = from, goal = top })
check("a 70 deg ramp turned 45 deg: not reachable", not r.reachable, show(r))
-- the walkable slope is 65 deg (F4) whichever way the ramp faces (final review I4: the clearance box's uphill
-- corner cut into diagonal ramps from about 54 deg)
for _, pitch in { 56, 60, 64 } do
	for _, yaw in { 0, 45 } do
		rw, top, from = rampCourse(pitch, yaw)
		r = plan(rw, { start = from, goal = top })
		check(`a {pitch} deg ramp up 12, turned {yaw} deg: reachable`, r.reachable, show(r))
	end
end
-- a jump off the top of a ramp that isn't a block (a WedgePart: never ignored), 3 across to the platform
rw, top, from = rampCourse(60, 45, { gap = 3, shape = "Wedge" })
r = plan(rw, { start = from, goal = top })
check("a jump off the top of a 60 deg Wedge turned 45 deg: reachable with 1 jump", r.reachable and count(r, "jump") == 1, show(r))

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
-- time off the course (final review I2): an obby of 4 platforms over a wide ground, the last gap 110 %. The
-- course-first pass finds no route on the course (at about 2.6 s on this clock); the full pass, which scans
-- the ground too, runs out of time. The answer keeps the course's blocker and says the way off the course
-- wasn't searched to the end
do
	w = FakeWorld.new()
	w.tick = 1e-4
	local x = 0
	local last
	for k = 1, 4 do
		last = w:add({ path = `Workspace.Obby.P{k}`, center = v(x, 0, 0), size = v(8, 1, 8) })
		x += 8 + (if k == 3 then LIMIT * 1.1 else 6)
	end
	w:add({ path = "Workspace.Ground", center = v(x / 2, -32, 0), size = v(x + 200, 4, 200) })
	r = plan(w, { start = v(0, 0.5, 0), goal = last, budget = 8 })
	check("time off the course: stopped, not reachable", r.stopped == "time" and not r.reachable, show(r))
	check(
		"... the course's blocker is kept",
		r.blocker ~= nil and has(r.blocker.reason, "Obby.P3 -> Obby.P4 is 11.2 studs across"),
		r.blocker and r.blocker.reason
	)
	check(
		"... the summary says so, and that the way off the course wasn't searched to the end",
		has(r.summary, "Not reachable on the course (plan only): Obby.P3 -> Obby.P4 is 11.2 studs across")
			and has(r.summary, "A way off the course wasn't searched to the end"),
		show(r)
	)
	-- yields (final review I1): the work between two yields stays short, so Studio keeps drawing. On this
	-- clock (0.1 ms a cast) no stretch passes 0.05 s (500 casts): the searches' jump checks, the course-first
	-- pass's blocker and the end of the plan included
	local stretch = math.max(w.maxGap, w.clock - w.lastYield)
	check("yields: no stretch between yields passes 500 casts", stretch < 0.05, string.format("%.3f s", stretch))
end

-- Crew live check 2026-11-13: pads lying on a floor outside the course. The start spots include the floor beside
-- the Start pad, so the route walked the floor to the goal and never counted as leaving the course. A start that
-- is a course part has entered the course
do
	local pw = FakeWorld.new()
	pw:add({ path = "Workspace.Baseplate", center = v(20, -0.5, 0), size = v(120, 1, 60) })
	local padA = pw:add({ path = "Workspace.Obby.Start", center = v(0, 0.5, 0), size = v(8, 1, 8) })
	local padB = pw:add({ path = "Workspace.Obby.Finish", center = v(40, 0.5, 0), size = v(8, 1, 8) })
	r = plan(pw, { start = padA, goal = padB })
	check("pads on a floor off the course: reachable", r.reachable, show(r))
	check("... and the walk over the floor leaves the course", #r.off_course == 1 and r.off_course[1].at == "Baseplate", show(r))
end

-- Crew live check 2026-11-13: once the course itself has a blocker, the way off the course gets 5 s of its own,
-- not the rest of the budget (a crew asks again after every fix). The world of "time off the course", budget 40
do
	w = FakeWorld.new()
	w.tick = 1e-4
	local x = 0
	local last
	for k = 1, 4 do
		last = w:add({ path = `Workspace.Obby.P{k}`, center = v(x, 0, 0), size = v(8, 1, 8) })
		x += 8 + (if k == 3 then LIMIT * 1.1 else 6)
	end
	w:add({ path = "Workspace.Ground", center = v(x / 2, -32, 0), size = v(x + 200, 4, 200) })
	r = plan(w, { start = v(0, 0.5, 0), goal = last, budget = 40 })
	check("a blocked course: the way off it stops after its own 5 s", r.stopped == "time" and w.clock < 12, string.format("%.1f s; %s", w.clock, show(r)))
	check("... and keeps the course blocker", r.blocker ~= nil and has(r.blocker.reason, "Obby.P3 -> Obby.P4"), show(r))
end

-- Demo 2026-11-14: Easy -> Far is the gap too wide (120 %), and High, past Far and 5 up, is also within the
-- blocker scan. The blocker named Easy -> High (the landing nearest the goal), so a reader fixed the wrong gap.
-- It names the gap with the smallest excess among the floors ahead
do
	local bw = FakeWorld.new()
	local x = 0
	bw:add({ path = "Workspace.Obby.Easy", center = v(x, 0, 0), size = v(8, 1, 8) })
	x += 4 + LIMIT * 1.2 + 4
	bw:add({ path = "Workspace.Obby.Far", center = v(x, 0, 0), size = v(8, 1, 8) })
	x += 4 + 4 + 3
	bw:add({ path = "Workspace.Obby.High", center = v(x, 5, 0), size = v(6, 1, 8) })
	x += 3 + 4 + 4
	local fin = bw:add({ path = "Workspace.Obby.Finish", center = v(x, 5, 0), size = v(8, 1, 8) })
	r = plan(bw, { start = v(0, 0.5, 0), goal = fin })
	check("a gap too wide before a higher floor: not reachable", not r.reachable, show(r))
	check("... and the blocker is the gap, not the floor past it", r.blocker ~= nil and r.blocker.to == "Obby.Far", r.blocker and r.blocker.reason)
end

-- the track (M2a): the plan's geometry for a follower, as the plan's second value
do
	local function flatOf(p: vector): vector
		return v(p.x, 0, p.z)
	end
	local tw, tP3 = obby(75)
	local tr, track = plan(tw, { start = v(-3, 0.5, 0), goal = tP3 })
	check("a reachable plan returns a track", tr.reachable and track ~= nil and #track > 0, show(tr))
	local named, meet, insets, lengths, jumps = true, 0, true, true, 0
	local last: vector? = nil
	for _, s in track or {} do
		local mv = tr.moves[s.move]
		named = named and mv ~= nil and mv.kind == s.kind
		local first, final
		if s.kind == "walk" then
			first, final = s.points[1], s.points[#s.points]
		else
			jumps += 1
			first, final = s.from, s.to
			-- the centre takes off up to 0.75 inside the edge, or up to half the overhang past it
			local inset = vector.dot(s.edge - s.from, s.dir)
			insets = insets and inset >= -(m.overhang / 2) - 0.01 and inset <= 0.76
			lengths = lengths and math.abs(vector.magnitude(flatOf(s.to - s.from)) - s.speed * s.airtime) < 0.05 and s.airtime > 0
		end
		if last then
			meet = math.max(meet, vector.magnitude(first - last))
		end
		last = final
	end
	check("every segment names a move of the result, of its kind", named)
	check("the track has the route's 2 jumps", jumps == 2 and count(tr, "jump") == 2, jumps)
	check("consecutive segments meet within 1.5 studs", meet <= 1.5, meet)
	check("a jump takes off at its floor's edge", insets)
	check("a jump's airtime and speed give its length", lengths)
	check("the result still holds no vectors", (function()
		local function clean(x, depth)
			if type(x) == "vector" then
				return false
			end
			if type(x) == "table" and depth < 8 then
				for _, y in x do
					if not clean(y, depth + 1) then
						return false
					end
				end
			end
			return true
		end
		return clean(tr, 0)
	end)())
	local gw, base = gapCourse(LIMIT * 1.1)
	local r4, none = plan(gw, base)
	check("no track for a route that isn't reachable", not r4.reachable and none == nil)
	local sw, sbase = gapCourse(6.0)
	local r5, same = plan(sw, { start = v(-3, 0.5, 0), goal = v(-2, 0.5, 0) })
	check("a goal beside the start: an empty track, not nil", r5.reachable and same ~= nil and #same <= 1, show(r5))
	-- a jump cut short under a ceiling carries its cap
	local bw, bbase = gapCourse(2.5, 0, function(cw)
		cw:add({ path = "Workspace.Obby.Beam", center = v(1.25, 10.5, 0), size = v(10.5, 1, 10) })
	end)
	local r6, capped = plan(bw, bbase)
	local cap = nil
	for _, s in capped or {} do
		cap = cap or s.cap
	end
	check("a jump under a ceiling carries its cap in the track", r6.reachable and cap ~= nil and near(cap, 4.5, 0.1), cap)
end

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

-- ledges by shape (F15), with R15's own numbers (JumpHeight 7.2): a wall 9.0, a thin slab 9.7 + its thickness
-- from next to it, any other edge 8.4. B's face is `gap` on, its top `dh` over A's, `th` thick (0: solid)
do
	local r15 = Mover.new({})
	local function ledgePlan(gap, dh, th)
		local w = FakeWorld.new()
		w:add({ path = "Workspace.Obby.A", center = v(-3, 0, 0), size = v(6, 1, 6) })
		local top = 0.5 + dh
		local thick = if th > 0 then th else dh + 4
		w:add({ path = "Workspace.Obby.B", center = v(gap + 3, top - thick / 2, 0), size = v(6, thick, 6) })
		-- the goal is a point on top of B (a body next to a wall would touch B itself)
		local res, track = plan(w, { start = v(-3, 0.5, 0), goal = v(gap + 4, top, 0), mover = r15 })
		local jump, seg = nil, nil
		for _, mv in res.moves or {} do
			if mv.kind == "jump" then
				jump = mv
			end
		end
		for _, s in track or {} do
			if s.kind == "jump" then
				seg = s
			end
		end
		return res, jump, seg
	end
	local res, jump, seg = ledgePlan(1, 10.5, 1)
	check("a thin slab 10.5 up, next to the floor: reachable", res.reachable, show(res))
	check("... its jump is a thin slab's ledge, 98% of the 10.7 it is climbed to", jump ~= nil and jump.ledge == "thin" and jump.percent == 98, jump and `{jump.ledge} {jump.percent}`)
	check("... and the track tells the follower", seg ~= nil and seg.ledge == "thin", seg and seg.ledge)
	check("... with a take-off point clear of the slab (its box ends before the face at x = 1)", seg ~= nil and seg.clear == true and seg.from ~= nil and seg.from.x + r15.bodyWidth / 2 + 0.05 <= 1.001, seg and `{seg.clear} {seg.from}`)
	res = ledgePlan(1, 11, 1)
	check("a thin slab 11 up: not reachable, 10.7 is the highest", not res.reachable and has(res.summary, "11.0 studs up, the highest ledge is 10.7 (a thin slab, climbed by its edge)"), show(res))
	res, jump = ledgePlan(3, 10, 1)
	check("a thin slab 10 up and 3 away: reachable, a thin slab's ledge", res.reachable and jump ~= nil and jump.ledge == "thin", show(res))
	res = ledgePlan(1, 9.2, 0)
	check("a wall 9.2 up: not reachable, the highest ledge is 9.0", not res.reachable and has(res.summary, "the highest ledge is 9.0") and not has(res.summary, "slab") and not has(res.summary, "shape"), show(res))
	res = ledgePlan(1, 8.6, 2)
	check("a slab 2 thick 8.6 up: not reachable, 8.4 for an edge of that shape", not res.reachable and has(res.summary, "the highest ledge is 8.4 (an edge of this shape isn't climbed)"), show(res))
	res, jump, seg = ledgePlan(1, 8.3, 2)
	check("a slab 2 thick 8.3 up: reachable, 99%, and the track says other", res.reachable and jump ~= nil and jump.percent == 99 and seg ~= nil and seg.ledge == "other", show(res))
	res, jump, seg = ledgePlan(1, 6, 2)
	check("under the apex: no shape in the move or the track", res.reachable and jump ~= nil and jump.ledge == nil and seg ~= nil and seg.ledge == nil, show(res))
end

H.done()
