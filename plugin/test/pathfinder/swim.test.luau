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

-- the way out: 4 over the water still, 5 not (F20: the follower's own jump command was measured to 4; the
-- 5 and 6 were got onto with Humanoid.Jump only)
do
	local w, start, goal = pool(24, 4)
	check("a bank 4 over the water is climbed out onto", plan(w, start, goal).reachable)
	w, start, goal = pool(24, 5)
	check("a bank 5 over the water is not", not plan(w, start, goal).reachable)
end

-- the way in: off a floor up to 12 over the water (F20 measured 0.5, 4 and 12), not from higher
do
	local function high(up: number)
		local w = FakeWorld.new()
		w:add({ path = "Workspace.Obby.A", center = v(-6, up - 1, 0), size = v(12, 1, 12) })
		w:add({ path = "Workspace.Terrain", center = v(12, -6.5, 0), size = v(24, 12, 12), water = true, shape = "Terrain" })
		w:add({ path = "Workspace.Obby.B", center = v(30, -6, 0), size = v(12, 12, 12) })
		return plan(w, v(-6, up - 0.5, 0), v(30, 0, 0))
	end
	check("the water is entered off a floor 12 over it", high(12).reachable)
	local r20 = high(20)
	check("... and not off a floor 20 over it", not r20.reachable)
	check("... and the reason does not name the water as a landing", r20.blocker == nil or r20.blocker.to ~= "Terrain", r20.blocker and r20.blocker.reason)
end

-- the goal is a floor, never the water
do
	local w, start = pool(24, 9)
	local r = plan(w, start, v(12, -0.5, 0))
	check("a goal in the middle of the pool is not reached", not r.reachable, `{kinds(r)}; {r.summary}`)
	check("... nothing walkable touches it", string.find(r.summary, "Nothing walkable touches the goal", 1, true) ~= nil, r.summary)
end

-- a deck 3 over the water with railings all round (and the far bank too high): the water under the deck is
-- not a way onto it
do
	local w, start = pool(24, 9, function(w)
		w:add({ path = "Workspace.Obby.Deck", center = v(12, 2, 0), size = v(8, 1, 12) })
		w:add({ path = "Workspace.Obby.RailW", center = v(8.25, 5.5, 0), size = v(0.5, 6, 12) })
		w:add({ path = "Workspace.Obby.RailE", center = v(15.75, 5.5, 0), size = v(0.5, 6, 12) })
		w:add({ path = "Workspace.Obby.RailN", center = v(12, 5.5, 5.75), size = v(8, 6, 0.5) })
		w:add({ path = "Workspace.Obby.RailS", center = v(12, 5.5, -5.75), size = v(8, 6, 0.5) })
	end)
	local r = plan(w, start, v(12, 2.5, 0))
	check("a railed deck over the water is not got onto from under it", not r.reachable, `{kinds(r)}; {r.summary}`)
	-- the same deck without its railings is got onto from the open water beside it
	local w2, start2 = pool(24, 9, function(w)
		w:add({ path = "Workspace.Obby.Deck", center = v(12, 2, 0), size = v(8, 1, 12) })
	end)
	local r2 = plan(w2, start2, v(12, 2.5, 0))
	check("... without the railings it is, from the open water beside it", r2.reachable and moveOf(r2, "swim") ~= nil, `{kinds(r2)}; {r2.summary}`)
end

-- water too far out to reach: the reason is about the floors, the water is not a landing
do
	local w = FakeWorld.new()
	w:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(12, 1, 12) })
	w:add({ path = "Workspace.Terrain", center = v(26, -6.5, 0), size = v(24, 12, 12), water = true, shape = "Terrain" })
	w:add({ path = "Workspace.Obby.B", center = v(44, -6, 0), size = v(12, 12, 12) })
	local r = plan(w, v(-6, 0.5, 0), v(44, 0, 0))
	local b = r.blocker
	check("water 14 studs out: not reached, and the blocker's landing is a floor", not r.reachable and b ~= nil and b.to ~= "Terrain", b and b.reason or r.summary)
end

-- an indoor pool: a roof 8.5 over the water leaves a body room to get in and out
do
	local w, start, goal = pool(24, 1, function(w)
		w:add({ path = "Workspace.Obby.Roof", center = v(12, 8.5, 0), size = v(60, 1, 12) })
	end)
	local r = plan(w, start, goal)
	check("a pool under a roof 8.5 over the water is swum", r.reachable and moveOf(r, "swim") ~= nil, `{kinds(r)}; {r.summary}`)
end

-- out of reach, the reason names floors, not the water
do
	local w, start, goal = pool(24, 9)
	local r = plan(w, start, goal)
	local b = r.blocker
	check("a far bank too high: the blocker is between the two floors", not r.reachable and b ~= nil and b.from == "Obby.A" and b.to == "Obby.B", b and `{b.from} -> {b.to}: {b.reason}` or r.summary)
end

-- a wall across the pool, its top 2 over the water: out onto it and in again are two swims
do
	local w, start, goal = pool(24, 1, function(w)
		w:add({ path = "Workspace.Obby.Div", center = v(12.5, -5, 0), size = v(1, 13, 12) })
	end)
	local r, track = plan(w, start, goal)
	check("a low wall across the pool is got over: two swims", r.reachable and kinds(r) == "walk,swim,swim,walk", `{kinds(r)}; {r.summary}`)
	local ends = {}
	for _, t in track or {} do
		if t.kind == "swim" then
			table.insert(ends, t.points[#t.points])
		end
	end
	check("... the first one ends on the wall's top", #ends == 2 and near(ends[1].y, 1.5) and near(ends[1].x, 12, 1), ends[1])
end

-- a wall across the pool too high to get onto: nothing swims through it
do
	local w, start, goal = pool(24, 1, function(w)
		w:add({ path = "Workspace.Obby.Wall", center = v(12, 0, 0), size = v(2, 24, 12) })
	end)
	check("a high wall standing in the water is not swum through", not plan(w, start, goal).reachable)
end

-- a kill part under the surface as deep as a swimmer's feet go (F20: 3.8 to 4.3 across, to 6.6 getting in)
do
	local w, start, goal = pool(24, 1, function(w)
		w:add({ path = "Workspace.Obby.Kill", center = v(12, -0.5 - 4.4, 0), size = v(20, 0.4, 12), hazard = true, collide = false })
	end)
	check("a kill part 4.4 under the surface blocks the swim", not plan(w, start, goal).reachable)
	w, start, goal = pool(24, 1, function(w)
		w:add({ path = "Workspace.Obby.Kill", center = v(12, -0.5 - 9, 0), size = v(20, 0.4, 12), hazard = true, collide = false })
	end)
	check("... one 9 under it does not", plan(w, start, goal).reachable)
end

-- a floor under the surface is not got onto from the water (surface swimming only)
do
	local w, start, goal = pool(24, -2)
	check("a bank 2 under the surface is not swum onto", not plan(w, start, goal).reachable)
end

-- no jump into water: with a void between the floor and the pool there is no way in
do
	local w = FakeWorld.new()
	w:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(12, 1, 12) })
	w:add({ path = "Workspace.Terrain", center = v(18, -6.5, 0), size = v(24, 12, 12), water = true, shape = "Terrain" })
	w:add({ path = "Workspace.Obby.B", center = v(36, -6, 0), size = v(12, 12, 12) })
	check("water 6 studs out from the floor's edge is not jumped into", not plan(w, v(-6, 0.5, 0), v(36, 0, 0)).reachable)
end

-- the swim is costed at its own speed: a walk round that takes less time than the swim is taken
do
	local function round(strip: number)
		local w = FakeWorld.new()
		w:add({ path = "Workspace.Obby.A", center = v(-6, 0, 0), size = v(12, 1, 12) })
		w:add({ path = "Workspace.Terrain", center = v(10, -6.5, 0), size = v(20, 12, 12), water = true, shape = "Terrain" })
		w:add({ path = "Workspace.Obby.B", center = v(26, 0, 0), size = v(12, 1, 12) })
		w:add({ path = "Workspace.Obby.Side", center = v(10, 0, 6 + strip / 2), size = v(44, 1, strip) })
		return plan(w, v(-1.5, 0.5, -5.5), v(21.5, 0.5, -5.5))
	end
	local r = round(4)
	check("a walk round a pool 20 across is taken when it is quicker than the swim", r.reachable and moveOf(r, "swim") == nil, `{kinds(r)}; {r.summary}`)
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
