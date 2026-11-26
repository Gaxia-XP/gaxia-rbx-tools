-- Swimming (M3; facts F6 and F20): Terrain water is swum on its surface at 0.74 x WalkSpeed, entered by walking
-- off a floor at or over the surface, and left onto a floor up to 5 studs over it. Pathfinder.plan on FakeWorld
-- courses, with the test mover of courses.test.luau (real limit 10.17 flat).
local H = require("./harness")
local FakeWorld = require("./FakeWorld")
local Mover = require("../../pathfinder/Mover")
local Physics = require("../../pathfinder/Physics")
local Graph = require("../../pathfinder/Graph")
local Pathfinder = require("../../pathfinder/Pathfinder")
local check, near = H.check, H.near
local v = vector.create

local m = Mover.new({ overhang = 1.5, ledgeBonus = 0.5, bodyWidth = 2, bodyBottom = 2, bodyHeight = 5, stepHeight = 2 })
local LIMIT = Physics.realLimit(m, 0) :: number
local function plan(w, start, goal, roots)
	return Pathfinder.plan(w, m, { start = { point = start }, goal = { point = goal }, courseRoots = roots or { { "Workspace" } } })
end
-- a pool `len` long between two banks: A's top a stud over the water, B's top `out` over it
local function pool(len: number, out: number, extra)
	local w = FakeWorld.new()
	w:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(12, 1, 12) })
	w:add({ path = "Workspace.Terrain", center = v(len / 2, -6.5, 0), size = v(len, 12, 12), water = true, shape = "Terrain" })
	w:add({ path = "Workspace.Obby.B", center = v(len + 6, (out - 0.5) - 6, 0), size = v(12, 12, 12) })
	if extra then
		extra(w)
	end
	return w, v(-6, 0.5, 0), v(len + 6, out - 0.5, 0)
end
local function kinds(r): string
	local out = {}
	for _, mv in r.moves do
		table.insert(out, mv.kind)
	end
	return table.concat(out, ",")
end
local function moveOf(r, kind: string)
	for _, mv in r.moves do
		if mv.kind == kind then
			return mv
		end
	end
	return nil
end

-- across a pool 24 long, out onto a bank a stud over the water
do
	local w, start, goal = pool(24, 1)
	local r, track = plan(w, start, goal)
	check("a pool 24 across is swum", r.reachable and kinds(r) == "walk,swim,walk", `{kinds(r)}; {r.summary}`)
	local s = moveOf(r, "swim")
	check("... from A to B, about 24 studs", s ~= nil and s.from == "Obby.A" and s.to == "Obby.B" and s.studs >= 24 and s.studs <= 27, s and `{s.from} {s.to} {s.studs}`)
	check("... and the summary says so", string.find(r.summary, "1 swim", 1, true) ~= nil, r.summary)
	check("... with nothing listed as not judged", #r.unjudged == 0, table.concat(r.unjudged, "; "))
	local seg = nil
	for _, t in track or {} do
		if t.kind == "swim" then
			seg = t
		end
	end
	local pts = seg and seg.points
	check("the track has the swim: points from A's floor over the surface to B's", pts ~= nil and #pts >= 3 and near(pts[1].y, 0.5) and near(pts[2].y, -0.5) and near(pts[#pts].y, 0.5), pts and `{#pts} {pts[1]} {pts[2]} {pts[#pts]}`)
	check("the swim is not the hardest move", r.hardest == nil, r.hardest and r.hardest.kind)
end

-- the way out: 5 over the water still, 6 not (F20 measured 6; 5 is the planner's pick)
do
	local w, start, goal = pool(24, 5)
	check("a bank 5 over the water is climbed out onto", plan(w, start, goal).reachable)
	w, start, goal = pool(24, 6)
	check("a bank 6 over the water is not", not plan(w, start, goal).reachable)
end

-- a gap that can be jumped is jumped, water under it or not
do
	local gap = math.floor(LIMIT * 0.75)
	local w, start, goal = pool(gap, 0.5)
	local r = plan(w, start, goal)
	check("a gap at 75 % over water is jumped, not swum", r.reachable and moveOf(r, "jump") ~= nil and moveOf(r, "swim") == nil, kinds(r))
end

-- on a course: the water is off it, so the swim is said to leave the course
do
	local w, start, goal = pool(24, 1)
	local r = plan(w, start, goal, { { "Workspace", "Obby" } })
	check("with the obby as the course the pool is still swum", r.reachable and moveOf(r, "swim") ~= nil, r.summary)
	check("... and the route says it leaves the course there", #r.off_course >= 1, #r.off_course)
end

-- a kill part lying on the water
do
	local w, start, goal = pool(24, 1, function(w)
		w:add({ path = "Workspace.Obby.Kill", center = v(12, -0.4, 0), size = v(4, 0.4, 12), hazard = true, collide = false })
	end)
	check("a kill part across the pool's surface blocks the swim", not plan(w, start, goal).reachable)
end

check("the swim speed is 0.74 x WalkSpeed (F20)", near(Graph.SWIM, 0.74))

H.done()
